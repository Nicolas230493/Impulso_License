import { ConflictException } from '@nestjs/common';
import { EstadoSolicitud, Prisma } from '@prisma/client';
import { DIA_MS, diasCorridos, formatoISO, hoy, sumarDias } from '../../common/fechas';

type Tx = Prisma.TransactionClient;

/**
 * SPEC-003 · Invariante de meses cerrados.
 *
 * Orden de bloqueos (todos los escritores): docente FOR UPDATE → institución FOR SHARE (calendario y meses) →
 * fila escrita. El cierre y la reapertura toman la institución FOR UPDATE y no bloquean docentes, así que no hay ciclo.
 * La base aplica el mismo control en triggers (exigir_meses_abiertos); esta función adelanta el 409 legible.
 */
export async function exigirMesesAbiertos(tx: Tx, institucionId: string, desde: Date | null, hasta: Date | null) {
  if (!desde || (hasta && hasta < desde)) return;
  const fin = hasta ? formatoISO(hasta) : null;
  try {
    await tx.$executeRaw`SELECT exigir_meses_abiertos(${institucionId}, ${formatoISO(desde)}::date, ${fin}::date)`;
  } catch (e) {
    const mes = mesCerrado(e);
    if (mes) throw new ConflictException(mensajeMesCerrado(mes));
    throw e;
  }
}

export const mensajeMesCerrado = (mes: string) =>
  `El período ${mes} está cerrado. Para modificarlo debe reabrirse con motivo autorizado.`;

/** Mes informado por el trigger (MES_CERRADO aaaa-mm), si el error proviene de la invariante. */
export function mesCerrado(e: unknown): string | null {
  const texto = String((e as { message?: string })?.message ?? '') + JSON.stringify((e as { meta?: unknown })?.meta ?? '');
  return texto.match(/MES_CERRADO (\d{4}-\d{2})/)?.[1] ?? null;
}

export const ESTADOS_EFECTIVOS: EstadoSolicitud[] = ['AUTORIZADA', 'FINALIZADA', 'INTERRUMPIDA', 'CANCELADA_CESE'];

/** Intervalo en que la licencia clasifica obligaciones (mismo criterio que la base y que asistencias). */
export function intervaloEfectivo(s: { estado: EstadoSolicitud; fechaDesde: Date; fechaHasta: Date; diasComputados: number },
  reincorporacion?: Date | null): { desde: Date; hasta: Date } | null {
  if (!ESTADOS_EFECTIVOS.includes(s.estado) || (s.estado === 'CANCELADA_CESE' && s.diasComputados <= 0)) return null;
  let hasta = s.fechaHasta;
  if (s.estado === 'FINALIZADA' && reincorporacion) hasta = new Date(Math.min(+hasta, +sumarDias(reincorporacion, -1)));
  return hasta < s.fechaDesde ? null : { desde: s.fechaDesde, hasta };
}

export const claveMes = (anio: number, mes: number) => `${anio}-${String(mes).padStart(2, '0')}`;
export const limitesMes = (anio: number, mes: number) => ({
  desde: new Date(Date.UTC(anio, mes - 1, 1)),
  hasta: new Date(Date.UTC(anio, mes, 0)),
});

/**
 * Vista de incidencia civil: días corridos de [desde, hasta] en cada mes. Un único total, repartido sin duplicar
 * (28/03–03/04 → marzo 4, abril 3). El criterio IL (mes de inicio) se informa aparte.
 */
export function diasPorMes(desde: Date, hasta: Date) {
  const r: { mes: string; dias: number }[] = [];
  if (hasta < desde) return r;
  for (let d = desde; d <= hasta;) {
    const finMes = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    const tope = finMes < hasta ? finMes : hasta;
    r.push({ mes: claveMes(d.getUTCFullYear(), d.getUTCMonth() + 1), dias: diasCorridos(d, tope) });
    d = new Date(+tope + DIA_MS);
  }
  return r;
}

/** El mes ya terminó en la fecha civil local: recién entonces puede cerrarse. */
export const mesTerminado = (anio: number, mes: number, fecha = hoy()) => limitesMes(anio, mes).hasta < fecha;
