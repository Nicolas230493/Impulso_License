import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { Actor, tienePermiso } from '../../common/actor';
import { formatoISO } from '../../common/fechas';
import { P } from '../../common/permisos';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { bloquearCalendario, eventos } from '../asistencias/calendario';
import { proyectarObligaciones, totales } from '../asistencias/obligaciones';
import { CerrarDto, ReabrirDto } from './cierres.dto';
import { claveMes, diasPorMes, intervaloEfectivo, limitesMes, mesTerminado } from './periodo';

type Tx = Prisma.TransactionClient;
type Hallazgo = { codigo: string; mensaje: string; cantidad: number };
export type Resumen = Awaited<ReturnType<CierresService['resumenMes']>>;

const EN_TRAMITE = ['PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN', 'ELEVADA'] as const;
/** JSON canónico (claves ordenadas): la huella se puede recalcular sobre lo guardado, aunque JSONB reordene claves. */
export const canonico = (o: unknown): string => Array.isArray(o) ? `[${o.map(canonico).join(',')}]`
  : o && typeof o === 'object' ? `{${Object.keys(o).sort().filter((k) => (o as Record<string, unknown>)[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonico((o as Record<string, unknown>)[k])}`).join(',')}}` : JSON.stringify(o) ?? 'null';
export const huella = (o: unknown) => createHash('sha256').update(canonico(JSON.parse(JSON.stringify(o)))).digest('hex');
const json = (o: unknown) => JSON.parse(JSON.stringify(o)) as Prisma.InputJsonValue;

/**
 * SPEC-003 · CIE-001..003. El cierre es la única fuente de protección del período: los triggers de la base consultan
 * su estado en cada escritura. Cerrar y reabrir toman la institución FOR UPDATE, el mismo recurso que los escritores
 * toman FOR SHARE: la operación ve todo lo confirmado antes y nada posterior la elude.
 */
@Injectable()
export class CierresService {
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService) {}

  async listar(a: Actor, anio: number) {
    const filas = await this.prisma.cierreMensual.findMany({ where: { institucionId: a.institucionId, anio }, orderBy: { mes: 'asc' } });
    return Array.from({ length: 12 }, (_, i) => {
      const f = filas.find((x) => x.mes === i + 1);
      return f ? { ...f, periodo: claveMes(anio, i + 1), materializado: true }
        : { id: null, anio, mes: i + 1, periodo: claveMes(anio, i + 1), estado: 'ABIERTO', revision: 0, version: 0, materializado: false };
    });
  }

  async detalle(a: Actor, id: string) {
    const c = await this.prisma.cierreMensual.findFirst({ where: { id, institucionId: a.institucionId },
      include: { eventos: { orderBy: { version: 'asc' } }, revisiones: { orderBy: { revision: 'asc' } } } });
    if (!c) throw new NotFoundException('Período no encontrado');
    return { ...c, periodo: claveMes(c.anio, c.mes) };
  }

  async diferencias(a: Actor, id: string, revision: number) {
    const r = await this.prisma.cierreRevision.findFirst({ where: { cierreId: id, revision, cierre: { institucionId: a.institucionId } } });
    if (!r) throw new NotFoundException('Revisión no encontrada');
    return { revision: r.revision, fecha: r.fecha, motivo: r.motivo, huella: r.huella, diferencias: r.diferencias };
  }

  /** Resumen consolidado del mes con identificadores de las fuentes. Mismo cálculo para preflight y cierre. */
  async resumenMes(tx: Tx, institucionId: string, anio: number, mes: number) {
    const { desde, hasta } = limitesMes(anio, mes);
    const filas = await proyectarObligaciones(tx, institucionId, desde, hasta, {});
    const obligaciones = totales(filas);
    // Reconciliación: la suma de los totales diarios debe coincidir con el total del mes.
    const porDia = new Map<string, typeof filas>();
    for (const f of filas) porDia.set(f.fecha, [...(porDia.get(f.fecha) ?? []), f]);
    const claves = ['programadas', 'registradas', 'pendientes', 'presentes', 'ausentes', 'licencias', 'paros', 'conflictos', 'minutosReloj'] as const;
    const discrepancias = claves.filter((k) => [...porDia.values()].reduce((n, x) => n + (totales(x)[k] as number), 0) !== obligaciones[k]);

    const solicitudes = await tx.solicitudLicencia.findMany({
      where: { institucionId, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } },
      select: { id: true, numero: true, version: true, estado: true, docenteId: true, fechaDesde: true, fechaHasta: true, diasComputados: true, origen: true,
        reincorporacion: { select: { fechaEfectiva: true } }, tipoLicencia: { select: { sensible: true } }, motivoNomenclador: { select: { codigo: true, planillaIL: true } },
        designaciones: { select: { designacionId: true, reglaId: true, regla: { select: { version: true } } }, orderBy: { designacionId: 'asc' } },
        documentos: { select: { verificado: true } } },
      orderBy: { numero: 'asc' },
    });
    const licencias = [];
    for (const s of solicitudes) {
      const ef = intervaloEfectivo(s, s.reincorporacion?.fechaEfectiva);
      if (!ef || ef.desde > hasta || ef.hasta < desde) continue;
      const enMes = diasPorMes(ef.desde < desde ? desde : ef.desde, ef.hasta > hasta ? hasta : ef.hasta)[0]?.dias ?? 0;
      licencias.push({
        id: s.id, numero: s.numero, version: s.version, estado: s.estado, docenteId: s.docenteId, origen: s.origen,
        // Sin diagnóstico: solo el código del nomenclador, y reservado si el tipo es sensible.
        motivoCodigo: s.tipoLicencia.sensible ? 'RESERVADO' : s.motivoNomenclador?.codigo ?? null, planillaIL: s.motivoNomenclador?.planillaIL ?? null,
        desde: formatoISO(ef.desde), hasta: formatoISO(ef.hasta), diasEnMes: enMes, diasComputados: s.diasComputados,
        mesInicioIL: s.fechaDesde >= desde && s.fechaDesde <= hasta,
        reglas: s.designaciones.map((d) => ({ designacionId: d.designacionId, reglaId: d.reglaId, version: d.regla?.version ?? null })),
        documentosSinVerificar: s.documentos.filter((d) => !d.verificado).length,
      });
    }
    const enTramite = solicitudes.filter((s) => (EN_TRAMITE as readonly string[]).includes(s.estado)).map((s) => s.numero);
    const borradores = solicitudes.filter((s) => s.estado === 'BORRADOR').map((s) => s.numero);
    const incidencias = await tx.incidencia.count({ where: { institucionId, estado: { in: ['PENDIENTE', 'EN_REVISION'] }, OR: [
      { asistencia: { fecha: { gte: desde, lte: hasta } } },
      { solicitud: { fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } } },
      { periodo: { alta: { lte: hasta }, OR: [{ baja: null }, { baja: { gte: desde } }] } },
    ] } });
    const cal = await eventos(tx, institucionId, desde, hasta);
    const registros = filas.filter((f) => f.registro).map((f) => `${f.registro!.id}@${f.registro!.version}`).sort();
    return {
      periodo: claveMes(anio, mes),
      obligaciones: { ...obligaciones, oficial: false },
      licencias,
      control: { discrepancias, enTramite, borradores, incidencias },
      fuentes: {
        eventos: cal.map((e) => `${e.id}@${e.version}`).sort(),
        asistencias: { cantidad: registros.length, huella: huella(registros) },
        reglas: [...new Set(licencias.flatMap((l) => l.reglas.map((r) => r.reglaId).filter(Boolean)))].sort(),
      },
    };
  }

  /** Bloqueantes y advertencias. Sin excepciones normativas inventadas: todo bloqueante impide cerrar. */
  evaluar(resumen: Resumen, anio: number, mes: number) {
    const o = resumen.obligaciones, c = resumen.control;
    const bloqueantes: Hallazgo[] = [], advertencias: Hallazgo[] = [];
    const si = (lista: Hallazgo[], cantidad: number, codigo: string, mensaje: string) => { if (cantidad) lista.push({ codigo, mensaje, cantidad }); };
    si(bloqueantes, mesTerminado(anio, mes) ? 0 : 1, 'MES_EN_CURSO', 'El mes todavía no terminó');
    si(bloqueantes, o.pendientes, 'PENDIENTES_DE_REGISTRO', 'Obligaciones programadas sin registro');
    si(bloqueantes, o.conflictos, 'CONFLICTOS', 'Obligaciones con conflicto de asistencia, licencia, horario o calendario');
    si(bloqueantes, c.enTramite.length, 'LICENCIAS_EN_TRAMITE', 'Licencias del mes sin resolver: ' + c.enTramite.join(', '));
    si(bloqueantes, c.incidencias, 'INCIDENCIAS_ABIERTAS', 'Casos de conciliación abiertos que alcanzan el mes');
    si(bloqueantes, c.discrepancias.length, 'TOTALES_DISCREPANTES', 'Los totales diarios no reconcilian con el mensual: ' + c.discrepancias.join(', '));
    si(advertencias, o.programadas ? 0 : 1, 'SIN_OBLIGACIONES', 'No hay obligaciones programadas: confirme que el mes no tuvo actividad');
    si(advertencias, c.borradores.length, 'BORRADORES', 'Solicitudes en borrador que alcanzan el mes: ' + c.borradores.join(', '));
    si(advertencias, resumen.licencias.reduce((n, l) => n + l.documentosSinVerificar, 0), 'DOCUMENTOS_SIN_VERIFICAR', 'Licencias efectivas con documentación sin verificar');
    si(advertencias, o.sinFranja, 'REGISTROS_SIN_FRANJA', 'Registros diarios anteriores sin franja');
    return { bloqueantes, advertencias };
  }

  /** Vista previa: no materializa el período ni escribe nada. */
  preflight(a: Actor, anio: number, mes: number) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await tx.cierreMensual.findUnique({ where: { institucionId_anio_mes: { institucionId: a.institucionId, anio, mes } } });
      const resumen = await this.resumenMes(tx, a.institucionId, anio, mes);
      return { periodo: claveMes(anio, mes), estado: actual?.estado ?? 'ABIERTO', version: actual?.version ?? 0, revision: actual?.revision ?? 0,
        ...this.evaluar(resumen, anio, mes), resumen };
    }, { isolationLevel: 'RepeatableRead', timeout: 60000, maxWait: 10_000 });
  }

  async cerrar(a: Actor, dto: CerrarDto, id?: string) {
    if (!tienePermiso(a, P.CIERRES_CERRAR)) throw new ForbiddenException();
    if (!dto.motivo?.trim()) throw new BadRequestException('Indique el motivo del cierre');
    return this.reintentar(() => this.prisma.$transaction(async (tx) => {
      await bloquearCalendario(tx, a.institucionId, true);
      let c = id ? await tx.cierreMensual.findFirst({ where: { id, institucionId: a.institucionId } })
        : await tx.cierreMensual.findUnique({ where: { institucionId_anio_mes: { institucionId: a.institucionId, anio: dto.anio!, mes: dto.mes! } } });
      if (id && !c) throw new NotFoundException('Período no encontrado');
      if ((c?.version ?? 0) !== dto.version) throw new ConflictException('El período cambió. Actualice antes de cerrar');
      if (c && c.estado === 'CERRADO') throw new ConflictException('El período ya está cerrado');
      if (id && c!.estado !== 'REABIERTO') throw new ConflictException('Solo se recierra un período reabierto');
      const anio = c?.anio ?? dto.anio!, mes = c?.mes ?? dto.mes!;
      c ??= await tx.cierreMensual.create({ data: { institucionId: a.institucionId, anio, mes } });
      const resumen = await this.resumenMes(tx, a.institucionId, anio, mes);
      const { bloqueantes, advertencias } = this.evaluar(resumen, anio, mes);
      if (bloqueantes.length) throw new UnprocessableEntityException({ message: 'El período tiene bloqueantes', errores: bloqueantes.map((b) => b.mensaje), bloqueantes });
      if (advertencias.length && !dto.confirmarAdvertencias)
        throw new UnprocessableEntityException({ message: 'Confirme las advertencias para cerrar', errores: advertencias.map((b) => b.mensaje), advertencias });
      const revision = c.revision + 1;
      const previa = c.revision ? await tx.cierreRevision.findUnique({ where: { cierreId_revision: { cierreId: c.id, revision: c.revision } } }) : null;
      const diferencias = previa ? comparar(previa.resumen as unknown as Resumen, resumen) : null;
      await tx.cierreRevision.create({ data: { cierreId: c.id, revision, actorId: a.usuarioId, motivo: dto.motivo.trim(), resumen: json(resumen),
        huella: huella(resumen), diferencias: diferencias ? json(diferencias) : Prisma.DbNull } });
      await tx.cierreEvento.create({ data: { cierreId: c.id, version: c.version + 1, desde: c.estado, hacia: 'CERRADO', revision, actorId: a.usuarioId,
        motivo: dto.motivo.trim() } });
      const r = await tx.cierreMensual.update({ where: { id: c.id, version: c.version }, data: { estado: 'CERRADO', revision, version: { increment: 1 }, actualizado: new Date() } });
      await this.auditoria.registrar(a, previa ? 'RECERRAR_MES' : 'CERRAR_MES', 'cierre_mensual', c.id, { estado: c.estado, revision: c.revision },
        { estado: 'CERRADO', revision, advertencias: advertencias.map((x) => x.codigo), diferencias: !!diferencias }, tx);
      return { ...r, periodo: claveMes(anio, mes), advertencias, diferencias };
    }, { timeout: 60000 }));
  }

  async reabrir(a: Actor, id: string, dto: ReabrirDto) {
    if (!tienePermiso(a, P.CIERRES_REABRIR)) throw new ForbiddenException();
    if (!dto.motivo?.trim()) throw new BadRequestException('Indique el motivo de la reapertura');
    return this.reintentar(() => this.prisma.$transaction(async (tx) => {
      await bloquearCalendario(tx, a.institucionId, true);
      const c = await tx.cierreMensual.findFirst({ where: { id, institucionId: a.institucionId } });
      if (!c) throw new NotFoundException('Período no encontrado');
      if (c.version !== dto.version) throw new ConflictException('El período cambió. Actualice antes de reabrir');
      if (c.estado !== 'CERRADO') throw new ConflictException('Solo se reabre un período cerrado');
      await tx.cierreEvento.create({ data: { cierreId: c.id, version: c.version + 1, desde: 'CERRADO', hacia: 'REABIERTO', revision: c.revision,
        actorId: a.usuarioId, motivo: dto.motivo.trim(), instrumento: dto.instrumento?.trim() || null } });
      const r = await tx.cierreMensual.update({ where: { id: c.id, version: c.version }, data: { estado: 'REABIERTO', version: { increment: 1 }, actualizado: new Date() } });
      await this.auditoria.registrar(a, 'REABRIR_MES', 'cierre_mensual', c.id, { estado: 'CERRADO', revision: c.revision },
        { estado: 'REABIERTO', motivo: dto.motivo, instrumento: dto.instrumento }, tx);
      return { ...r, periodo: claveMes(c.anio, c.mes) };
    }, { timeout: 30000 }));
  }

  /** Reintento acotado ante interbloqueo o conflicto de serialización (P2034). */
  private async reintentar<T>(fn: () => Promise<T>, intentos = 3): Promise<T> {
    for (let i = 1; ; i++) {
      try { return await fn(); } catch (e) {
        if (i >= intentos || (e as { code?: string }).code !== 'P2034') throw e;
      }
    }
  }
}

/** Diferencias entre dos revisiones. Las anteriores siguen consultables; los documentos emitidos se rectifican en SPEC-004. */
export function comparar(antes: Resumen, despues: Resumen) {
  const obligaciones = Object.fromEntries(Object.keys(despues.obligaciones)
    .filter((k) => JSON.stringify((antes.obligaciones as Record<string, unknown>)[k]) !== JSON.stringify((despues.obligaciones as Record<string, unknown>)[k]))
    .map((k) => [k, { antes: (antes.obligaciones as Record<string, unknown>)[k] ?? null, despues: (despues.obligaciones as Record<string, unknown>)[k] }]));
  const previa = new Map(antes.licencias.map((l) => [l.id, l]));
  const actual = new Map(despues.licencias.map((l) => [l.id, l]));
  const licencias = {
    agregadas: despues.licencias.filter((l) => !previa.has(l.id)).map((l) => l.numero),
    quitadas: antes.licencias.filter((l) => !actual.has(l.id)).map((l) => l.numero),
    modificadas: despues.licencias.filter((l) => previa.has(l.id) && JSON.stringify(previa.get(l.id)) !== JSON.stringify(l)).map((l) => l.numero),
  };
  return {
    obligaciones, licencias,
    asistencias: antes.fuentes.asistencias.huella !== despues.fuentes.asistencias.huella,
    calendario: JSON.stringify(antes.fuentes.eventos) !== JSON.stringify(despues.fuentes.eventos),
    // Los documentos emitidos con la revisión anterior no se tocan: quedan marcados para rectificación (SPEC-004).
    requiereRectificacion: true,
  };
}
