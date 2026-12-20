/**
 * Lector de la planilla mensual de asistencia (`EN BLANCO 2026`, `MARZO 2026`…): docentes, DNI, designaciones,
 * horas, revista, disposición, unidad curricular, año y carrera.
 *
 * Las columnas se reconocen por el texto del encabezado, no por la posición: la planilla tiene dos listados
 * ("por cargos" y "por horas cátedra") con encabezados propios. Construido según la estructura descrita en el spec;
 * conviene calibrarlo con la planilla real antes de la carga definitiva (todo lo dudoso va a la cola de revisión).
 */
import ExcelJS from 'exceljs';
import { verificarZip } from '../../../common/zip-seguro';

export type Seccion = 'CARGOS' | 'HORAS';

export interface FilaPlanilla {
  hoja: string;
  fila: number;
  seccion: Seccion;
  nombreCompleto: string;
  dni: string;
  cantidad: number | null;
  revista: string;
  disposicion: string;
  unidad: string;
  anio: string;
  carrera: string;
}

export interface PlanillaLeida {
  filas: FilaPlanilla[];
  encabezado: { institucion?: string; cue?: string; cuof?: string; mes?: string; diasHabiles?: number };
  avisos: string[];
}

type Campo = 'nombre' | 'dni' | 'cantidad' | 'revista' | 'disposicion' | 'unidad' | 'anio' | 'carrera';

