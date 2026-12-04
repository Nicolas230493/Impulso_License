import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { SolicitudesService } from '../licencias/solicitudes.service';
import { Actor } from '../../common/actor';
import { parseFecha, sumarDias } from '../../common/fechas';
import { SIGLAS_LICENCIA } from './normalizacion';
import { etiquetasTramite, Etiqueta } from './tramite';
import { CalendarioEscolarDto, CarreraDto, DiaNoLaborableDto, SedeDto } from './secretaria.dto';

@Injectable()
export class EstructuraService {
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService, private solicitudes: SolicitudesService) {}

  // ── Sedes y carreras ──
  listarSedes(a: Actor) {
    return this.prisma.sede.findMany({ where: { institucionId: a.institucionId }, orderBy: [{ principal: 'desc' }, { nombre: 'asc' }] });
  }
  async guardarSede(a: Actor, dto: SedeDto, id?: string) {
    if (id) await this.prisma.sede.findFirstOrThrow({ where: { id, institucionId: a.institucionId } });
    const r = await this.prisma.$transaction(async (tx) => {
      // Una sola sede principal.
      if (dto.principal) await tx.sede.updateMany({ where: { institucionId: a.institucionId, principal: true, ...(id ? { id: { not: id } } : {}) }, data: { principal: false } });
      return id ? tx.sede.update({ where: { id }, data: dto }) : tx.sede.create({ data: { ...dto, institucionId: a.institucionId } });
    });
    await this.auditoria.registrar(a, id ? 'ACTUALIZAR' : 'CREAR', 'sede', r.id, null, r);
    return r;
  }

  listarCarreras(a: Actor) {
    return this.prisma.carrera.findMany({ where: { institucionId: a.institucionId }, include: { sede: { select: { id: true, nombre: true } } }, orderBy: { sigla: 'asc' } });
  }
  async guardarCarrera(a: Actor, dto: CarreraDto, id?: string) {
    if (id) await this.prisma.carrera.findFirstOrThrow({ where: { id, institucionId: a.institucionId } });
    if (dto.sedeId && !(await this.prisma.sede.findFirst({ where: { id: dto.sedeId, institucionId: a.institucionId } }))) throw new BadRequestException('Sede inexistente');
    const data = { ...dto, sigla: dto.sigla.toUpperCase() };
    const r = id ? await this.prisma.carrera.update({ where: { id }, data }) : await this.prisma.carrera.create({ data: { ...data, institucionId: a.institucionId } });
    await this.auditoria.registrar(a, id ? 'ACTUALIZAR' : 'CREAR', 'carrera', r.id, null, r);
    return r;
  }

  // ── Calendario escolar del IES ──
  async calendario(a: Actor, anio: number) {
    const [meses, noLaborables] = await Promise.all([
      this.prisma.calendarioEscolar.findMany({ where: { institucionId: a.institucionId, anio }, orderBy: { mes: 'asc' } }),
      this.prisma.feriado.findMany({ where: { institucionId: a.institucionId, fecha: { gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) } }, orderBy: { fecha: 'asc' } }),
    ]);
    return { anio, meses, noLaborables };
  }
  async guardarCalendario(a: Actor, dto: CalendarioEscolarDto) {
    await this.prisma.$transaction(dto.meses.map((m) => this.prisma.calendarioEscolar.upsert({
      where: { institucionId_anio_mes: { institucionId: a.institucionId, anio: dto.anio, mes: m.mes } },
      create: { institucionId: a.institucionId, anio: dto.anio, mes: m.mes, diasClase: m.diasClase, diasOtrasObligaciones: m.diasOtrasObligaciones ?? 0 },
      update: { diasClase: m.diasClase, diasOtrasObligaciones: m.diasOtrasObligaciones ?? 0 },
    })));
    await this.auditoria.registrar(a, 'ACTUALIZAR', 'calendario_escolar', null, null, dto);
    return this.calendario(a, dto.anio);
  }
  /** Feriado, asueto o receso con su motivo (el encabezado de la planilla mensual los lista). */
  async agregarNoLaborable(a: Actor, dto: DiaNoLaborableDto) {
    if (dto.fechaHasta && dto.fechaHasta < dto.fecha) throw new BadRequestException('La fecha hasta es anterior a la fecha desde');
    const f = await this.prisma.feriado.create({
      data: { institucionId: a.institucionId, fecha: parseFecha(dto.fecha), fechaHasta: dto.fechaHasta ? parseFecha(dto.fechaHasta) : null, descripcion: dto.descripcion, tipo: dto.tipo, alcance: 'INSTITUCION' },
    });
    await this.auditoria.registrar(a, 'CREAR', 'feriado', f.id, null, f);
    return f;
  }

  // ── Atajos de siglas ──
  async siglas(a: Actor) {
    const motivos = await this.prisma.motivoLicencia.findMany({
      where: { codigo: { in: Object.values(SIGLAS_LICENCIA).map((s) => s.motivo) }, activo: true, regimen: { institucionId: a.institucionId, activo: true } },
      select: { id: true, codigo: true, nombre: true },
    });
    return Object.entries(SIGLAS_LICENCIA).map(([sigla, s]) => ({ sigla, ...s, motivoId: motivos.find((m) => m.codigo === s.motivo)?.id ?? null }));
  }

  // ── Tablero de Secretaría ──
  /** Trámites abiertos con su estado derivado ("Falta RM", documentación incompleta, fuera de término) y actas sin enviar. */
  async tablero(a: Actor) {
    const sols = await this.prisma.solicitudLicencia.findMany({
      where: {
        institucionId: a.institucionId, estado: { in: ['PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN', 'ELEVADA', 'AUTORIZADA'] },
        fechaHasta: { gte: sumarDias(new Date(), -365) },
      },
      select: {
        id: true, numero: true, estado: true, reservada: true, continua: true, fechaSolicitud: true, fechaDesde: true, fechaHasta: true, fechaEvento: true,
        docente: { select: { id: true, apellido: true, nombre: true } },
        motivoNomenclador: { select: { agrupacion: true } },
        designaciones: { select: { varianteId: true } },
        instrumentos: { select: { tipo: true, favorable: true } },
        documentos: { select: { tipoDocumento: true, createdAt: true } },
      },
      orderBy: { fechaDesde: 'asc' },
    });
    const grupos: Record<Etiqueta, { id: string; numero: string; estado: string; docente: string; desde: Date; hasta: Date; detalle?: string }[]> =
      { FALTA_RM: [], DOCUMENTACION_INCOMPLETA: [], FUERA_DE_TERMINO: [], RESERVADO: [], CONTINUA: [] };
    for (const s of sols) {
      const regla = await this.solicitudes.reglaDeSolicitud(this.prisma, s);
      for (const e of etiquetasTramite(s, { regla })) {
        // Sin motivo ni código: el tablero no expone el tipo de licencia.
        grupos[e.codigo].push({ id: s.id, numero: s.numero, estado: s.estado, docente: `${s.docente.apellido}, ${s.docente.nombre}`, desde: s.fechaDesde, hasta: s.fechaHasta, detalle: e.codigo === 'RESERVADO' ? undefined : e.detalle });
      }
    }
    const actasSinEnviar = await this.prisma.actaInasistencia.count({ where: { institucionId: a.institucionId, enviadaEn: null } });
    return { ...grupos, actasSinEnviar, conteos: Object.fromEntries(Object.entries(grupos).map(([k, v]) => [k, v.length])) };
  }
}
