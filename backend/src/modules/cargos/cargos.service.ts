import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CircuitoService } from '../licencias/circuito.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Actor } from '../../common/actor';
import { parseFecha } from '../../common/fechas';
import { CargoDto, CursoDto, DesignacionDto, EspacioDto, HorarioDto, PeriodoDesignacionDto } from './cargos.dto';
import { TOPE_HORAS_CATEDRA } from '../secretaria/normalizacion';
import { Prisma } from '@prisma/client';

/** Horas cátedra activas de un docente (para el aviso de más de 32 horas). */
export async function horasCatedraActivas(db: Prisma.TransactionClient | PrismaService, docenteId: string) {
  const r = await db.designacion.aggregate({ where: { docenteId, activa: true }, _sum: { horasCatedra: true } });
  return r._sum.horasCatedra ?? 0;
}

export const avisoHoras = (horas: number) =>
  horas > TOPE_HORAS_CATEDRA ? [`El docente suma ${horas} horas cátedra activas: supera el máximo de ${TOPE_HORAS_CATEDRA}.`] : [];

@Injectable()
export class CargosService {
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService, private circuito: CircuitoService) {}

  // ── Catálogos simples ──
  listarCargos(a: Actor) {
    return this.prisma.cargo.findMany({ where: { institucionId: a.institucionId }, orderBy: { nombre: 'asc' } });
  }
  async guardarCargo(a: Actor, dto: CargoDto, id?: string) {
    if (id) await this.prisma.cargo.findFirstOrThrow({ where: { id, institucionId: a.institucionId } });
    const r = id
      ? await this.prisma.cargo.update({ where: { id }, data: dto })
      : await this.prisma.cargo.create({ data: { ...dto, institucionId: a.institucionId } });
    await this.auditoria.registrar(a, id ? 'ACTUALIZAR' : 'CREAR', 'cargo', r.id, null, r);
    return r;
  }

  listarCursos(a: Actor, ciclo?: number) {
    return this.prisma.curso.findMany({
      where: { institucionId: a.institucionId, cicloLectivo: ciclo },
      orderBy: [{ cicloLectivo: 'desc' }, { anio: 'asc' }, { division: 'asc' }],
    });
  }
  async guardarCurso(a: Actor, dto: CursoDto, id?: string) {
    if (id) await this.prisma.curso.findFirstOrThrow({ where: { id, institucionId: a.institucionId } });
    const data = { ...dto, nombre: `${dto.anio}° ${dto.division.toUpperCase()}`, division: dto.division.toUpperCase() };
    const r = id ? await this.prisma.curso.update({ where: { id }, data }) : await this.prisma.curso.create({ data: { ...data, institucionId: a.institucionId } });
    await this.auditoria.registrar(a, id ? 'ACTUALIZAR' : 'CREAR', 'curso', r.id, null, r);
    return r;
  }

  listarEspacios(a: Actor) {
    return this.prisma.espacioCurricular.findMany({ where: { institucionId: a.institucionId }, include: { carrera: { select: { id: true, sigla: true, nombre: true } } }, orderBy: { nombre: 'asc' } });
  }
  async guardarEspacio(a: Actor, dto: EspacioDto, id?: string) {
    if (id) await this.prisma.espacioCurricular.findFirstOrThrow({ where: { id, institucionId: a.institucionId } });
    if (dto.carreraId && !(await this.prisma.carrera.findFirst({ where: { id: dto.carreraId, institucionId: a.institucionId } }))) throw new BadRequestException('Carrera inexistente');
    const r = id
      ? await this.prisma.espacioCurricular.update({ where: { id }, data: dto })
      : await this.prisma.espacioCurricular.create({ data: { ...dto, institucionId: a.institucionId } });
    await this.auditoria.registrar(a, id ? 'ACTUALIZAR' : 'CREAR', 'espacio_curricular', r.id, null, r);
    return r;
  }

  // ── Designaciones ──
  private validarHorarios(horarios: HorarioDto[] = []) {
    for (const h of horarios) if (h.horaHasta <= h.horaDesde) throw new BadRequestException(`Horario inválido: ${h.horaDesde}–${h.horaHasta}`);
    for (let i = 0; i < horarios.length; i++)
      for (let j = i + 1; j < horarios.length; j++) {
        const x = horarios[i], y = horarios[j];
        if (x.diaSemana === y.diaSemana && x.horaDesde < y.horaHasta && y.horaDesde < x.horaHasta)
          throw new BadRequestException('Hay franjas horarias superpuestas en la designación');
      }
  }

  private async validarReferencias(a: Actor, dto: DesignacionDto) {
    if (dto.sedeId && !(await this.prisma.sede.findFirst({ where: { id: dto.sedeId, institucionId: a.institucionId } }))) throw new BadRequestException('Sede inexistente');
    const [docente, cargo, curso, espacio] = await Promise.all([
      this.prisma.docente.findFirst({ where: { id: dto.docenteId, institucionId: a.institucionId } }),
      this.prisma.cargo.findFirst({ where: { id: dto.cargoId, institucionId: a.institucionId } }),
      dto.cursoId ? this.prisma.curso.findFirst({ where: { id: dto.cursoId, institucionId: a.institucionId } }) : true,
      dto.espacioCurricularId ? this.prisma.espacioCurricular.findFirst({ where: { id: dto.espacioCurricularId, institucionId: a.institucionId } }) : true,
    ]);
    if (!docente) throw new BadRequestException('Docente inexistente');
    if (!cargo) throw new BadRequestException('Cargo inexistente');
    if (!curso) throw new BadRequestException('Curso inexistente');
    if (!espacio) throw new BadRequestException('Espacio curricular inexistente');
    if (cargo.tipo === 'HORAS_CATEDRA' && !dto.horasCatedra) throw new BadRequestException('Indique la cantidad de horas cátedra');
    if (dto.fechaHasta && dto.fechaHasta < dto.fechaDesde) throw new BadRequestException('La fecha de cese no puede ser anterior a la de alta');
    this.validarHorarios(dto.horarios);
  }

  listarDesignaciones(a: Actor, docenteId?: string, soloActivas?: boolean) {
    return this.prisma.designacion.findMany({
      where: { docente: { institucionId: a.institucionId }, docenteId, activa: soloActivas ? true : undefined },
      include: { cargo: true, curso: true, espacio: { include: { carrera: true } }, sede: true, periodos: { orderBy: { alta: 'asc' } }, horarios: true, docente: { select: { id: true, apellido: true, nombre: true, legajo: true } } },
      orderBy: { fechaDesde: 'desc' },
    });
  }

  async crearDesignacion(a: Actor, dto: DesignacionDto) {
    await this.validarReferencias(a, dto);
    const { horarios, fechaDesde, fechaHasta, ...resto } = dto;
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.designacion.create({
        data: {
          ...resto,
          fechaDesde: parseFecha(fechaDesde),
          fechaHasta: fechaHasta ? parseFecha(fechaHasta) : null,
          horarios: horarios?.length ? { create: horarios } : undefined,
        },
        include: { horarios: true, cargo: true },
      });
      await this.auditoria.registrar(a, 'CREAR', 'designacion', d.id, null, d, tx);
      // El primer período de servicio nace con la designación (alta con su instrumento).
      await tx.periodoDesignacion.create({ data: { designacionId: d.id, alta: d.fechaDesde, baja: d.fechaHasta, dispAlta: d.instrumentoNumero ?? d.resolucion } });
      return { ...d, avisos: avisoHoras(await horasCatedraActivas(tx, d.docenteId)) };
    });
  }

  async actualizarDesignacion(a: Actor, id: string, dto: DesignacionDto) {
    const antes = await this.prisma.designacion.findFirst({ where: { id, docente: { institucionId: a.institucionId } }, include: { horarios: true } });
    if (!antes) throw new NotFoundException('Designación no encontrada');
    if (dto.docenteId !== antes.docenteId) throw new BadRequestException('No se puede cambiar el docente de una designación');
    await this.validarReferencias(a, dto);
    const { horarios, fechaDesde, fechaHasta, docenteId: _d, ...resto } = dto;
    return this.prisma.$transaction(async (tx) => {
      if (horarios) {
        // Los horarios referenciados por coberturas de reemplazo no se pueden borrar.
        const enUso = await tx.cobertura.count({ where: { horario: { designacionId: id } } });
        if (enUso) throw new BadRequestException('La designación tiene horarios cubiertos por reemplazos; no pueden reemplazarse.');
        await tx.horario.deleteMany({ where: { designacionId: id } });
        await tx.horario.createMany({ data: horarios.map((h) => ({ ...h, designacionId: id })) });
      }
      const d = await tx.designacion.update({
        where: { id },
        data: { ...resto, fechaDesde: parseFecha(fechaDesde), fechaHasta: fechaHasta ? parseFecha(fechaHasta) : null },
        include: { horarios: true },
      });
      await this.auditoria.registrar(a, 'ACTUALIZAR', 'designacion', id, antes, d, tx);
      return { ...d, avisos: avisoHoras(await horasCatedraActivas(tx, d.docenteId)) };
    });
  }

  // ── Períodos de servicio (constancia de servicios) ──
  private async designacionPropia(a: Actor, id: string) {
    const d = await this.prisma.designacion.findFirst({ where: { id, docente: { institucionId: a.institucionId } } });
    if (!d) throw new NotFoundException('Designación no encontrada');
    return d;
  }

  async agregarPeriodo(a: Actor, designacionId: string, dto: PeriodoDesignacionDto) {
    await this.designacionPropia(a, designacionId);
    if (dto.baja && dto.baja < dto.alta) throw new BadRequestException('La baja no puede ser anterior al alta');
    const p = await this.prisma.periodoDesignacion.create({
      data: { designacionId, alta: parseFecha(dto.alta), baja: dto.baja ? parseFecha(dto.baja) : null, dispAlta: dto.dispAlta, dispBaja: dto.dispBaja, motivoBaja: dto.motivoBaja, hastaPrimeraObligacion: dto.hastaPrimeraObligacion ?? false },
    });
    await this.auditoria.registrar(a, 'CREAR', 'periodo_designacion', p.id, null, p);
    return p;
  }

  async eliminarPeriodo(a: Actor, designacionId: string, periodoId: string) {
    await this.designacionPropia(a, designacionId);
    const p = await this.prisma.periodoDesignacion.findFirst({ where: { id: periodoId, designacionId } });
    if (!p) throw new NotFoundException('Período no encontrado');
    await this.prisma.periodoDesignacion.delete({ where: { id: periodoId } });
    await this.auditoria.registrar(a, 'ELIMINAR', 'periodo_designacion', periodoId, p, null);
  }

  async darDeBaja(a: Actor, id: string, fechaHasta: string, motivoCese?: string) {
    const antes = await this.prisma.designacion.findFirst({ where: { id, docente: { institucionId: a.institucionId } } });
    if (!antes) throw new NotFoundException('Designación no encontrada');
    const fh = parseFecha(fechaHasta);
    if (fh < antes.fechaDesde) throw new BadRequestException('La fecha de cese no puede ser anterior a la de alta');
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.designacion.update({ where: { id }, data: { activa: false, fechaHasta: fh, motivoCese } });
      const abierto = await tx.periodoDesignacion.findFirst({ where: { designacionId: id, baja: null }, orderBy: { alta: 'desc' } });
      if (abierto) await tx.periodoDesignacion.update({ where: { id: abierto.id }, data: { baja: fh, motivoBaja: motivoCese } });
      // Art. 350: el cese de un interino, transitorio o suplente cancela sus licencias (salvo maternidad y adopción).
      const licencias = await this.circuito.cancelarPorCese(tx, a, id, fh, motivoCese);
      await this.auditoria.registrar(a, 'BAJA', 'designacion', id, antes, { ...d, licenciasAfectadas: licencias }, tx);
      return { ...d, licenciasAfectadas: licencias };
    });
  }
}
