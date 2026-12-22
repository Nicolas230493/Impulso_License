import { BadRequestException, ConflictException } from '@nestjs/common';
import { EdicionHorario, Horario, Prisma } from '@prisma/client';
import { Actor } from '../../common/actor';
import { sumarDias } from '../../common/fechas';
import { registrarCaso } from '../cargos/incidencias';
import { HorarioDto } from '../cargos/cargos.dto';

export type Agenda = { horarios: Horario[]; ediciones: Pick<EdicionHorario, 'id' | 'revision' | 'desde' | 'excepcion'>[] };
export const semana = (f:Date) => f.getUTCDay() || 7;
export const minuto = (hora:string) => Number(hora.slice(0,2))*60 + Number(hora.slice(3));
export const duracion = (h:Pick<HorarioDto,'horaDesde'|'horaHasta'>) => (1440 + minuto(h.horaHasta)-minuto(h.horaDesde)) % 1440;

export function edicion(g:Agenda, f:Date, semanal=false) {
  return g.ediciones.filter(e=>e.excepcion ? !semanal && +e.desde===+f : e.desde<=f)
    .sort((a,b)=>Number(b.excepcion)-Number(a.excepcion) || +b.desde- +a.desde || b.revision-a.revision)[0];
}

export function semanal<T extends Agenda>(g:T, fecha:Date):T {
  const e = edicion(g, fecha, true);
  return {...g, horarios:g.horarios.filter(h=>e ? h.edicionId===e.id : !h.edicionId)};
}

export function franjas(g:Agenda,f:Date){
  const e=edicion(g,f);
  return e ? g.horarios.filter(h=>h.edicionId===e.id && h.diaSemana===semana(f))
    .sort((a,b)=>a.horaDesde.localeCompare(b.horaDesde)) : [];
}

export function validarFranjas(horas:HorarioDto[], excepcion?:Date){
  const intervalos:{inicio:number;fin:number}[]=[];
  for(const h of horas){
    const minutos=duracion(h);
    if(!minutos || (excepcion && semana(excepcion)!==h.diaSemana))
      throw new BadRequestException('Revise el día y la duración de cada franja');
    if((h.unidad??'MINUTOS')==='MINUTOS' ? h.cantidad!=null : !h.cantidad || (h.unidad!=='CATEDRA' && h.cantidad!==1))
      throw new BadRequestException('Indique la carga de la unidad elegida. Los minutos salen de la franja');
    const inicio=(h.diaSemana-1)*1440+minuto(h.horaDesde);
    for(const t of [inicio-10080,inicio,inicio+10080]){
      if(intervalos.some(i=>t<i.fin && i.inicio<t+minutos)) throw new BadRequestException('Hay franjas horarias superpuestas');
    }
    intervalos.push({inicio,fin:inicio+minutos});
  }
}

export async function publicarHorario(tx:Prisma.TransactionClient,a:Actor,designacionId:string,desde:Date,
  horarios:HorarioDto[],motivo:string,version:number,excepcion=false) {
  validarFranjas(horarios,excepcion?desde:undefined);
  if(!motivo?.trim())throw new BadRequestException('Indique la fuente o motivo del horario');
  const g=await tx.designacion.findFirstOrThrow({where:{id:designacionId,docente:{institucionId:a.institucionId}},include:{
    cargo:true,ediciones:true,horarios:true,periodos:true
  }});
  if(g.ediciones.length!==version) throw new ConflictException('El horario cambió. Actualice la vista');
  if(!g.periodos.some(p=>p.alta<=desde&&(!p.baja||p.baja>=desde)))throw new BadRequestException('Inicio fuera de la vigencia');
  const ed=await tx.edicionHorario.create({data:{designacionId,desde,revision:version+1,excepcion,actorId:a.usuarioId,motivo,
    horarios:{create:horarios.map(h=>({...h,designacionId,turno:h.turno??g.turno,actividad:h.actividad??(g.cargo.tipo==='CARGO'?'CARGO':'LECTIVA')}))}},
    include:{horarios:true}});
  const nueva={ediciones:[ed,...g.ediciones],horarios:[...ed.horarios,...g.horarios]};
  for(const cambio of nueva.ediciones){
    for(const fecha of [cambio.desde,sumarDias(cambio.desde,1)]){
      const previa=franjas(nueva,sumarDias(fecha,-1)).at(-1), primera=franjas(nueva,fecha)[0];
      if(previa && primera && previa.horaHasta<previa.horaDesde && previa.horaHasta>primera.horaDesde)
        throw new BadRequestException('Solapamiento con el turno de la noche anterior');
    }
  }
  const fin=excepcion?desde:g.ediciones.filter(e=>!e.excepcion && e.desde>desde).sort((a,b)=>+a.desde- +b.desde)[0]?.desde;
  const hasta=fin&&!excepcion?sumarDias(fin,-1):fin;
  const registros=await tx.asistencia.findMany({where:{institucionId:a.institucionId,designacionId,fecha:{gte:desde,lte:hasta}}});
  for(const r of registros) if(edicion(nueva,r.fecha)?.id===ed.id)
    await registrarCaso(tx,a,{clase:'CAMBIO_HORARIO',asistenciaId:r.id,fuente:'horario:'+ed.id+':'+r.id});
  const solicitudes=await tx.solicitudDesignacion.findMany({where:{designacionId,solicitud:{
    institucionId:a.institucionId,fechaDesde:{lte:hasta},fechaHasta:{gte:desde},estado:{in:['AUTORIZADA','FINALIZADA','INTERRUMPIDA','CANCELADA_CESE']}}}});
  for(const s of solicitudes) await registrarCaso(tx,a,{clase:'CAMBIO_HORARIO',solicitudId:s.solicitudId,fuente:'horario:'+ed.id+':'+s.solicitudId});
  if(await tx.reemplazo.count({where:{designacionId,estado:{in:['ACTIVO','PROPUESTO']},fechaDesde:{lte:hasta},fechaHasta:{gte:desde},
    suplentes:{some:{coberturas:{some:{}}}}}}))
    throw new ConflictException('Revise primero los reemplazos con franjas asignadas');
  return ed;
}
