import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { Actor, tienePermiso } from '../../common/actor';
import { P } from '../../common/permisos';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PeriodoDesignacionDto } from './cargos.dto';
import { bloquearDocente, fechaCivil, guardarPeriodo } from './vigencia';
import { proyectar } from './tramos';
import { Hallazgo, registrarCaso } from './incidencias';

class PropuestaHistoria extends PeriodoDesignacionDto {
  @IsOptional() @IsString() @MaxLength(150) cargoAcreditado?:string;
  @IsOptional() @IsString() @MaxLength(150) materiaAcreditada?:string;
  @IsOptional() @IsString() @MaxLength(150) carreraAcreditada?:string;
}

export class DecisionHistoria {
  @IsInt() @Min(1) version:number;
  @IsIn(['REVISAR','RESOLVER','DESCARTAR','REABRIR']) accion:string;
  @IsString() @MaxLength(300) motivo:string;
  @IsOptional() @IsString() @MaxLength(160) evidencia?:string;
  @IsOptional() @ValidateNested() @Type(()=>PropuestaHistoria) propuesta?:PropuestaHistoria;
}

@Injectable()
export class ConciliacionService {
  constructor(private db:PrismaService, private auditoria:AuditoriaService){}
  private autorizado(a:Actor) {
    if(!tienePermiso(a,P.DOCENTES_GESTIONAR))throw new ForbiddenException();
  }
  listar(a:Actor,estado?:string,clase?:string,pagina=1){
    this.autorizado(a);
    if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Página inválida');
    return this.db.incidencia.findMany({where:{institucionId:a.institucionId,estado,clase},
      orderBy:[{creada:'desc'},{id:'asc'}],take:50,skip:(pagina-1)*50,
      include:{periodo:{select:{alta:true,baja:true,revista:true,horas:true,dispAlta:true,ofertaId:true,revision:true,
        designacion:{select:{docenteId:true,cargo:{select:{nombre:true}}}}}},item:{select:{loteId:true,fila:true,estado:true}},historial:{orderBy:{version:'desc'},take:10}}});
  }

  async diagnostico(a:Actor,registrar=false,cursor?:string){
    this.autorizado(a);
    const pendientes:Hallazgo[]=[];
    const periodos=await this.db.periodoDesignacion.findMany({where:{designacion:{docente:{institucionId:a.institucionId}},
      id:cursor?{gt:cursor}:undefined},orderBy:{id:'asc'},take:100,include:{designacion:{include:{cargo:true}}}});
    for(const p of periodos){
      const clases:string[]=[];
      if((p.contexto as {fuente?:string}|null)?.fuente==='legacy'||!p.contexto) clases.push('LEGADO');
      if(!p.revista)clases.push('REVISTA');
      if(!p.dispAlta)clases.push('INSTRUMENTO');
      if(p.designacion.cargo.tipo==='HORAS_CATEDRA'&&!p.horas)clases.push('HORAS');
      if(p.designacion.espacioCurricularId&&!p.ofertaId)clases.push('OFERTA');
      if(p.designacion.cargo.institucionId!==a.institucionId)clases.push('INSTITUCION');
      for(const clase of clases)pendientes.push({periodoId:p.id,revisionFuente:p.revision,clase,fuente:'periodo:'+p.id+':'+p.revision});
    }
    if(registrar) await this.db.$transaction(async tx=>{
      for(const h of pendientes) await registrarCaso(tx,a,h);
    },{timeout:30000});
    return {pendientes,siguiente:periodos.length===100?periodos.at(-1)?.id:null};
  }

