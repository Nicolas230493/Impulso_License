import { createHash } from 'node:crypto';
import { Asistencia, Horario, Prisma } from '@prisma/client';
import { formatoISO, sumarDias } from '../../common/fechas';
import { segmentar, Tramo } from '../cargos/tramos';
import { vigentesEnIntervalo } from '../cargos/vigencia';
import { dia, eventos } from './calendario';
import { duracion, edicion, franjas, minuto } from './horario';

type Tx=Prisma.TransactionClient;
type Persona={id:string;apellido:string;nombre:string;legajo:string};
const persona={select:{id:true,apellido:true,nombre:true,legajo:true}};
export type Filtro={docenteId?:string;sedeId?:string;cargoId?:string;carrera?:string;designacionId?:string;ids?:string[]};
export const huella=(datos:unknown)=>createHash('sha256').update(JSON.stringify(datos)).digest('hex');
export const json=(o:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(o));

export function clasificar(r:Asistencia|null, licencia:boolean, aplica:boolean, conflictos:string[]){
  if(!aplica && r && r.estado!=='NO_APLICA')conflictos.push('Hecho en jornada suspendida');
  if(aplica && r?.estado==='NO_APLICA')conflictos.push('Obligación vigente marcada sin actividad');
  if(licencia && r && ['PRESENTE','PARO'].includes(r.estado))conflictos.push('Hecho incompatible con licencia autorizada');
  if(!aplica)return 'NO_APLICA';
  if(licencia)return 'LICENCIA';
  return r?.estado??'PENDIENTE_DE_REGISTRO';
}

