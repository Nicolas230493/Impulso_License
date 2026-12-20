import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Feriado, Prisma, TipoDiaNoLaborable } from '@prisma/client';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Actor } from '../../common/actor';
import { diasCorridos, formatoISO, sumarDias } from '../../common/fechas';
import { PrismaService } from '../../prisma/prisma.service';
import { fechaCivil } from '../cargos/vigencia';
import { registrarCaso } from '../cargos/incidencias';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Agenda, edicion, franjas } from './horario';

type Tx=Prisma.TransactionClient;
export class EventoDto {
  @IsDateString() fecha:string;
  @IsOptional() @IsDateString() fechaHasta?:string;
  @IsString() @MaxLength(200) descripcion:string;
  @IsOptional() @IsEnum(TipoDiaNoLaborable) tipo?:TipoDiaNoLaborable;
  @IsOptional() @IsUUID() sedeId?:string;
  @IsOptional() @IsInt() @Min(0) @Max(100) prioridad?:number;
  @IsOptional() @IsBoolean() administrativo?:boolean;
  @IsOptional() @IsBoolean() lectivo?:boolean;
  @IsOptional() @IsBoolean() activo?:boolean;
  @IsOptional() @IsString() @MaxLength(300) motivo?:string;
  @IsOptional() @IsInt() @Min(1) version?:number;
}

export function ventana(desde:string,hasta:string,max=366) {
  const d=fechaCivil(desde),h=fechaCivil(hasta);
  if(h<d || diasCorridos(d,h)>max)throw new BadRequestException('Intervalo inválido. Máximo '+max+' días');
  return {desde:d,hasta:h};
}

export function eventos(db:Tx,institucionId:string,desde:Date,hasta:Date) {
  return db.feriado.findMany({where:{institucionId,activo:true,fecha:{lte:hasta},
    OR:[{fecha:{gte:desde}},{fechaHasta:{gte:desde}}]},orderBy:[{fecha:'asc'},{id:'asc'}]});
}

export function dia(filas:Feriado[],fecha:Date,sedeId?:string|null){
  const aplican=filas.filter(x=>x.activo && (!x.sedeId||x.sedeId===sedeId) && x.fecha<=fecha && (x.fechaHasta??x.fecha)>=fecha);
  const prioridad=Math.max(-1,...aplican.map(x=>x.prioridad));
  const principales=aplican.filter(x=>x.prioridad===prioridad);
  const conflicto=new Set(principales.map(x=>[x.administrativo,x.lectivo].join('/'))).size>1;
  return {
    administrativo:!conflicto && (principales[0]?.administrativo??true),
    lectivo:!conflicto && (principales[0]?.lectivo??true), conflicto,
    tipos:[...new Set(aplican.map(x=>x.tipo))],
    fuentes:aplican.map(x=>x.id+'@'+x.version)
  };
}

export function excluidos(filas:Feriado[],desde:Date,hasta:Date,sedeId?:string|null){
  const fechas=new Set<string>();
  if(diasCorridos(desde,hasta)>36600)throw new BadRequestException('Intervalo demasiado largo');
  for(let d=desde;d<=hasta;d=sumarDias(d,1)){
    const r=dia(filas,d,sedeId);
    if(r.conflicto)throw new ConflictException('Calendario contradictorio el '+formatoISO(d));
    if(!r.administrativo)fechas.add(formatoISO(d));
  }
  return fechas;
}

export function paraLicencia(filas:Feriado[],desde:Date,hasta:Date,gs:(Agenda & {sedeId:string|null})[],unidad:string){
  const noLaborables=new Set<string>(), programados=new Set<string>();
  if(['CORRIDOS','SIN_TOPE'].includes(unidad))return {noLaborables,programados};
  if(diasCorridos(desde,hasta)>36600)throw new BadRequestException('Intervalo demasiado largo');
  for(let f=desde;f<=hasta;f=sumarDias(f,1)){
    const dias=gs.map(g=>dia(filas,f,g.sedeId));
    if(dias.some(x=>x.conflicto)||new Set(dias.map(x=>x.administrativo)).size>1)
      throw new ConflictException('Revise el calendario de las sedes el '+formatoISO(f));
    if(unidad==='HABILES'){
      if(!dias[0]?.administrativo)noLaborables.add(formatoISO(f));
    }else{
      const abren=gs.map((g,i)=>{
        if(!edicion(g,f))throw new ConflictException('Falta acreditar el horario del '+formatoISO(f));
        return franjas(g,f).some(h=>h.actividad==='LECTIVA'?dias[i].lectivo:dias[i].administrativo);
      });
      if(new Set(abren).size>1)throw new ConflictException('Los horarios requieren particiones distintas');
      if(abren[0])programados.add(formatoISO(f));
      else noLaborables.add(formatoISO(f));
    }
  }
  return {noLaborables,programados};
}

