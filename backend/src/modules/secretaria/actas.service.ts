import { proyectarObligaciones } from '../asistencias/obligaciones';
import { eventos, excluidos } from '../asistencias/calendario';
import { ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { TareasService } from '../tareas/tareas.service';
import { TAREAS, ZONA_TAREAS } from '../tareas/calendario-tareas';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Actor } from '../../common/actor';
import { hoy, parseFecha } from '../../common/fechas';
import { dm, fechaLarga, generarPdf } from './documentos/pdf';
import { EnvioActaDto } from './secretaria.dto';

/** Plazo por defecto para presentar el justificativo, en días hábiles después de la inasistencia. */
export const PLAZO_JUSTIFICATIVO = 2;

/** Vencimiento del plazo: N días hábiles (lunes a viernes, sin feriados) después de la inasistencia. */
export function vencimientoJustificativo(fecha: Date, plazoDias: number, noLaborables: Set<string> = new Set()) {
  let f = fecha, n = 0;
  while (n < plazoDias) {
    f = new Date(f.getTime() + 86_400_000);
    if (f.getUTCDay() !== 0 && f.getUTCDay() !== 6 && !noLaborables.has(f.toISOString().slice(0, 10))) n++;
  }
  return f;
}

/**
 * Acta de inasistencia: constancia de que venció el plazo sin justificativo. Es el paso que convierte una ausencia
 * en injustificada (art. 313). Se genera sola cada mañana y se registra cuándo y a quién se envió por mail.
 */
@Injectable()
export class ActasService {
  private log = new Logger('Actas');

  constructor(private prisma: PrismaService, private auditoria: AuditoriaService, @Optional() private tareas?: TareasService) {
    tareas?.registrar('actas-inasistencia', () => this.generarTodas());
  }

  @Cron(TAREAS['actas-inasistencia'].cron, { timeZone: ZONA_TAREAS }) cronActas() { return this.tareas?.programada('actas-inasistencia'); }

  listar(a: Actor, pendientes?: boolean) {
    return this.prisma.actaInasistencia.findMany({
      where: { institucionId: a.institucionId, ...(pendientes ? { enviadaEn: null } : {}) },
      include: { docente: { select: { id: true, apellido: true, nombre: true, dni: true, email: true } } },
      orderBy: { generadaEn: 'desc' }, take: 200,
    });
  }

  /** Genera las actas de las inasistencias sin justificar cuyo plazo venció (una por docente). */
  async generar(institucionId: string, fecha = hoy(), plazoDias = PLAZO_JUSTIFICATIVO, usuarioId: string | null = null) {
    const desde = new Date(fecha.getTime() - 60 * 86_400_000);
    const [filas, yaEnActa, feriados] = await Promise.all([
      proyectarObligaciones(this.prisma,institucionId,desde,fecha),
      this.prisma.actaInasistencia.findMany({ where: { institucionId, generadaEn: { gte: desde } }, select: { asistenciaIds: true } }),
      eventos(this.prisma,institucionId,desde,fecha),
    ]);
    const enActa = new Set(yaEnActa.flatMap((x) => x.asistenciaIds));
    const vencidas=filas.flatMap(x=>{
      const r=x.registro;
      if(!r||x.conflictos.length||x.clasificacion!=='AUSENTE'||r.justificada||enActa.has(r.id))return [];
      return vencimientoJustificativo(r.fecha,plazoDias,excluidos(feriados,r.fecha,fecha,x.sedeId))<fecha?[r]:[];
    });
    // Una solicitud en trámite u otorgada que cubre el día justifica (o está por justificar) la ausencia.
    const cubiertas = new Set<string>();
    for (const x of vencidas) {
      const s = await this.prisma.solicitudLicencia.count({
        where: { institucionId,docenteId: x.docenteId,designaciones:{some:{designacionId:x.designacionId}}, estado: { notIn: ['BORRADOR', 'ANULADA', 'RECHAZADA'] }, fechaDesde: { lte: x.fecha }, fechaHasta: { gte: x.fecha } },
      });
      if (s) cubiertas.add(x.id);
    }
    const porDocente = new Map<string, typeof vencidas>();
    for (const x of vencidas.filter((v) => !cubiertas.has(v.id))) porDocente.set(x.docenteId, [...(porDocente.get(x.docenteId) ?? []), x]);
    const creadas = [];
    for (const [docenteId, lista] of porDocente) {
      const acta = await this.prisma.actaInasistencia.create({
        data: { institucionId, docenteId, asistenciaIds: lista.map((x) => x.id), fechas: [...new Set(lista.map((x) => x.fecha.getTime()))].map((t) => new Date(t)) },
      });
      await this.auditoria.registrar({ institucionId, usuarioId: usuarioId ?? undefined }, 'GENERAR_ACTA_INASISTENCIA', 'acta', acta.id, null, { docenteId, inasistencias: lista.length });
      creadas.push(acta);
    }
    return creadas;
  }

