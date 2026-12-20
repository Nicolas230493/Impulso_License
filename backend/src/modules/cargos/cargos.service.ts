import { publicarHorario, semanal, validarFranjas } from '../asistencias/horario';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CircuitoService } from '../licencias/circuito.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Actor } from '../../common/actor';

import { CargoDto, CursoDto, DesignacionDto, EspacioDto, EdicionDto, PeriodoDesignacionDto } from './cargos.dto';
import { hoy } from '../../common/fechas';
import { alCorte, bloquearDocente, carga, fechaCivil, guardarPeriodo, vigenteEn } from './vigencia';
import { P } from '../../common/permisos';
import { ForbiddenException } from '@nestjs/common';
import { ExcepcionDto } from './cargos.dto';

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
    if (cargo.tipo === 'CARGO' && dto.horasCatedra != null) throw new BadRequestException('Un cargo sin equivalencia no admite horas cátedra');
    if (dto.fechaHasta && dto.fechaHasta < dto.fechaDesde) throw new BadRequestException('La fecha de cese no puede ser anterior a la de alta');
    validarFranjas(dto.horarios??[]);
  }

  async listarDesignaciones(a: Actor, docenteId?: string, soloActivas?: boolean, corte?: string) {
    const fecha = corte === undefined ? hoy() : fechaCivil(corte);
    const filas = await this.prisma.designacion.findMany({
      where: { docente: { institucionId: a.institucionId }, docenteId, periodos: soloActivas ? {some:vigenteEn(fecha)} : undefined },
      include: { cargo: true, curso: true, espacio: { include: { carrera: true } }, sede: true, periodos: { orderBy: { alta: 'asc' } }, ediciones:true, horarios: true, docente: { select: { id: true, apellido: true, nombre: true, legajo: true } } },
      orderBy: { fechaDesde: 'desc' },
    });
    return filas.map(d => semanal(alCorte(d,fecha),fecha));
  }

  async cargaDocente(a: Actor, id: string, desde: string, hasta?: string) {
    const inicio = fechaCivil(desde), fin = hasta ? fechaCivil(hasta) : inicio;
    if (fin < inicio) throw new BadRequestException('Intervalo inválido');
    if (!await this.prisma.docente.findFirst({where:{id,institucionId:a.institucionId}})) throw new NotFoundException();
    return carga(this.prisma,id,inicio,fin);
  }

  async excepcion(a: Actor, id: string, dto: ExcepcionDto) {
    const autorizado=a.roles.some(r=>
      (r.codigo==='ADMIN' && a.permisos.includes(P.CARGOS_GESTIONAR)) ||
      (r.codigo==='DIRECTIVO' && a.permisos.includes(P.CARGA_EXCEPCION)));
    if (!autorizado) throw new ForbiddenException();
    const desde=fechaCivil(dto.desde), hasta=fechaCivil(dto.hasta);
    if (!dto.motivo.trim() || hasta<desde) throw new BadRequestException('Revise motivo y vigencia');
    return this.prisma.$transaction(async tx=>{
      await bloquearDocente(tx,a,id);
      const ex=await tx.excepcionCarga.create({data:{docenteId:id,actorId:a.usuarioId,desde,hasta,motivo:dto.motivo,instrumento:dto.instrumento}});
      await this.auditoria.registrar(a,'CREAR','excepcion_carga',ex.id,null,ex,tx);
      return ex;
    });
  }

  async crearDesignacion(a: Actor, dto: DesignacionDto) {
    await this.validarReferencias(a, dto);
    const { horarios, fechaDesde, fechaHasta, motivoCambio: _motivo, ofertaId, ...resto } = dto;
    return this.prisma.$transaction(async (tx) => {
      await bloquearDocente(tx,a,dto.docenteId);
      const d = await tx.designacion.create({
        data: {
          ...resto,
          fechaDesde: fechaCivil(fechaDesde),
          fechaHasta: fechaHasta ? fechaCivil(fechaHasta) : null,

        },
        include: { horarios: true, cargo: true },
      });
      await this.auditoria.registrar(a, 'CREAR', 'designacion', d.id, null, d, tx);
      // El primer período de servicio nace con la designación (alta con su instrumento).
      const {avisos,maximo}=await guardarPeriodo(tx,this.auditoria,a,d,{alta:d.fechaDesde,baja:d.fechaHasta,dispAlta:d.instrumentoNumero ?? d.resolucion,revista:d.situacionRevista,horas:d.horasCatedra,ofertaId});
      if(horarios?.length) d.horarios=(await publicarHorario(tx,a,d.id,d.fechaDesde,horarios,'Alta de designación',0)).horarios;
      return { ...d, activa:d.fechaDesde<=hoy() && (!d.fechaHasta || d.fechaHasta>=hoy()), avisos,maximo };
    });
  }

  async horario(a: Actor,id:string,dto:EdicionDto) {
    const g=await this.designacionPropia(a,id);
    const desde=fechaCivil(dto.desde);
    if(desde<hoy() && !a.permisos.includes(P.HISTORIA_ACREDITAR))throw new ForbiddenException('Se requiere acreditar el historial');
    return this.prisma.$transaction(async tx=>{
      await bloquearDocente(tx,a,g.docenteId);
      const e=await publicarHorario(tx,a,id,desde,dto.horarios,dto.motivo,dto.version,dto.excepcion);
      await this.auditoria.registrar(a,'PUBLICAR_HORARIO','designacion',id,null,e,tx);
      return e;
    },{timeout:30000});
  }

  async actualizarDesignacion(a: Actor, id: string, dto: DesignacionDto) {
    const antes = await this.prisma.designacion.findFirst({ where: { id, docente: { institucionId: a.institucionId } }, include: { horarios: true } });
    if (!antes) throw new NotFoundException('Designación no encontrada');
    if (dto.docenteId !== antes.docenteId) throw new BadRequestException('No se puede cambiar el docente de una designación');
    await this.validarReferencias(a, dto);
    const { horarios, fechaDesde, fechaHasta, motivoCambio } = dto;
    if (dto.cargoId!==antes.cargoId || (dto.cursoId && dto.cursoId!==antes.cursoId) ||
        (dto.sedeId && dto.sedeId!==antes.sedeId) || (dto.espacioCurricularId && dto.espacioCurricularId!==antes.espacioCurricularId))
      throw new BadRequestException('Para otro cargo, sede o materia cree una designación');
    return this.prisma.$transaction(async (tx) => {
      await bloquearDocente(tx,a,antes.docenteId);
      const periodos=await tx.periodoDesignacion.findMany({where:{designacionId:id}});
      await this.verificarRectificacion(tx,a);
      if (periodos.length!==1) throw new BadRequestException('Seleccione un período del historial para rectificar');
      const {avisos,maximo}=await guardarPeriodo(tx,this.auditoria,a,antes,{
        alta:fechaCivil(fechaDesde),baja:fechaHasta?fechaCivil(fechaHasta):null,horas:dto.horasCatedra??null,
        revista:dto.situacionRevista,dispAlta:dto.instrumentoNumero??dto.resolucion,ofertaId:dto.ofertaId,
      },periodos[0],motivoCambio);
      if (horarios) {
        const ediciones=await tx.edicionHorario.findMany({where:{designacionId:id}});
        const actual=semanal({...antes,ediciones},hoy()).horarios;
        const claves=(hs:{diaSemana:number;horaDesde:string;horaHasta:string}[])=>hs.map(h=>[h.diaSemana,h.horaDesde,h.horaHasta].join('/')).sort().join(',');
        if(claves(horarios)!==claves(actual))
          throw new BadRequestException('Edite las franjas desde Asistencia con fecha de vigencia y motivo');
      }
      const d = await tx.designacion.update({
        where: { id },
        data: {turno:dto.turno,resolucion:dto.resolucion,instrumentoNumero:dto.instrumentoNumero},
        include: { horarios: true },
      });
      await this.auditoria.registrar(a, 'ACTUALIZAR', 'designacion', id, antes, d, tx);
      return { ...d, activa:d.fechaDesde<=hoy() && (!d.fechaHasta || d.fechaHasta>=hoy()), avisos,maximo };
    });
  }

  // ── Períodos de servicio (constancia de servicios) ──
  private async designacionPropia(a: Actor, id: string) {
    const d = await this.prisma.designacion.findFirst({ where: { id, docente: { institucionId: a.institucionId } } });
    if (!d) throw new NotFoundException('Designación no encontrada');
    return d;
  }

  private async verificarRectificacion(tx: import('@prisma/client').Prisma.TransactionClient, a:Actor) {
    if (!a.permisos.includes(P.HISTORIA_ACREDITAR)) throw new ForbiddenException('Falta permiso para rectificar el historial');
    const inst=await tx.institucion.findUniqueOrThrow({where:{id:a.institucionId},select:{dobleRevision:true}});
    if (inst.dobleRevision) throw new ForbiddenException('Use la bandeja de conciliación con doble revisión');
  }

  async agregarPeriodo(a: Actor, designacionId: string, dto: PeriodoDesignacionDto, periodoId?:string) {
    const d=await this.designacionPropia(a,designacionId);
    return this.prisma.$transaction(async tx=>{
      await bloquearDocente(tx,a,d.docenteId);
      const anterior=periodoId ? await tx.periodoDesignacion.findFirst({where:{id:periodoId,designacionId}}):null;
      if (periodoId) await this.verificarRectificacion(tx,a);
      if (periodoId && !anterior) throw new NotFoundException('Período no encontrado');
      const cargo=await tx.cargo.findUniqueOrThrow({where:{id:d.cargoId}});
      if (!dto.revista || (cargo.tipo==='HORAS_CATEDRA' && !dto.horas)) throw new BadRequestException('Complete revista y horas del período');
      return guardarPeriodo(tx,this.auditoria,a,d,{
        alta:fechaCivil(dto.alta), baja:dto.baja?fechaCivil(dto.baja):null, revista:dto.revista,horas:dto.horas??null,
        dispAlta:dto.dispAlta,dispBaja:dto.dispBaja,motivoBaja:dto.motivoBaja,
        hastaPrimeraObligacion:dto.hastaPrimeraObligacion,ofertaId:dto.ofertaId,
      },anterior??undefined,dto.motivoCambio);
    });
  }

  async eliminarPeriodo(a: Actor, designacionId: string, periodoId: string) {
    await this.designacionPropia(a,designacionId);
    throw new ForbiddenException('El historial se conserva. Rectifique el período con motivo');
  }

  async darDeBaja(a: Actor, id: string, fechaHasta: string, motivoCese?: string) {
    const antes = await this.prisma.designacion.findFirst({ where: { id, docente: { institucionId: a.institucionId } } });
    if (!antes) throw new NotFoundException('Designación no encontrada');
    const fh = fechaCivil(fechaHasta);
    if (fh < antes.fechaDesde) throw new BadRequestException('La fecha de cese no puede ser anterior a la de alta');
    return this.prisma.$transaction(async (tx) => {
      await bloquearDocente(tx,a,antes.docenteId);
      const p=await tx.periodoDesignacion.findFirst({where:{designacionId:id,baja:null}});
      if(fh<hoy()) await this.verificarRectificacion(tx,a);
      if(!p) throw new BadRequestException('No existe período abierto');
      await guardarPeriodo(tx,this.auditoria,a,antes,{alta:p.alta,baja:fh,revista:p.revista,horas:p.horas,motivoBaja:motivoCese},p,motivoCese?.trim()||'Baja administrativa');
      const d=await tx.designacion.findUniqueOrThrow({where:{id}});
      // Art. 350: el cese de un interino, transitorio o suplente cancela sus licencias (salvo maternidad y adopción).
      const licencias = fh<hoy() ? [] : await this.circuito.cancelarPorCese(tx, a, id, fh, motivoCese);
      await this.auditoria.registrar(a, 'BAJA', 'designacion', id, antes, { ...d, licenciasAfectadas: licencias }, tx);
      return { ...d, licenciasAfectadas: licencias };
    });
  }
}
