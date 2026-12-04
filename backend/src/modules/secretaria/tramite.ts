/**
 * Estados del trámite que hoy Secretaría escribe como observaciones de texto en el libro ("FALTA RM", "FALTA DJ02",
 * "FUERA DE TÉRMINO", "RESERVADO", "HASTA: CONTINUA"). Se derivan de los datos: nunca se tipean.
 */
import { sumarDias } from '../../common/fechas';

export type Etiqueta = 'FALTA_RM' | 'DOCUMENTACION_INCOMPLETA' | 'FUERA_DE_TERMINO' | 'RESERVADO' | 'CONTINUA';

export const ETIQUETAS: Record<Etiqueta, string> = {
  FALTA_RM: 'Falta RM',
  DOCUMENTACION_INCOMPLETA: 'Documentación incompleta',
  FUERA_DE_TERMINO: 'Fuera de término',
  RESERVADO: 'Reservado',
  CONTINUA: 'Continúa',
};

export interface EtiquetaTramite { codigo: Etiqueta; texto: string; detalle?: string }

interface DocumentoRegla { nombre: string; plazoHoras?: number; desde: 'PRESENTACION' | 'INICIO' | 'EVENTO' | 'REINTEGRO'; obligatoria: boolean }

export interface SolicitudParaTramite {
  estado: string;
  reservada: boolean;
  continua: boolean;
  fechaSolicitud: Date;
  fechaDesde: Date;
  fechaHasta: Date;
  fechaEvento: Date | null;
  motivoNomenclador?: { agrupacion: number } | null;
  instrumentos: { tipo: string; favorable: boolean | null }[];
  documentos: { tipoDocumento: string; createdAt: Date }[];
}

/** Estados en los que el trámite sigue abierto o ya produce efectos (no borradores, anuladas ni rechazadas). */
const ACTIVOS = ['PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN', 'ELEVADA', 'AUTORIZADA', 'FINALIZADA'];

/** El dictamen de Reconocimientos Médicos es un instrumento (SR-01), no un adjunto: se controla aparte. */
const esDictamen = (nombre: string) => /reconocimientos? m[eé]dicos?|dictamen/i.test(nombre);
const mismoDocumento = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Vencimiento de un documento con plazo (null si no tiene plazo o falta la fecha de referencia). */
export function vencimientoDocumento(d: DocumentoRegla, s: SolicitudParaTramite): Date | null {
  if (!d.plazoHoras) return null;
  const base = { PRESENTACION: s.fechaSolicitud, INICIO: s.fechaDesde, EVENTO: s.fechaEvento, REINTEGRO: sumarDias(s.fechaHasta, 1) }[d.desde];
  return base ? new Date(base.getTime() + d.plazoHoras * 3_600_000) : null;
}

export function etiquetasTramite(
  s: SolicitudParaTramite,
  ctx: { regla: { documentacion: DocumentoRegla[]; dictamenRM: boolean } | null; ahora?: Date },
): EtiquetaTramite[] {
  const r: EtiquetaTramite[] = [];
  const ahora = ctx.ahora ?? new Date();
  const activo = ACTIVOS.includes(s.estado);
  const salud = s.motivoNomenclador?.agrupacion === 1 || !!ctx.regla?.dictamenRM;
  if (activo && salud && !s.instrumentos.some((i) => i.tipo === 'DICTAMEN' && i.favorable !== false))
    r.push({ codigo: 'FALTA_RM', texto: ETIQUETAS.FALTA_RM, detalle: 'Falta el SR-01 con el dictamen de Reconocimientos Médicos' });

  if (activo && ctx.regla) {
    const requeridos = ctx.regla.documentacion.filter((d) => d.obligatoria && !esDictamen(d.nombre));
    const faltan = requeridos.filter((d) => !s.documentos.some((x) => mismoDocumento(x.tipoDocumento, d.nombre)));
    if (faltan.length) r.push({ codigo: 'DOCUMENTACION_INCOMPLETA', texto: ETIQUETAS.DOCUMENTACION_INCOMPLETA, detalle: `Falta: ${faltan.map((d) => d.nombre).join(', ')}` });
    const tarde = requeridos.filter((d) => {
      const vence = vencimientoDocumento(d, s);
      if (!vence) return false;
      const doc = s.documentos.find((x) => mismoDocumento(x.tipoDocumento, d.nombre));
      return doc ? doc.createdAt > vence : ahora > vence;
    });
    if (tarde.length) r.push({ codigo: 'FUERA_DE_TERMINO', texto: ETIQUETAS.FUERA_DE_TERMINO, detalle: tarde.map((d) => d.nombre).join(', ') });
  }
  if (s.reservada) r.push({ codigo: 'RESERVADO', texto: ETIQUETAS.RESERVADO });
  if (s.continua) r.push({ codigo: 'CONTINUA', texto: ETIQUETAS.CONTINUA });
  return r;
}

// ─────────── Largo tratamiento en tramos ───────────

/** Art. 309 b 2: dos años al 100 % y uno más al 50 %, acumulativos. Lo que excede va por el art. 347. */
export const TRAMOS_LARGO_TRATAMIENTO = [{ hastaDias: 730, pct: 100 }, { hastaDias: 1095, pct: 50 }];

export interface TramoLargo { id?: string; numero: string; tramo: number | null; desde: Date; hasta: Date; dias: number; estado: string; sr01: string | null; disposicion: string | null }

const COMPUTAN = ['PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN', 'ELEVADA', 'AUTORIZADA', 'FINALIZADA', 'INTERRUMPIDA'];

/** Acumulado y tramo de haberes de cada tramo (y el vigente) según los días ya usados. */
export function resumenTramos(tramos: TramoLargo[], acumuladoPrevio = 0) {
  let acumulado = acumuladoPrevio;
  const pctPara = (dias: number) => TRAMOS_LARGO_TRATAMIENTO.find((t) => dias <= t.hastaDias)?.pct ?? 0;
  const filas = [...tramos].sort((a, b) => a.desde.getTime() - b.desde.getTime()).map((t) => {
    const computa = COMPUTAN.includes(t.estado);
    const inicio = acumulado;
    if (computa) acumulado += t.dias;
    return { ...t, computa, acumulado, pctHaberes: computa ? pctPara(inicio + 1) : null, pctAlFinal: computa ? pctPara(acumulado) : null };
  });
  const vigente = acumulado === 0 ? 100 : pctPara(acumulado);
  return { filas, acumulado, pctVigente: vigente, diasAl100: Math.max(0, 730 - acumulado), excede: acumulado > 1095 };
}