  async decidir(a:Actor,id:string,dto:DecisionHistoria){
    this.autorizado(a);
    if(!dto.motivo.trim())throw new BadRequestException('Indique motivo');
    return this.db.$transaction(async tx=>{
      const caso=await tx.incidencia.findFirst({where:{id,institucionId:a.institucionId},
        include:{institucion:{select:{dobleRevision:true}},periodo:{include:{designacion:{include:{cargo:true}}}},item:{select:{estado:true}}}});
      if(!caso)throw new NotFoundException();
      if(caso.version!==dto.version)throw new ConflictException('La revisión cambió. Actualice la bandeja');
      const revisar=dto.accion==='REVISAR',reabrir=dto.accion==='REABRIR',resolver=dto.accion==='RESOLVER';
      const cerrado=['RESUELTA','DESCARTADA_JUSTIFICADA'].includes(caso.estado);
      if(cerrado!==reabrir || (!revisar&&!reabrir&&caso.estado!=='EN_REVISION'))
        throw new ConflictException('Transición de revisión inválida');
      if(!revisar && !tienePermiso(a,P.HISTORIA_ACREDITAR))throw new ForbiddenException();
      if(dto.propuesta && (!revisar || !caso.periodo || caso.clase==='DEPENDENCIAS' || caso.solicitudId || Array.isArray(dto.propuesta)))
        throw new BadRequestException('Proponga cambios solo al revisar un período');
      const cierre=!revisar&&!reabrir;
      if(cierre&&caso.institucion.dobleRevision&&caso.responsable===a.usuarioId)throw new ForbiddenException('Se requiere otro autorizante');
      const evidencia=dto.evidencia?.trim()||(!reabrir?caso.evidencia:null);
      if(cierre&&!evidencia)throw new BadRequestException('Falta instrumento o referencia de evidencia');
      const estado=reabrir?'PENDIENTE':revisar?'EN_REVISION':resolver?'RESUELTA':'DESCARTADA_JUSTIFICADA';
      const p=caso.periodo;
      if(p){
        await bloquearDocente(tx,a,p.designacion.docenteId);
        const vigente=await tx.periodoDesignacion.findUniqueOrThrow({where:{id:p.id}});
        if(resolver && vigente.revision!==p.revision) throw new ConflictException('La vigencia cambió durante la revisión');
      }
      const cambio=await tx.incidencia.updateMany({where:{id,version:dto.version,institucionId:a.institucionId},
        data:{estado,version:{increment:1},motivo:dto.motivo,evidencia,
          responsable:revisar?a.usuarioId:reabrir?null:caso.responsable,autorizante:cierre?a.usuarioId:null,
          propuesta:revisar?(dto.propuesta?JSON.parse(JSON.stringify(dto.propuesta)):Prisma.DbNull):reabrir?Prisma.DbNull:undefined}});
      if(cambio.count!==1)throw new ConflictException('La revisión ya fue aplicada');
      if(resolver && caso.clase==='ASISTENCIA_DIARIA' && caso.asistenciaId &&
        !await tx.asistencia.count({where:{id:caso.asistenciaId,horarioId:{not:null},institucionId:a.institucionId}}))
        throw new ConflictException('Primero vincule el registro diario con evidencia en Asistencia');
      if(resolver && caso.item && caso.item.estado!=='APLICADO')
        throw new ConflictException('Primero confirme la evidencia en la fila y aplique el lote');
      if(resolver&&caso.solicitudId){
        const s=await tx.solicitudLicencia.findFirstOrThrow({where:{id:caso.solicitudId,institucionId:a.institucionId}});
        const tramos=await proyectar(tx,s);
        if(!tramos.length||tramos.some(x=>x.requiereRevision))throw new ConflictException('Persiste la ambigüedad de cobertura');
      }else if(resolver && p && caso.clase!=='DEPENDENCIAS'){
        if(!tienePermiso(a,P.CARGOS_GESTIONAR))throw new ForbiddenException();
        if(caso.revisionFuente!==p.revision)throw new ConflictException('Nueva revisión laboral. Repita el diagnóstico');
        const propuesta=caso.propuesta as unknown as PropuestaHistoria|null;
        if(!propuesta || caso.clase==='INSTITUCION')
          throw new ConflictException('Se requiere una propuesta acreditada y un contexto histórico verificable');
        if((caso.clase==='OFERTA'&&!propuesta.ofertaId)||(caso.clase==='INSTRUMENTO'&&!propuesta.dispAlta?.trim()))
          throw new BadRequestException('La propuesta no resuelve el dato requerido');
        let contexto:Prisma.InputJsonObject|undefined;
        if(caso.clase==='LEGADO'){
          const g=p.designacion;
          if(!propuesta.cargoAcreditado?.trim() || !propuesta.dispAlta?.trim() ||
             (g.espacioCurricularId && !propuesta.materiaAcreditada?.trim()))
            throw new BadRequestException('Acredite cargo, disposición y materia cuando corresponda');
          contexto={fuente:'acreditacion',incidenciaId:caso.id,cargoId:g.cargoId,tipo:g.cargo.tipo,
            sedeId:g.sedeId,cursoId:g.cursoId,espacioId:g.espacioCurricularId,
            cargo:propuesta.cargoAcreditado.trim(),materia:propuesta.materiaAcreditada?.trim()||null,
            carrera:propuesta.carreraAcreditada?.trim()||null};
        }
        await guardarPeriodo(tx,this.auditoria,a,p.designacion,{
          contexto,
          alta:fechaCivil(propuesta.alta),baja:propuesta.baja?fechaCivil(propuesta.baja):null,
          revista:propuesta.revista,horas:propuesta.horas??null,ofertaId:propuesta.ofertaId,
          hastaPrimeraObligacion:propuesta.hastaPrimeraObligacion,dispAlta:propuesta.dispAlta,dispBaja:propuesta.dispBaja,motivoBaja:propuesta.motivoBaja,
        },p,dto.motivo);
      }
      const actual=await tx.incidencia.findUniqueOrThrow({where:{id}});
      await tx.cambioIncidencia.create({data:{incidenciaId:id,actorId:a.usuarioId,version:actual.version,
        datos:JSON.parse(JSON.stringify(actual))}});
      await this.auditoria.registrar(a,dto.accion,'incidencia',id,{estado:caso.estado},{estado,version:actual.version},tx);
      return actual;
    });
  }
}

