import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { P } from '../../common/permisos';
import { fechaCivil } from '../cargos/vigencia';
import { registrarCaso } from '../cargos/incidencias';
import { ConsultaObligacionesDto, LoteDto, RectificarDto } from './asistencias.dto';
import { bloquearCalendario, ventana } from './calendario';
import { exigirMesesAbiertos } from '../cierres/periodo';
import { AgendaDiaria } from './agenda-diaria';
import { franjas } from './horario';
import { clasificar, huella, json, proyectarObligaciones, totales } from './obligaciones';
import { bloquearDocente, vigenteEn, alCorte } from '../cargos/vigencia';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Actor } from '../../common/actor';
import { hoy, parseFecha, sumarDias } from '../../common/fechas';
import { NovedadDto, PlanillaAsistenciaDto } from './asistencias.dto';

@Injectable()
export class AsistenciasService {
  private readonly agenda = new AgendaDiaria();
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService) {}

  /** Planilla diaria: designaciones vigentes con su registro y si el docente está de licencia ese día. */
  async planilla(a: Actor, fechaStr?: string, pagina?: number) {
    const fecha = fechaStr ? fechaCivil(fechaStr) : hoy();
    const porPagina = 50;
    const where = { docente: { institucionId: a.institucionId }, periodos: { some: vigenteEn(fecha) } };
    const designaciones = await this.prisma.designacion.findMany({
      where,
      ...(pagina && { skip: (pagina - 1) * porPagina, take: porPagina }),
      include: {
        docente: { select: { id: true, apellido: true, nombre: true, legajo: true } },
        periodos:{where:vigenteEn(fecha)},cargo: true, curso: true, espacio: true,
        ediciones:true,horarios: { where: { diaSemana: ((fecha.getUTCDay() + 6) % 7) + 1 } },
        asistencias: { where: { fecha,institucionId:a.institucionId } },
        solicitudes: {
          where: { solicitud: { institucionId:a.institucionId,estado: { in: ['AUTORIZADA','FINALIZADA','INTERRUMPIDA','CANCELADA_CESE'] }, fechaDesde: { lte: fecha }, fechaHasta: { gte: fecha } } },
          select: { solicitud: { select: { id: true, numero: true, reincorporacion: { select: { fechaEfectiva: true } } } } },
        },
      },
      orderBy: [{ docente: { apellido: 'asc' } }, { id: 'asc' }],
    });
    return {
      fecha,
      ...(pagina && { pagina, porPagina, total: await this.prisma.designacion.count({ where }) }),
      filas: designaciones.map(g=>alCorte(g,fecha)).map(({ asistencias, solicitudes, ...d }) => {
        const hs=franjas(d,fecha);
        const propios=asistencias.filter(x=>x.docenteId===d.docenteId);
        const lic = solicitudes.map((s) => s.solicitud).find((s) => !s.reincorporacion || s.reincorporacion.fechaEfectiva > fecha);
        return { ...d, horarios:hs, registro:propios.length===1&&(hs.length===1&&propios[0].horarioId===hs[0].id||!propios[0].horarioId)?propios[0]:null, requiereFranja:hs.length!==1, licencia: lic ? { id: lic.id, numero: lic.numero } : null, tieneClase: hs.length > 0 };
      }),
    };
  }


  consultar(a:Actor,q:ConsultaObligacionesDto,modo='obligaciones'){
    const {desde,hasta}=ventana(q.desde,q.hasta,62);
    const pagina=q.pagina??1;
    return this.prisma.$transaction(async tx=>{
      if(q.sedeId)await tx.sede.findFirstOrThrow({where:{institucionId:a.institucionId,id:q.sedeId}});
      if(q.docenteId)await tx.docente.findFirstOrThrow({where:{institucionId:a.institucionId,id:q.docenteId}});
      if(q.designacionId)await tx.designacion.findFirstOrThrow({where:{docente:{institucionId:a.institucionId},id:q.designacionId}});
      if(q.cargoId)await tx.cargo.findFirstOrThrow({where:{institucionId:a.institucionId,id:q.cargoId}});
      const todas=await proyectarObligaciones(tx,a.institucionId,desde,hasta,q,modo==='obligaciones' ? this.agenda : undefined);
      // Filtrar antes de paginar para no ocultar franjas detrás de páginas vacías.
      // El resumen sigue contando la jornada completa, incluidos los conflictos sin horario.
      let filas = todas;
      if (modo === 'conflictos') filas = todas.filter(x => x.conflictos.length);
      if (modo === 'obligaciones' && q.soloConFranjaORegistro === 'true') {
        filas = todas.filter(x => x.horario || x.registro);
      }
      return {pagina,total:filas.length,resumen:totales(todas),filas:modo==='resumen'?[]:filas.slice((pagina-1)*100,pagina*100)};
      // Con muchas lecturas simultáneas, esperar una conexión libre en lugar de responder 500 a los 2 s (P2028).
    },{isolationLevel:'RepeatableRead',timeout:30000,maxWait:10_000});
  }

  async registrar(a:Actor,dto:PlanillaAsistenciaDto){
    await this.escribir(a,dto);
    return this.planilla(a,dto.fecha);
  }
  lote(a:Actor,dto:LoteDto){return this.escribir(a,dto,dto.clave)}
  rectificar(a:Actor,id:string,dto:RectificarDto){
    if(!a.permisos.includes(P.ASISTENCIA_RECTIFICAR))throw new ForbiddenException();
    if(!dto.motivo?.trim()||!dto.version||!dto.obligacionId)throw new BadRequestException('Indique franja, motivo y versión del registro');
    return this.escribir(a,{fecha:dto.fecha,registros:[dto]},undefined,id,dto.motivo);
  }
  historial(a:Actor,id:string){
    return this.prisma.asistencia.findFirstOrThrow({where:{id,institucionId:a.institucionId},select:{
      id:true,historial:{orderBy:{version:'desc'}},incidencias:{select:{id:true,clase:true,estado:true}}
    }});
  }

  // Punto único de verificación de escritura (SPEC-003): calendario y mes abierto. Se llama después de bloquear
  // docentes para respetar el orden docente → institución. La base repite el control en el trigger mes_asistencia.
  private async verificarEscritura(tx:Prisma.TransactionClient,a:Actor,fecha:Date){
    if(fecha>hoy())throw new BadRequestException('No se puede registrar asistencia futura');
    await bloquearCalendario(tx,a.institucionId);
    await exigirMesesAbiertos(tx,a.institucionId,fecha,fecha);
  }

  private async escribir(a:Actor,dto:PlanillaAsistenciaDto,clave?:string,id?:string,motivo?:string){
    const fecha=fechaCivil(dto.fecha), institucionId=a.institucionId;
    const claves=dto.registros.map(r=>r.obligacionId??r.designacionId);
    if(new Set(claves).size!==claves.length)throw new BadRequestException('Franja repetida en el lote');
    if(clave&&dto.registros.some(r=>!r.obligacionId||r.version!==0))throw new BadRequestException('Para altas indique franja y versión cero');
    const ids=[...new Set(dto.registros.map(r=>r.designacionId))];
    const hash=huella(dto);
    return this.prisma.$transaction(async tx=>{
      if(fecha>hoy())throw new BadRequestException('No se puede registrar asistencia futura');
      if(clave){
        const llave={institucionId,actorId:a.usuarioId,clave};
        await tx.$queryRaw`SELECT id FROM usuarios WHERE id=${a.usuarioId} AND institucion_id=${institucionId} FOR UPDATE`;
        const recibo=await tx.reciboAsistencia.findUnique({where:{institucionId_actorId_clave:llave}});
        if(recibo){
          if(hash!==recibo.huella)throw new ConflictException('La clave ya identifica otro lote');
          return recibo.respuesta;
        }
      }
      const grupos=await tx.designacion.findMany({where:{id:{in:ids},docente:{institucionId},periodos:{some:vigenteEn(fecha)}},
        select:{docenteId:true}});
      if(grupos.length!==ids.length)throw new BadRequestException('Designación ajena o fuera de vigencia');
      for(const persona of [...new Set(grupos.map(g=>g.docenteId))].sort())await bloquearDocente(tx,a,persona);
      await this.verificarEscritura(tx,a,fecha);
      const filas=await proyectarObligaciones(tx,institucionId,fecha,fecha,{ids});
      const respuesta=[];
      const usadas=new Set<string>();
      for(const [i,r] of dto.registros.entries()){
        const error=(texto:string)=>new BadRequestException('Fila '+(i+1)+'. '+texto);
        const opciones=filas.filter(x=>x.designacionId===r.designacionId&&x.horario&&(!r.obligacionId||x.obligacionId===r.obligacionId));
        if(opciones.length!==1||!opciones[0].registrable)throw error('Seleccione una única obligación vigente y acreditada');
        const x=opciones[0];
        if(usadas.has(x.obligacionId!))throw error('Obligación repetida');
        usadas.add(x.obligacionId!);
        const previo=id?await tx.asistencia.findFirstOrThrow({where:{id,institucionId,designacionId:r.designacionId,docenteId:x.docente.id,fecha}}):null;
        if((previo&&previo.version!==r.version)|| (x.registro&&x.registro.id!==id))
          throw new ConflictException('La franja cambió o ya fue registrada. Actualice y rectifique con motivo');
        const mover=previo&&previo.horarioId!==x.horario!.id;
        if(mover){
          if(!a.permisos.includes(P.HISTORIA_ACREDITAR))throw new ForbiddenException();
          if(!r.evidencia?.trim()||filas.some(y=>y.horario&&y.registro?.id===id))throw error('Solo puede vincular un registro sin franja vigente y con evidencia');
        }
        if(!id&&filas.some(y=>!y.horario&&y.registro&&y.designacionId===r.designacionId&&y.docente.id===x.docente.id))
          throw new ConflictException('Vincule primero el registro anterior sin franja');
        const tardanza=r.tardanza??0,retiro=r.retiro??0;
        if(['LICENCIA','TARDANZA','RETIRO'].includes(r.estado))throw error('La licencia se deriva de la autorización. Registre tardanza o retiro en minutos sobre presente');
        if(tardanza<0||retiro<0||tardanza+retiro>=x.minutos||(r.estado!=='PRESENTE'&&tardanza+retiro>0))
          throw error('La duración debe quedar dentro de la franja');
        if(r.estado==='NO_APLICA'&&x.aplica)throw error('La obligación está programada');
        if(r.justificada&&(!r.justificacion?.trim()||!(r.estado==='AUSENTE'||tardanza||retiro)))throw error('Indique qué ausencia o novedad se justifica y su causa');
        const datos={estado:r.estado,justificada:r.justificada??false,justificacion:r.justificacion?.trim()||null,
          aviso:r.estado==='AUSENTE'?r.aviso??null:null,avisoEn:r.estado==='AUSENTE'&&r.avisoEn?new Date(r.avisoEn):null,
          motivo,evidencia:r.evidencia?.trim()||null,tardanza,retiro,registradaPorId:a.usuarioId,horarioId:x.horario!.id,
          periodoId:x.periodoId,reemplazoDocenteId:x.reemplazoDocenteId,fuente:json(x.fuente)};
        const hecho=previo?await tx.asistencia.update({where:{id:previo.id,version:previo.version},data:{...datos,version:{increment:1}}})
          :await tx.asistencia.create({data:{...datos,fecha,docenteId:x.docente.id,designacionId:r.designacionId,institucionId}});
        const conflictos:string[]=[];
        clasificar(hecho,!!x.licencia,x.aplica,conflictos);
        if(conflictos.length)await registrarCaso(tx,a,{clase:'ASISTENCIA',fuente:'hecho:'+hecho.id+':'+hecho.version,asistenciaId:hecho.id,solicitudId:x.licencia?.id});
        respuesta.push({id:hecho.id,version:hecho.version,obligacionId:x.obligacionId,conflictos});
      }
      if(clave)await tx.reciboAsistencia.create({data:{institucionId,actorId:a.usuarioId,clave,huella:hash,respuesta:json(respuesta)}});
      await this.auditoria.registrar(a,id?'RECTIFICAR_ASISTENCIA':'REGISTRAR_ASISTENCIA','asistencia',id??null,null,{fecha:dto.fecha,motivo,registros:respuesta},tx);
      return respuesta;
    },{timeout:30000});
  }
  listarNovedades(a: Actor, desde?: string, hasta?: string, docenteId?: string) {
    const d = desde ? parseFecha(desde) : sumarDias(hoy(), -30);
    const h = hasta ? parseFecha(hasta) : hoy();
    return this.prisma.novedad.findMany({
      where: { institucionId: a.institucionId, docenteId, fecha: { gte: d, lte: h } },
      include: { docente: { select: { id: true, apellido: true, nombre: true, legajo: true } } },
      orderBy: { fecha: 'desc' },
    });
  }

  async crearNovedad(a: Actor, dto: NovedadDto) {
    await this.prisma.docente.findFirstOrThrow({ where: { id: dto.docenteId, institucionId: a.institucionId } });
    const n = await this.prisma.novedad.create({
      data: { ...dto, fecha: parseFecha(dto.fecha), institucionId: a.institucionId, registradaPorId: a.usuarioId },
    });
    await this.auditoria.registrar(a, 'CREAR', 'novedad', n.id, null, n);
    return n;
  }
}