// Se reconstruye una vez por ventana. Una fila anterior sin correspondencia queda fuera del denominador.
export async function proyectarObligaciones(tx:Tx,institucionId:string,desde:Date,hasta:Date,q:Filtro={}) {
  const ventana={gte:desde,lte:hasta};
  const [cal,grupos]=await Promise.all([
    eventos(tx,institucionId,desde,sumarDias(hasta,1)),
    tx.designacion.findMany({where:{docente:{institucionId},sedeId:q.sedeId,cargoId:q.cargoId,
      id:q.ids?{in:q.ids}:q.designacionId,
      OR:[{periodos:{some:vigentesEnIntervalo(desde,hasta)}},{asistencias:{some:{institucionId,fecha:ventana}}}],
      ...(q.docenteId&&{AND:[{OR:[{docenteId:q.docenteId},{reemplazos:{some:{institucionId,suplentes:{some:{suplenteId:q.docenteId}}}}}]}]})},
      include:{docente:persona,sede:{select:{nombre:true,institucionId:true}},periodos:true,ediciones:true,horarios:true,
        asistencias:{where:{institucionId,fecha:ventana,docente:{institucionId}},include:{docente:persona}},
        reemplazos:{where:{institucionId,estado:{in:['ACTIVO','FINALIZADO']},fechaDesde:{lte:hasta},fechaHasta:{gte:desde}},
          include:{suplentes:{where:{suplente:{institucionId}},include:{suplente:persona,coberturas:true}}}},
        solicitudes:{where:{solicitud:{institucionId,estado:{in:['AUTORIZADA','FINALIZADA','INTERRUMPIDA','CANCELADA_CESE']},
          fechaDesde:{lte:sumarDias(hasta,1)},fechaHasta:{gte:desde}}},select:{solicitud:{select:{
          id:true,numero:true,docenteId:true,fechaDesde:true,fechaHasta:true,estado:true,diasComputados:true,
          reincorporacion:{select:{fechaEfectiva:true}},coberturaAprobada:{select:{datos:true}}
        }}}}},orderBy:[{docente:{apellido:'asc'}},{id:'asc'}]})
  ]);
  function fila(g:typeof grupos[number],fecha:Date,t:Tramo,docente:Persona,h:Horario|null,r:Asistencia|null,
    suplencia:string|null,observacion?:string){
    const civil=formatoISO(fecha);
    const conflictos:string[]=[];
    const e=edicion(g,fecha);
    const info=dia(cal,fecha,g.sedeId);
    const titular=docente.id===g.docenteId;
    const licenciasEn=(f:Date)=>g.solicitudes.map(x=>x.solicitud).filter(s=>titular&&s.docenteId===docente.id&&
      s.fechaDesde<=f && s.fechaHasta>=f && (!s.reincorporacion||s.reincorporacion.fechaEfectiva>f) &&
      (s.estado!=='CANCELADA_CESE'||s.diasComputados>0));
    const licencias=licenciasEn(fecha);
    const lic=licencias[0];
    if(observacion)conflictos.push(observacion);
    if(t.pendiente)conflictos.push(t.pendiente);
    if(!e)conflictos.push('Horario sin acreditar');
    if(info.conflicto)conflictos.push('Calendario contradictorio');
    if(licencias.length>1)conflictos.push('Licencias superpuestas');
    if(lic){
      const cobertura=lic.coberturaAprobada?.datos as {designacionId:string;tramos:Tramo[]}[]|undefined;
      const tramo=cobertura?.find(x=>x.designacionId===g.id)?.tramos.find(x=>x.desde<=civil&&x.hasta>=civil);
      if(!tramo||tramo.periodoId!==t.periodoId||tramo.revision!==t.revision)conflictos.push('Revisar cobertura aprobada');
    }
    const aplica=!!h && (h.actividad==='LECTIVA'?info.lectivo:info.administrativo);
    const cruza=!!h && h.horaHasta<h.horaDesde && h.horaHasta!=='00:00';
    let parcial=false;
    if(cruza){
      const manana=sumarDias(fecha,1);
      const sig=dia(cal,manana,g.sedeId);
      const otro=segmentar(manana,manana,g.periodos)[0];
      parcial=otro.periodoId!==t.periodoId||!!otro.pendiente||sig.conflicto||
        (h.actividad==='LECTIVA'?sig.lectivo:sig.administrativo)!==aplica || licenciasEn(manana)[0]?.id!==lic?.id;
      if(parcial)conflictos.push('Turno nocturno con cambio de cobertura');
    }
    const fuente={periodoId:t.periodoId,revision:t.revision,edicionId:e?.id,horarioId:h?.id,desde:h?.horaDesde,hasta:h?.horaHasta,
      calendario:info.fuentes,licenciaId:lic?.id??null,cargo:t.cargo,sedeId:g.sedeId,fecha:civil};
    const anterior=r?.fuente as typeof fuente|null;
    if(h&&anterior){
      if(anterior.revision!==t.revision||anterior.periodoId!==t.periodoId)conflictos.push('Vigencia modificada');
      if(JSON.stringify(anterior.calendario)!==JSON.stringify(info.fuentes))conflictos.push('Calendario modificado');
    }
    const clasificacion=h?clasificar(r,!!lic,aplica,conflictos):r?'POR_CONCILIAR':!e?'SIN_ACREDITAR':e.excepcion?'CANCELADA':'NO_PROGRAMADA';
    return {fecha:civil,designacionId:g.id,docente,sedeId:g.sedeId,sede:g.sede?.institucionId===institucionId?g.sede.nombre:null,
      cargo:t.cargo,materia:t.materia,carrera:t.carrera,instrumento:t.instrumento,periodoId:t.periodoId,
      horario:h,edicion:e?.revision,versionHorario:g.ediciones.length,fuente,calendario:info.tipos,
      obligacionId:h?huella([institucionId,h.id,civil,docente.id,suplencia,t.periodoId,t.revision]):null,
      reemplazoDocenteId:suplencia,minutos:h?duracion(h):0,aplica,clasificacion,conflictos,
      registrable:!!h&&!t.pendiente&&!info.conflicto&&!parcial,registro:r,licencia:lic?{id:lic.id,numero:lic.numero}:null};
  }
  const filas:ReturnType<typeof fila>[]=[];
  for(const g of grupos){
    const tramos=segmentar(desde,hasta,g.periodos);
    const registros=new Map(g.asistencias.map(r=>[[+r.fecha,r.horarioId,r.docenteId].join('/'),r]));
    for(let f=desde;f<=hasta;f=sumarDias(f,1)){
      const civil=formatoISO(f);
      const t=tramos.find(x=>x.desde<=civil&&x.hasta>=civil)!;
      if(!t.periodoId)continue;
      const hs=franjas(g,f);
      if(!hs.length)filas.push(fila(g,f,t,g.docente,null,null,null));
      for(const h of hs){
        const suplentes=g.reemplazos.filter(x=>x.titularId===g.docenteId&&x.fechaDesde<=f&&x.fechaHasta>=f)
          .flatMap(x=>x.suplentes).filter(x=>x.fechaDesde<=f&&x.fechaHasta>=f&&(!x.coberturas.length||x.coberturas.some(c=>c.horarioId===h.id)));
        const personas=[{docente:g.docente,id:null},...suplentes.map(s=>({docente:s.suplente,id:s.id}))];
        for(const {docente,id} of personas){
          const clave=[+f,h.id,docente.id].join('/');
          const r=registros.get(clave);
          registros.delete(clave);
          const x=fila(g,f,t,docente,h,r??null,id);
          if(suplentes.length>1|| (r && r.reemplazoDocenteId!==id)){
            x.conflictos.push('Coberturas incompatibles');x.registrable=false;
          }
          if(!id&&suplentes.length&&r?.estado==='PRESENTE')x.conflictos.push('Presencia del titular con suplente');
          filas.push(x);
        }
      }
    }
    for(const r of registros.values()){
      const fecha=formatoISO(r.fecha);
      const t=tramos.find(x=>x.desde<=fecha&&x.hasta>=fecha)!;
      filas.push(fila(g,r.fecha,t,r.docente,null,r,r.reemplazoDocenteId,r.horarioId?'Franja anterior':'Registro diario sin franja'));
    }
  }
  const porAgente=new Map<string,{inicio:number;fin:number;x:typeof filas[number]}[]>();
  for(const x of filas){
    if(!x.horario||!x.aplica)continue;
    const inicio=Date.parse(x.fecha)/60000+minuto(x.horario.horaDesde);
    const lista=porAgente.get(x.docente.id)??[];
    lista.push({inicio,fin:inicio+x.minutos,x});porAgente.set(x.docente.id,lista);
  }
  for(const lista of porAgente.values()){
    lista.sort((a,b)=>a.inicio-b.inicio);
    for(let i=0;i<lista.length;i++)for(let j=i+1;j<lista.length&&lista[j].inicio<lista[i].fin;j++){
      for(const {x} of [lista[i],lista[j]])if(!x.conflictos.includes('Franjas simultáneas'))x.conflictos.push('Franjas simultáneas');
    }
  }
  return filas.filter(x=>(!q.docenteId||x.docente.id===q.docenteId)&&(!q.carrera||x.carrera===q.carrera))
    .sort((a,b)=>a.fecha.localeCompare(b.fecha));
}
export type Fila=Awaited<ReturnType<typeof proyectarObligaciones>>[number];