export const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const textoCelda = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`;
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return String(v.result ?? '');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v).trim();
};

/** Reconoce el campo de una celda de encabezado. El orden importa: "Unidad curricular" antes que "año". */
function campoDe(encabezado: string): Campo | null {
  const t = sinTildes(encabezado);
  if (!t) return null;
  if (/\bdni\b|documento/.test(t)) return 'dni';
  if (/nombre|apellido/.test(t)) return 'nombre';
  if (/cant/.test(t)) return 'cantidad';
  if (/sit.*rev|revista/.test(t)) return 'revista';
  if (/disposic|^disp\b|instrumento/.test(t)) return 'disposicion';
  if (/unidad curricular|materia|espacio|^cargo/.test(t)) return 'unidad';
  if (/carrera/.test(t)) return 'carrera';
  if (/^ano\b|^curso|^ano\/|^ano y/.test(t)) return 'anio';
  return null;
}

/** Fila de encabezado: tiene al menos DNI, nombre y revista. */
function mapaEncabezado(valores: string[]): Map<Campo, number> | null {
  const mapa = new Map<Campo, number>();
  valores.forEach((v, i) => {
    const c = campoDe(v);
    if (c && !mapa.has(c)) mapa.set(c, i);
  });
  return mapa.has('dni') && mapa.has('nombre') && mapa.has('revista') ? mapa : null;
}

export async function leerPlanillaMensual(archivo: Buffer): Promise<PlanillaLeida> {
  verificarZip(archivo);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(archivo as never);
  const filas: FilaPlanilla[] = [];
  const avisos: string[] = [];
  const encabezado: PlanillaLeida['encabezado'] = {};

  for (const ws of wb.worksheets) {
    let seccion: Seccion = 'HORAS';
    let mapa: Map<Campo, number> | null = null;
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const valores = (row.values as ExcelJS.CellValue[]).slice(1).map(textoCelda);
      const linea = sinTildes(valores.join(' '));
      // Datos institucionales del encabezado.
      const cue = /\bcue\b[:\s]*([\d-]+)/.exec(linea);
      if (cue && !encabezado.cue) encabezado.cue = cue[1];
      const cuof = /\bcuof\b[:\s]*(\d+)/.exec(linea);
      if (cuof && !encabezado.cuof) encabezado.cuof = cuof[1];
      const habiles = /dias habiles[^\d]*(\d{1,2})/.exec(linea);
      if (habiles && !encabezado.diasHabiles) encabezado.diasHabiles = Number(habiles[1]);
      const mes = /\bmes\b[:\s]*([a-z]+(?:\s+\d{4})?)/.exec(linea);
      if (mes && !encabezado.mes) encabezado.mes = mes[1];
      if (/instituto|unidad educativa/.test(linea) && !encabezado.institucion) encabezado.institucion = valores.find((v) => /instituto/i.test(v)) ?? valores.filter(Boolean).join(' ');

      // Cambio de listado.
      if (/listado/.test(linea) && /por cargos/.test(linea)) { seccion = 'CARGOS'; mapa = null; return; }
      if (/listado/.test(linea) && /horas catedra/.test(linea)) { seccion = 'HORAS'; mapa = null; return; }

      const nuevo = mapaEncabezado(valores);
      if (nuevo) { mapa = nuevo; return; }
      if (!mapa) return;
      const v = (c: Campo) => (mapa!.has(c) ? valores[mapa!.get(c)!] ?? '' : '');
      const nombre = v('nombre'), dni = v('dni');
      if (!nombre && !dni) return;
      // Filas de totales o firmas dentro del listado.
      if (/^total|^firma|^observ/i.test(nombre)) return;
      const cant = v('cantidad').replace(',', '.');
      filas.push({
        hoja: ws.name, fila: n, seccion, nombreCompleto: nombre.replace(/\s+/g, ' ').trim(), dni,
        cantidad: cant && !Number.isNaN(Number(cant)) ? Number(cant) : null,
        revista: v('revista'), disposicion: v('disposicion'), unidad: v('unidad').replace(/\s+/g, ' ').trim(), anio: v('anio'), carrera: v('carrera').trim(),
      });
    });
  }
  if (!filas.length) avisos.push('No se encontraron listados con encabezado (Nombre y apellido, DNI, Sit. Rev.)');
  return { filas, encabezado, avisos };
}

// ─────────── Interpretación de los campos libres ───────────

/** "GARCÍA, Laura" / "GARCÍA PÉREZ Laura Inés" / "Laura García" → apellido y nombre. */
export function separarNombre(completo: string): { apellido: string; nombre: string; dudoso: boolean } {
  const t = completo.replace(/\s+/g, ' ').trim();
  if (t.includes(',')) {
    const [ap, ...resto] = t.split(',');
    return { apellido: ap.trim(), nombre: resto.join(',').trim(), dudoso: false };
  }
  const palabras = t.split(' ');
  const mayus = palabras.findIndex((p) => !(p.length > 1 && p === p.toUpperCase()));
  if (mayus > 0) return { apellido: palabras.slice(0, mayus).join(' '), nombre: palabras.slice(mayus).join(' '), dudoso: false };
  if (palabras.length < 2) return { apellido: t, nombre: '', dudoso: true };
  return { apellido: palabras[palabras.length - 1], nombre: palabras.slice(0, -1).join(' '), dudoso: true };
}

/** "3°2" → año 3, división "2"; "1°" o "1" → año 1. */
export function anioDivision(texto: string): { anio: number | null; division: string | null } {
  const m = /^\s*(\d)\s*(?:°|º|o|er|do|ro|to|mo|vo|no)?\s*(?:a[ñn]o)?\s*[-\s]?\s*(\w{1,3})?\s*$/i.exec(texto);
  if (!m) return { anio: null, division: null };
  return { anio: Number(m[1]), division: m[2] ?? null };
}

/** Fecha de alta dentro del texto de la disposición: `1655/25 (15/04/25 - Cont)` → 2025-04-15. */
export function fechaEnTexto(texto: string): string | null {
  const fechas = [...texto.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g)];
  if (fechas.length!==1) return null;
  const m=fechas[0];
  const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(Date.UTC(anio, Number(m[2]) - 1, Number(m[1])));
  return d.getUTCDate() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 ? d.toISOString().slice(0, 10) : null;
}

/** Número de la disposición dentro del texto: `1655/25 (…)` → "1655/25". */
export const numeroDisposicion = (texto: string) => /\b\d{1,5}\/\d{2,4}\b/.exec(texto)?.[0] ?? null;