export async function calendario(db:Tx,a:Actor,d:string,h:string,sedeId?:string){
  const {desde,hasta}=ventana(d,h);
  if(sedeId)await db.sede.findFirstOrThrow({where:{id:sedeId,institucionId:a.institucionId}});
  const filas=await eventos(db,a.institucionId,desde,hasta);
  const dias=[];
  for(let f=desde;f<=hasta;f=sumarDias(f,1)){
    const info=dia(filas,f,sedeId);
    dias.push({fecha:formatoISO(f),...info,habil:info.administrativo&&f.getUTCDay()!==0&&f.getUTCDay()!==6});
  }
  return {dias,eventos:filas.filter(x=>!sedeId||!x.sedeId||x.sedeId===sedeId)};
}

// El calendario toma bloqueo exclusivo. Los escritores dependientes comparten el mismo ámbito.
export async function bloquearCalendario(tx:Tx,id:string,escritura=false){
  if(escritura)await tx.$queryRaw`SELECT id FROM instituciones WHERE id=${id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM instituciones WHERE id=${id} FOR SHARE`;
}

export async function guardarEvento(db:PrismaService,auditoria:AuditoriaService,a:Actor,dto:EventoDto,id?:string,previa=false) {
  const {desde:fecha,hasta}=ventana(dto.fecha,dto.fechaHasta??dto.fecha,3660);
  const tipo=dto.tipo??'FERIADO';
  if(!dto.descripcion.trim() || (id && (!dto.motivo?.trim()||!dto.version)))throw new BadRequestException('Complete descripción, versión y motivo de la edición');
  if(['PARO','JORNADA','EXCEPCION'].includes(tipo)&&(dto.lectivo==null||dto.administrativo==null))
    throw new BadRequestException('Defina por separado la actividad lectiva y administrativa');
  return db.$transaction(async tx=>{
    const institucionId=a.institucionId;
    await bloquearCalendario(tx,institucionId,!previa);
    const anterior=id?await tx.feriado.findFirst({where:{institucionId,id}}):null;
    if(id&&!anterior)throw new NotFoundException();
    if(anterior && dto.version!==anterior.version)throw new ConflictException('El evento cambió');
    if(dto.sedeId)await tx.sede.findFirstOrThrow({where:{institucionId,id:dto.sedeId}});
    const datos={institucionId,fecha,fechaHasta:dto.fechaHasta?hasta:null,tipo,descripcion:dto.descripcion,actorId:a.usuarioId,
      sedeId:dto.sedeId??null,prioridad:dto.prioridad??0,lectivo:dto.lectivo??false,administrativo:dto.administrativo??false,
      motivo:dto.motivo,activo:dto.activo??true};
    const rangos=anterior?[anterior,datos]:[datos];
    const asistencias=await tx.asistencia.findMany({where:{institucionId,OR:rangos.map(r=>({fecha:{gte:r.fecha,lte:r.fechaHasta??r.fecha},
      designacion:{sedeId:r.sedeId??undefined}}))},select:{id:true}});
    const solicitudes=await tx.solicitudLicencia.findMany({where:{institucionId,estado:{in:['AUTORIZADA','FINALIZADA','INTERRUMPIDA','CANCELADA_CESE']},
      OR:rangos.map(r=>({fechaDesde:{lte:r.fechaHasta??r.fecha},fechaHasta:{gte:r.fecha},
        ...(r.sedeId&&{designaciones:{some:{designacion:{sedeId:r.sedeId}}}})}))},select:{id:true}});
    if(previa){
      const otros=(await eventos(tx,institucionId,fecha,hasta)).filter(x=>x.id!==id);
      const propuesto={...datos,id:id??'nuevo',alcance:'INSTITUCION' as const,motivo:dto.motivo??null,version:1};
      const conflictos=[];
      const sedes=datos.sedeId?[datos.sedeId]:[...new Set([null,...otros.map(x=>x.sedeId)])];
      for(let d=fecha;d<=hasta;d=sumarDias(d,1))
        if(sedes.some(s=>dia([...otros,propuesto],d,s).conflicto))conflictos.push(formatoISO(d));
      return {asistencias:asistencias.length,solicitudes:solicitudes.length,conflictos};
    }
    const nuevo=id?await tx.feriado.update({where:{id},data:{...datos,version:{increment:1}}}):await tx.feriado.create({data:datos});
    const fuente='calendario:'+nuevo.id+':'+nuevo.version+':';
    for(const r of asistencias)await registrarCaso(tx,a,{clase:'CALENDARIO',fuente:fuente+r.id,asistenciaId:r.id});
    for(const r of solicitudes)await registrarCaso(tx,a,{clase:'CALENDARIO',fuente:fuente+r.id,solicitudId:r.id});
    await auditoria.registrar(a,id?'RECTIFICAR':'CREAR','feriado',nuevo.id,anterior,nuevo,tx);
    return nuevo;
  },{timeout:30000});
}
