/**
 * Lector de la planilla mensual de asistencia (`EN BLANCO 2026`, `MARZO 2026`…): docentes, DNI, designaciones,
 * horas, revista, disposición, unidad curricular, año y carrera.
 *
 * Las columnas se reconocen por el texto del encabezado, no por la posición: la planilla tiene dos listados
 * ("por cargos" y "por horas cátedra") con encabezados propios. Construido según la estructura descrita en el spec;
 * conviene calibrarlo con la planilla real antes de la carga definitiva (todo lo dudoso va a la cola de revisión).
 */
import ExcelJS from 'exceljs';
import { inspeccionarOoxml } from '../../../common/zip-seguro';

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
  /** SPEC-005: la disposición llegó como fecha o número (Excel la convirtió): no se interpreta. */
  disposicionDudosa?: boolean;
  /** SPEC-005: problemas de la celda (bloquean) y avisos (se muestran) detectados al leer. */
  problemas?: string[];
  avisos?: string[];
}

export interface PlanillaLeida {
  filas: FilaPlanilla[];
  encabezado: { institucion?: string; cue?: string; cuof?: string; mes?: string; diasHabiles?: number; anio?: number; mesNumero?: number; fechas1904?: boolean };
  avisos: string[];
}

type Campo = 'nombre' | 'dni' | 'cantidad' | 'revista' | 'disposicion' | 'unidad' | 'anio' | 'carrera';

/**
 * SPEC-005 · Mapeo versionado de la planilla mensual. Toda regla que cambia el resultado del análisis vive aquí: si se
 * modifica, se publica una versión nueva (la base rechaza cambiar una versión ya usada).
 */
export const MAPEO_PLANILLA = {
  tipo: 'PLANILLA_MENSUAL' as const,
  version: 2,
  nombre: 'Planilla mensual de asistencia (modelo EN BLANCO 2026)',
  definicion: {
    // Orden significativo: "Unidad curricular" antes que "año".
    campos: [
      ['dni', '\\bdni\\b|documento'], ['nombre', 'nombre|apellido'], ['cantidad', 'cant'], ['revista', 'sit.*rev|revista'],
      ['disposicion', 'disposic|^disp\\b|instrumento'], ['unidad', 'unidad curricular|materia|espacio|^cargo'], ['carrera', 'carrera'],
      ['anio', '^ano\\b|^curso|^ano\\/|^ano y'],
    ] as [Campo, string][],
    obligatorios: ['dni', 'nombre', 'revista'],
    secciones: { CARGOS: 'listado … por cargos', HORAS: 'listado … horas catedra' },
    unidades: { CARGOS: 'cantidad de cargos', HORAS: 'horas cátedra (enteras, 1 a 30)' },
    revista: 'T/I/S según catálogo; sin valor por defecto',
    fechas: 'Sistema 1900 o 1904 según el libro. Una disposición con formato de fecha o número es incidencia: no se reconstruye.',
    formulas: 'Nunca se calculan. Con valor guardado: aviso (y conflicto en DNI o disposición). Sin valor guardado: conflicto.',
    combinadas: 'Celda combinada en DNI o disposición: conflicto; en otras columnas: aviso.',
    ocultas: 'Las hojas ocultas se omiten con aviso; las filas ocultas se leen con aviso.',
    resumenes: 'Los totales mensuales (días, inasistencias) son resumen legado: no generan asistencias diarias.',
    limites: { hojas: 20, filas: 5000, filasFisicas: 5050, columnas: 60 },
  },
};

export class PlanillaInvalidaError extends Error {}

export const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const ddmmaaaa = (v: Date) => `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`;

export const textoCelda = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return ddmmaaaa(v);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return v.result instanceof Date ? ddmmaaaa(v.result) : String(v.result ?? '');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v).trim();
};

interface Celda { texto: string; formula: boolean; sinValor: boolean; fecha: boolean; numero: boolean; combinada: boolean }

