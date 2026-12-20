/**
 * Normalización de los datos que hoy se tipean a mano en las planillas de Secretaría (spec "Adecuación a la
 * documentación de Secretaría"). Funciones puras: las usan los importadores, los informes IL y las validaciones.
 */
import { SerieDisposicion } from '@prisma/client';

// ─────────── DNI ───────────

export interface DniNormalizado { dni: string | null; problema?: string }

/**
 * DNI sin puntos, comas ni espacios. Se aceptan 7 u 8 dígitos (los documentos viejos tienen 7). Las planillas traen
 * `21.622.572.` o `227.324.272` (un dígito de más): el primero se corrige, el segundo va a revisión.
 */
export function normalizarDni(valor: unknown): DniNormalizado {
  if (valor === null || valor === undefined || valor === '') return { dni: null, problema: 'Falta el DNI' };
  if(typeof valor==='number' && !Number.isSafeInteger(valor)) return {dni:null,problema:'DNI numérico inválido'};
  const texto = String(valor).trim();
  if (/[^\d.,\s-]/.test(texto)) return { dni: null, problema: `DNI con caracteres inválidos: "${texto}"` };
  const digitos = texto.replace(/\D/g, '');
  if (digitos.length > 8) return { dni: null, problema: `DNI con dígitos de más: "${texto}"` };
  if (digitos.length < 7) return { dni: null, problema: `DNI incompleto: "${texto}"` };
  if (!/^(?:\d{7,8}|\d{1,2}([.,\s-])\d{3}\1\d{3})\.?$/.test(texto))
    return {dni:null,problema:'DNI con separadores ambiguos'};
  return { dni: digitos };
}

// ─────────── Código del nomenclador ───────────

export interface CodigoNomenclador { agrupacion: number; motivo: number; variante?: number }

/** Código con puntos ("1.1.3" o "2.13"). El formato pegado ("111", "2113") se rechaza: es ambiguo. */
export function parsearCodigo(texto: string): CodigoNomenclador | null {
  const m = /^\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{1,2}))?\s*$/.exec(texto);
  if (!m) return null;
  return { agrupacion: Number(m[1]), motivo: Number(m[2]), variante: m[3] === undefined ? undefined : Number(m[3]) };
}

export const formatoCodigo = (c: CodigoNomenclador) => [c.agrupacion, c.motivo, c.variante].filter((x) => x !== undefined).join('.');

/**
 * Candidatos para un código pegado del libro (`111`, `2113`, `3112`): todas las formas de insertar los puntos que
 * existen en el nomenclador. Con más de un candidato, la fila va a revisión manual (1.11.3 y 11.1.3 no se distinguen).
 */
export function candidatosCodigoPegado(pegado: string, existentes: Iterable<string>): string[] {
  const s = pegado.replace(/\s/g, '');
  if (!/^\d{3,6}$/.test(s)) return [];
  const conocidos = new Set(existentes);
  const candidatos = new Set<string>();
  for (let i = 1; i < s.length - 1; i++)
    for (let j = i + 1; j < s.length; j++) {
      const partes = [s.slice(0, i), s.slice(i, j), s.slice(j)];
      if (partes.some((p) => p.length > 2 || (p.length > 1 && p.startsWith('0')))) continue;
      const codigo = partes.map(Number).join('.');
      if (conocidos.has(codigo)) candidatos.add(codigo);
    }
  return [...candidatos];
}

/** Agrupación de un código ("1.1.3" → 1). */
export const agrupacionDe = (codigo: string) => Number(codigo.split('.')[0]);

// ─────────── Artículo (encuadre legal) ───────────

/** Forma canónica para comparar: `309 B1`, `309-B1`, `309B1` y `309 -B1` son el mismo artículo. */
export const claveArticulo = (texto: string | null | undefined) => (texto ?? '').toUpperCase().replace(/[\s.\-–]/g, '');

