import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, SolicitudLicencia } from '@prisma/client';
import { Actor, tienePermiso } from '../../common/actor';
import { sumarDias } from '../../common/fechas';
import { P } from '../../common/permisos';
import { accesoCompleto, CODIGO_TIPO_RESERVADO, ETIQUETA_TIPO_RESERVADO } from '../../common/sensitive/sensitive-data.policy';
import { ESTADOS_EFECTIVOS } from '../cierres/periodo';
import { parsearRegla } from '../nomenclador/regla.schema';

type Cliente = Prisma.TransactionClient;

/**
 * SPEC-003 · Libro de saldos. El consumo neto de una solicitud es su `diasComputados` mientras es efectiva y 0 si no.
 * Cada transición asienta solo la diferencia, con clave `solicitud:vN`: un reintento de la misma versión no duplica,
 * y una solicitud con varias designaciones o tramos consume una sola vez. Lo histórico nunca se borra: se compensa.
 */
export const consumoNeto = (s: Pick<SolicitudLicencia, 'estado' | 'diasComputados' | 'motivoId' | 'origen'>) =>
  s.motivoId && s.origen === 'SOLICITUD' && ESTADOS_EFECTIVOS.includes(s.estado) && s.diasComputados > 0 ? s.diasComputados : 0;

export async function asentarSaldo(tx: Cliente, a: Actor, s: SolicitudLicencia) {
  if (!s.motivoId || s.origen !== 'SOLICITUD') return null;
  const objetivo = consumoNeto(s);
  const actual = (await tx.movimientoSaldoLicencia.aggregate({ where: { solicitudId: s.id }, _sum: { dias: true } }))._sum.dias ?? 0;
  const diferencia = objetivo - actual;
  if (!diferencia) return null;
  const d = await tx.solicitudDesignacion.findFirst({ where: { solicitudId: s.id, reglaId: { not: null } }, include: { regla: true }, orderBy: { designacionId: 'asc' } });
  let unidad = 'DIAS_COMPUTADOS';
  try { if (d?.regla) unidad = parsearRegla(d.regla.definicion).unidad; } catch { /* regla histórica no parseable: se conserva la unidad genérica */ }
  const tipo = actual === 0 ? 'CONSUMO' : objetivo === 0 ? 'REVERSION' : 'AJUSTE';
  // Un ajuste por recorte se imputa al primer día que deja de ser licencia; consumo y reversión, al inicio.
  const fecha = tipo === 'AJUSTE' ? sumarDias(s.fechaHasta, 1) : s.fechaDesde;
  return tx.movimientoSaldoLicencia.create({
    data: {
      institucionId: s.institucionId, docenteId: s.docenteId, solicitudId: s.id, motivoId: s.motivoId, clave: `${s.id}:v${s.version}`,
      tipo, dias: diferencia, unidad, reglaId: d?.reglaId ?? null, fecha, actorId: a.usuarioId,
    },
  });
}

/** Ficha de saldo: movimientos del libro y, aparte, lo reservado por solicitudes todavía en trámite. */
export async function libroDeSaldos(db: Cliente, a: Actor, docenteId: string) {
  if (a.docenteId !== docenteId && ![P.DOCENTES_VER, P.LICENCIAS_VER_TODAS].some((x) => tienePermiso(a, x))) throw new ForbiddenException();
  if (!await db.docente.findFirst({ where: { id: docenteId, institucionId: a.institucionId }, select: { id: true } })) throw new NotFoundException('Docente no encontrado');
  const completo = accesoCompleto(a, docenteId);
  const movimientos = await db.movimientoSaldoLicencia.findMany({
    where: { institucionId: a.institucionId, docenteId }, orderBy: [{ creado: 'asc' }, { id: 'asc' }],
    include: { solicitud: { select: { numero: true, estado: true, fechaDesde: true, fechaHasta: true, tipoLicencia: { select: { sensible: true } },
      motivoNomenclador: { select: { codigo: true, nombre: true } } } }, regla: { select: { version: true } } },
  });
  const tramite = await db.solicitudLicencia.findMany({
    where: { institucionId: a.institucionId, docenteId, motivoId: { not: null }, origen: 'SOLICITUD',
      estado: { in: ['PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN', 'ELEVADA'] } },
    select: { id: true, numero: true, estado: true, diasComputados: true, motivoId: true, tipoLicencia: { select: { sensible: true } },
      motivoNomenclador: { select: { codigo: true, nombre: true } } },
  });
  const etiqueta = (sensible: boolean, m: { codigo: string; nombre: string } | null) =>
    sensible && !completo ? { codigo: CODIGO_TIPO_RESERVADO, nombre: ETIQUETA_TIPO_RESERVADO } : { codigo: m?.codigo ?? '', nombre: m?.nombre ?? '' };
  const porMotivo = new Map<string, { motivo: { codigo: string; nombre: string }; consumido: number; reservado: number }>();
  const fila = (motivoId: string, motivo: { codigo: string; nombre: string }) => {
    const k = motivo.codigo === CODIGO_TIPO_RESERVADO ? CODIGO_TIPO_RESERVADO : motivoId;
    if (!porMotivo.has(k)) porMotivo.set(k, { motivo, consumido: 0, reservado: 0 });
    return porMotivo.get(k)!;
  };
  const lista = movimientos.map((m) => {
    const motivo = etiqueta(m.solicitud.tipoLicencia.sensible, m.solicitud.motivoNomenclador);
    fila(m.motivoId ?? '', motivo).consumido += m.dias;
    return { id: m.id, fecha: m.fecha, creado: m.creado, tipo: m.tipo, dias: m.dias, unidad: m.unidad, clave: m.clave, reglaVersion: m.regla?.version ?? null,
      solicitudId: m.solicitudId, numero: m.solicitud.numero, estado: m.solicitud.estado, motivo };
  });
  for (const s of tramite) fila(s.motivoId!, etiqueta(s.tipoLicencia.sensible, s.motivoNomenclador)).reservado += s.diasComputados;
  return { movimientos: lista, totales: [...porMotivo.values()], tramite: tramite.map((s) => ({ id: s.id, numero: s.numero, estado: s.estado, dias: s.diasComputados })) };
}