const FORMATO_FECHA = /(^|[^"\\])[dmy]{1,4}[\/\-. ][dmy]{1,4}/i;

function leerCelda(c: ExcelJS.Cell): Celda {
  const v = c.value;
  const esFormula = c.type === ExcelJS.ValueType.Formula || (typeof v === 'object' && v !== null && ('formula' in v || 'sharedFormula' in v));
  const resultado = esFormula ? (v as ExcelJS.CellFormulaValue).result : v;
  const sinValor = esFormula && (resultado === undefined || resultado === null || (typeof resultado === 'object' && !(resultado instanceof Date) && 'error' in (resultado as object)));
  const fecha = resultado instanceof Date || (typeof resultado === 'number' && FORMATO_FECHA.test(c.numFmt ?? ''));
  return {
    texto: sinValor ? '' : textoCelda(esFormula ? (resultado as ExcelJS.CellValue) : v),
    formula: esFormula, sinValor, fecha, numero: typeof resultado === 'number' && !fecha,
    combinada: c.isMerged && c.master !== c,
  };
}

const CAMPOS = MAPEO_PLANILLA.definicion.campos.map(([c, re]) => [c, new RegExp(re)] as const);

/** Reconoce el campo de una celda de encabezado según el mapeo vigente. */
function campoDe(encabezado: string): Campo | null {
  const t = sinTildes(encabezado);
  if (!t) return null;
  return CAMPOS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** Fila de encabezado: tiene los campos obligatorios. Informa las columnas duplicadas. */
function mapaEncabezado(valores: string[]): { mapa: Map<Campo, number>; duplicados: Campo[] } | null {
  const mapa = new Map<Campo, number>();
  const duplicados: Campo[] = [];
  valores.forEach((v, i) => {
    const c = campoDe(v);
    if (c && mapa.has(c)) duplicados.push(c);
    else if (c) mapa.set(c, i);
  });
  return MAPEO_PLANILLA.definicion.obligatorios.every((c) => mapa.has(c as Campo)) ? { mapa, duplicados } : null;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export async function leerPlanillaMensual(archivo: Buffer): Promise<PlanillaLeida> {
  inspeccionarOoxml(archivo, 'xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(archivo as never);
  const limites = MAPEO_PLANILLA.definicion.limites;
  if (wb.worksheets.length > limites.hojas) throw new PlanillaInvalidaError(`El libro tiene ${wb.worksheets.length} hojas (máximo ${limites.hojas})`);
  const filas: FilaPlanilla[] = [];
  const avisos: string[] = [];
  const encabezado: PlanillaLeida['encabezado'] = {};
  if (wb.properties?.date1904) { encabezado.fechas1904 = true; avisos.push('El libro usa el sistema de fechas 1904: las fechas se convirtieron con ese sistema'); }

  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') { avisos.push(`Hoja oculta "${ws.name}" omitida: si contiene datos válidos, muéstrela y vuelva a cargar`); continue; }
    if (ws.rowCount > limites.filasFisicas || ws.columnCount > limites.columnas)
      throw new PlanillaInvalidaError(`La hoja "${ws.name}" excede el tamaño admitido (${limites.filasFisicas} filas con encabezados, ${limites.columnas} columnas)`);
    const inicioHoja = filas.length;
    const anioHoja = /\b(20\d{2})\b/.exec(ws.name)?.[1];
    if (anioHoja && !encabezado.anio) encabezado.anio = Number(anioHoja);
    let seccion: Seccion = 'HORAS';
    let mapa: Map<Campo, number> | null = null;
    let duplicados: Campo[] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const celdas: Celda[] = [];
      for (let i = 1; i <= Math.max(row.cellCount, 1); i++) celdas.push(leerCelda(row.getCell(i)));
      const valores = celdas.map((c) => c.texto);
      const linea = sinTildes(valores.join(' '));
      // Datos institucionales del encabezado.
      const cue = /\bcue\b[:\s]*([\d-]+)/.exec(linea);
      if (cue && !encabezado.cue) encabezado.cue = cue[1];
      const cuof = /\bcuof\b[:\s]*(\d+)/.exec(linea);
      if (cuof && !encabezado.cuof) encabezado.cuof = cuof[1];
      const habiles = /dias habiles[^\d]*(\d{1,2})/.exec(linea);
      if (habiles && !encabezado.diasHabiles) encabezado.diasHabiles = Number(habiles[1]);
      const mes = /\bmes\b[:\s]*([a-z]+)(?:\s+(?:de\s+)?(\d{4}))?/.exec(linea);
      if (mes && !encabezado.mes) {
        encabezado.mes = mes[2] ? `${mes[1]} ${mes[2]}` : mes[1];
        const m = MESES.indexOf(mes[1]);
        if (m >= 0) encabezado.mesNumero = m + 1;
        if (mes[2]) encabezado.anio = Number(mes[2]);
      }
      if (/instituto|unidad educativa/.test(linea) && !encabezado.institucion) encabezado.institucion = valores.find((v) => /instituto/i.test(v)) ?? valores.filter(Boolean).join(' ');

      // Cambio de listado.
      if (/listado/.test(linea) && /por cargos/.test(linea)) { seccion = 'CARGOS'; mapa = null; return; }
      if (/listado/.test(linea) && /horas catedra/.test(linea)) { seccion = 'HORAS'; mapa = null; return; }

      const nuevo = mapaEncabezado(valores);
      if (nuevo) { mapa = nuevo.mapa; duplicados = nuevo.duplicados; return; }
      if (!mapa) return;
      const col = (c: Campo) => (mapa!.has(c) ? celdas[mapa!.get(c)!] : undefined);
      const v = (c: Campo) => col(c)?.texto ?? '';
      const nombre = v('nombre'), dni = v('dni');
      if (!nombre && !dni) return;
      // Filas de totales o firmas dentro del listado.
      if (/^total|^firma|^observ/i.test(nombre)) return;
      if (filas.length - inicioHoja >= limites.filas)
        throw new PlanillaInvalidaError(`La hoja "${ws.name}" excede las ${limites.filas} filas de datos`);
      const problemas: string[] = [], avisosFila: string[] = [];
      for (const c of duplicados) problemas.push(`Fila ${n}: la hoja "${ws.name}" tiene la columna ${c} duplicada; corrija el encabezado`);
      for (const c of ['nombre', 'dni', 'cantidad', 'revista', 'disposicion', 'unidad', 'anio', 'carrera'] as Campo[]) {
        const x = col(c);
        if (!x) continue;
        const critica = c === 'dni' || c === 'disposicion';
        if (x.sinValor) problemas.push(`Fila ${n}: la columna ${c} es una fórmula sin valor guardado (no se calcula)`);
        else if (x.formula) (critica ? problemas : avisosFila).push(`Fila ${n}: la columna ${c} es una fórmula; se tomó su valor guardado "${x.texto}"`);
        if (x.combinada) (critica ? problemas : avisosFila).push(`Fila ${n}: la columna ${c} está en una celda combinada`);
      }
      const disp = col('disposicion');
      const disposicionDudosa = !!disp && (disp.fecha || disp.numero);
      if (disp?.fecha) problemas.push(`Fila ${n}: la disposición quedó convertida en fecha por Excel (${disp.texto}); transcriba el instrumento original`);
      else if (disp?.numero) problemas.push(`Fila ${n}: la disposición es un número (${disp.texto}); puede ser una fecha serial: transcriba el instrumento original`);
      if (col('dni')?.fecha) problemas.push(`Fila ${n}: el DNI tiene formato de fecha`);
      if (row.hidden) avisosFila.push(`Fila ${n}: fila oculta en la planilla`);
      const cant = v('cantidad').replace(',', '.');
      filas.push({
        hoja: ws.name, fila: n, seccion, nombreCompleto: nombre.replace(/\s+/g, ' ').trim(), dni,
        cantidad: cant && !Number.isNaN(Number(cant)) ? Number(cant) : null,
        revista: v('revista'), disposicion: v('disposicion'), unidad: v('unidad').replace(/\s+/g, ' ').trim(), anio: v('anio'), carrera: v('carrera').trim(),
        ...(disposicionDudosa ? { disposicionDudosa } : {}),
        ...(problemas.length ? { problemas } : {}), ...(avisosFila.length ? { avisos: avisosFila } : {}),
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