export function totales(filas:Fila[]){
  const efectivas=filas.filter(x=>x.aplica);
  const contar=(estado:string)=>efectivas.filter(x=>x.clasificacion===estado).length;
  const suma=(fn:(x:Fila)=>number)=>efectivas.reduce((n,x)=>n+fn(x),0);
  const registradas=efectivas.filter(x=>x.registro).length;
  const pendientes=contar('PENDIENTE_DE_REGISTRO');
  const conflictos=filas.filter(x=>x.conflictos.length).length;
  const denominador=efectivas.length;
  const ausentes=contar('AUSENTE');
  return {programadas:denominador,registradas,pendientes,presentes:contar('PRESENTE'),ausentes,licencias:contar('LICENCIA'),
    paros:contar('PARO'),justificadas:efectivas.filter(x=>x.clasificacion==='AUSENTE'&&x.registro?.justificada).length,
    tardanzaMin:suma(x=>x.registro?.tardanza??0),retiroMin:suma(x=>x.registro?.retiro??0),
    minutosReloj:suma(x=>x.minutos),horasCatedra:suma(x=>x.horario?.unidad==='CATEDRA'?x.horario.cantidad??0:0),
    dias:new Set(efectivas.map(x=>x.fecha)).size,conflictos,denominador,
    cobertura:denominador?registradas/denominador:null,ausentismo:denominador&&!conflictos&&!pendientes?ausentes/denominador:null,
    sinFranja:filas.filter(x=>!x.horario&&x.registro).length,oficial:false};
}