/** Forma de los informes ("309 B1"): número, espacio y letra/inciso. */
export function formatoArticulo(texto: string | null | undefined): string {
  const k = claveArticulo(texto);
  const m = /^(\d+)([A-Z]\d*)?$/.exec(k);
  return m ? (m[2] ? `${m[1]} ${m[2]}` : m[1]) : (texto ?? '').trim();
}

// ─────────── Siglas de la planilla mensual ───────────

/**
 * Siglas que usa Secretaría en la columna de licencias, con el motivo del nomenclador al que equivalen.
 * "CD" no se incluye: su significado está pendiente de confirmar (pregunta abierta del spec).
 */
export const SIGLAS_LICENCIA: Record<string, { motivo: string; descripcion: string; alternativas?: string[] }> = {
  EC: { motivo: '1.1', descripcion: 'Enfermedad común' },
  AF: { motivo: '1.5', descripcion: 'Atención de familiar enfermo' },
  LT: { motivo: '1.2', descripcion: 'Largo tratamiento' },
  NAT: { motivo: '3.11', descripcion: 'Natalicio' },
  PAP: { motivo: '2.16', descripcion: 'Papanicolau, colposcopía o mamografía' },
  EXA: { motivo: '2.9', descripcion: 'Exámenes' },
  ESP: { motivo: '2.17', descripcion: 'Licencia especial', alternativas: ['2.22'] },
  DEPORTIVA: { motivo: '2.18', descripcion: 'Licencia especial deportiva' },
};

/** Sigla → motivo ("NAT." o "nat" también valen). Null si no se conoce. */
export function motivoDeSigla(sigla: string) {
  const k = sigla.toUpperCase().replace(/[.\s]/g, '');
  return SIGLAS_LICENCIA[k] ?? null;
}

// ─────────── Libro de disposiciones ───────────

/** Inasistencias justificadas (2.13: arts. 323, 336 y 345) van a su propia serie; el resto, a LICENCIAS. */
export const serieDeMotivo = (codigoMotivo: string | null | undefined): SerieDisposicion =>
  codigoMotivo === '2.13' ? 'JUSTIFICADAS' : 'LICENCIAS';

/** Número interno del libro: `492/25`. */
export const numeroInterno = (correlativo: number, anio: number) => `${correlativo}/${String(anio).slice(-2)}`;

/** Número para los informes a RR.HH.: `1449-136-2024` (CUOF, número y año). Sin CUOF, el interno. */
export const numeroRRHH = (cuof: string | null | undefined, correlativo: number, anio: number) =>
  cuof ? `${cuof}-${correlativo}-${anio}` : numeroInterno(correlativo, anio);

// ─────────── Designación ───────────

/** Tope de horas cátedra activas por docente (indicación de Secretaría): por encima se avisa. */
export const TOPE_HORAS_CATEDRA = 32;

/** Obligaciones del mes en la planilla mensual: horas × 4; un cargo lleva 4. */
export const obligacionesMes = (d: { horasCatedra: number | null; esCargo: boolean }) => (d.esCargo || !d.horasCatedra ? 4 : d.horasCatedra * 4);

/** Revista en una letra, como en los informes (T / I / S). Transitorio se informa como interino. */
export const letraRevista = (r: string | null | undefined) =>
  ({ TITULAR: 'T', INTERINO: 'I', TRANSITORIO: 'I', SUPLENTE: 'S' } as Record<string, string>)[r ?? ''] ?? '';

/** Revista desde las planillas ("T", "Titular", "INT.", "Sup"…). */
export function revistaDeTexto(texto: unknown): 'TITULAR' | 'INTERINO' | 'SUPLENTE' | null {
  const k = String(texto ?? '').trim().toUpperCase().replace(/\./g, '');
  if (!k) return null;
  if (k === 'T' || k.startsWith('TIT')) return 'TITULAR';
  if (k === 'I' || k.startsWith('INT')) return 'INTERINO';
  if (k === 'S' || k.startsWith('SUP')) return 'SUPLENTE';
  return null;
}