  async generarTodas() {
    let total = 0;
    const instituciones = await this.prisma.institucion.findMany({ where: { activa: true }, select: { id: true } });
    for (const i of instituciones) {
      const n = await this.generar(i.id).catch((e) => { this.log.error(e); return []; });
      if (n.length) this.log.log(`${n.length} actas de inasistencia generadas`);
      total += n.length;
    }
    return { actas: total };
  }

  async registrarEnvio(a: Actor, id: string, dto: EnvioActaDto) {
    const acta = await this.prisma.actaInasistencia.findFirst({ where: { id, institucionId: a.institucionId } });
    if (!acta) throw new NotFoundException('Acta no encontrada');
    if (acta.enviadaEn) throw new ConflictException('El envío del acta ya está registrado');
    const r = await this.prisma.actaInasistencia.update({
      where: { id }, data: { enviadaEn: dto.enviadaEn ? new Date(dto.enviadaEn) : new Date(), enviadaA: dto.enviadaA, enviadaPorId: a.usuarioId },
    });
    await this.auditoria.registrar(a, 'ENVIAR_ACTA_INASISTENCIA', 'acta', id, null, { enviadaA: dto.enviadaA });
    return r;
  }

  async pdf(a: Actor, id: string) {
    const acta = await this.prisma.actaInasistencia.findFirst({ where: { id, institucionId: a.institucionId }, include: { docente: true, institucion: true } });
    if (!acta) throw new NotFoundException('Acta no encontrada');
    const asistencias = await this.prisma.asistencia.findMany({
      where: { id: { in: acta.asistenciaIds } }, include: { designacion: { include: { cargo: true, espacio: { include: { carrera: true } } } } }, orderBy: { fecha: 'asc' },
    });
    const materias = [...new Set(asistencias.map((x) => {
      const g = x.designacion;
      return g.espacio ? `${g.espacio.nombre}${g.espacio.carrera ? ` (${g.espacio.carrera.sigla})` : ''}` : g.cargo.nombre;
    }))];
    const inst = acta.institucion;
    const buffer = await generarPdf({ titulo: 'Acta de inasistencia', margin: 56 }, (doc) => {
      doc.font('Helvetica-Bold').fontSize(12).text(inst.nombre, { align: 'center' });
      doc.moveDown(1).fontSize(12).text('ACTA DE INASISTENCIA', { align: 'center' });
      doc.moveDown(1).font('Helvetica').fontSize(10.5).text(
        `En ${inst.localidad ?? '__________'}, a los ${fechaLarga(acta.generadaEn)}, se deja constancia de que ${acta.docente.apellido}, ${acta.docente.nombre}, ` +
        `D.N.I. N° ${acta.docente.dni}, no presentó justificativo de las inasistencias de los días ${acta.fechas.map(dm).join(', ')} ` +
        `en ${materias.join('; ')}, vencido el plazo para hacerlo. En consecuencia, las inasistencias se consideran injustificadas (art. 313, Ley 647-E).`,
        { align: 'justify' });
      doc.moveDown(0.8).text(acta.enviadaEn
        ? `La presente se notificó por correo electrónico a ${acta.enviadaA} el ${fechaLarga(acta.enviadaEn)}.`
        : 'Notificación por correo electrónico: pendiente.');
      doc.moveDown(4).text('_______________________________', { align: 'right' }).text(`${inst.nombreAutoridad ? `${inst.nombreAutoridad}\n` : ''}${inst.tituloAutoridad}`, { align: 'right' });
    });
    return { nombre: `acta-inasistencia-${acta.docente.dni}-${acta.generadaEn.toISOString().slice(0, 10)}.pdf`, buffer };
  }

  /** Para pruebas y para regenerar a una fecha. */
  generarPara(a: Actor, fecha?: string, plazoDias?: number) {
    return this.generar(a.institucionId, fecha ? parseFecha(fecha) : hoy(), plazoDias ?? PLAZO_JUSTIFICATIVO, a.usuarioId);
  }
}
