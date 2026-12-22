import { bloquearCalendario } from '../asistencias/calendario';
import { registrarCaso } from './incidencias';
import { ConflictException } from '@nestjs/common';
import { PeriodoDesignacion, Prisma, SolicitudLicencia } from '@prisma/client';
import { DIA_MS, diasCorridos, formatoISO, sumarDias } from '../../common/fechas';
import { Actor } from '../../common/actor';
import { bloquearDocente, vigentesEnIntervalo } from './vigencia';

type Contexto = { cargo?: string; materia?: string; carrera?: string; tipo?: string; fuente?: string; sedeId?: string; cursoId?: string };
export type Fuente = Pick<PeriodoDesignacion,'id'|'alta'|'baja'|'revista'|'horas'|'contexto'|'ofertaId'|'revision'> & {dispAlta?:string|null};
export type Tramo = {
  desde: string; hasta: string; dias: number; pendiente: string | null;
  periodoId: string | null; revision: number | null; revista: string | null; horas: number | null;
  tipo?: string; cargo?: string; materia?: string; carrera?: string; instrumento?: string|null; ofertaId?: string|null; sedeId?: string; cursoId?: string;
};

function describirTramo(activos: Set<Fuente>, desde: string, hasta: string, dias: number): Tramo {
  const p:Fuente|undefined=activos.size===1?activos.values().next().value:undefined;
  const c=(p?.contexto??{}) as Contexto;
  const pendiente=!p?(activos.size?'SOLAPAMIENTO':'SIN_COBERTURA'):
    c.fuente==='legacy'||!c.cargo||!p.revista||!c.tipo|| (c.tipo==='HORAS_CATEDRA'&&!p.horas)?'SIN_ACREDITAR':null;
  return {desde,hasta,dias,pendiente,
    periodoId:p?.id??null,revision:p?.revision??null,
    revista:pendiente?null:p!.revista,horas:pendiente?null:p!.horas,
    ...(!pendiente && {tipo:c.tipo,cargo:c.cargo,instrumento:p!.dispAlta,materia:c.materia,carrera:c.carrera,sedeId:c.sedeId,cursoId:c.cursoId,ofertaId:p!.ofertaId})};
}

// Para una única fecha civil no hay fronteras intermedias que ordenar.
export function tramoDelDia(fecha: Date, fuentes: Fuente[]): Tramo {
  const activos = new Set<Fuente>();
  for (const p of fuentes) {
    if (p.baja && p.baja < p.alta) throw new ConflictException('Período contradictorio');
    if (p.alta <= fecha && (!p.baja || p.baja >= fecha)) activos.add(p);
  }
  const civil = formatoISO(fecha);
  return describirTramo(activos, civil, civil, 1);
}

// Barrido de fronteras. El fin exclusivo solo existe durante el cálculo.
export function segmentar(desde: Date, hasta: Date, fuentes: Fuente[]): Tramo[] {
  const inicio=+desde, fin=+hasta+DIA_MS;
  if (!Number.isFinite(inicio+fin) || fin<=inicio || fin-inicio>36600*DIA_MS)
    throw new ConflictException('Intervalo civil inválido o mayor a 100 años');
  const puntos=new Map<number,{altas:Fuente[];bajas:Fuente[]}>();
  function punto(t:number) {
    if (!puntos.has(t)) puntos.set(t,{altas:[],bajas:[]});
    return puntos.get(t)!;
  }
  punto(inicio); punto(fin);
  for (const p of fuentes) {
    if(p.baja && p.baja<p.alta) throw new ConflictException('Período contradictorio');
    const a=Math.max(inicio,+p.alta), b=p.baja?Math.min(fin,+p.baja+DIA_MS):fin;
    if(a<b){ punto(a).altas.push(p); punto(b).bajas.push(p); }
  }
  const limites=[...puntos.keys()].sort((a,b)=>a-b);
  const activos=new Set<Fuente>();
  const salida:Tramo[]=[];
  for(let i=0;i<limites.length-1;i++) {
    const f=punto(limites[i]);
    f.bajas.forEach(p=>activos.delete(p));
    f.altas.forEach(p=>activos.add(p));
    const a=new Date(limites[i]), b=sumarDias(new Date(limites[i+1]),-1);
    salida.push(describirTramo(activos, formatoISO(a), formatoISO(b), diasCorridos(a,b)));
  }
  return salida;
}

export const ambiguo=(tramos:Tramo[])=>tramos.some(t=>t.pendiente) ||
  new Set(tramos.map(t=>JSON.stringify([t.revista,t.horas,t.tipo,t.cargo,t.materia,t.carrera,t.ofertaId,t.cursoId,t.sedeId]))).size!==1;

type Tx=Prisma.TransactionClient;
type Solicitud=Pick<SolicitudLicencia,'id'|'institucionId'|'docenteId'|'fechaDesde'|'fechaHasta'>;
export async function proyectar(tx:Tx,s:Solicitud) {
  const links=await tx.solicitudDesignacion.findMany({where:{solicitudId:s.id},orderBy:{designacionId:'asc'},
    include:{designacion:{include:{docente:{select:{institucionId:true}},periodos:{where:vigentesEnIntervalo(s.fechaDesde,s.fechaHasta)}}}}});
  return links.map(({designacion:g,revista})=>{
    if(g.docenteId!==s.docenteId || g.docente.institucionId!==s.institucionId)
      throw new ConflictException('Vínculo laboral incompatible');
    const tramos=segmentar(s.fechaDesde,s.fechaHasta,g.periodos);
    return {designacionId:g.id,tramos,completa:tramos.every(t=>!t.pendiente),requiereRevision:ambiguo(tramos)||!!revista&&tramos.some(t=>t.revista!==revista)};
  });
}

export async function acreditarDecision(tx:Tx,a:Actor,s:Solicitud) {
  if(a.institucionId!==s.institucionId) throw new ConflictException('Institución incompatible');
  await bloquearDocente(tx,a,s.docenteId);
  await bloquearCalendario(tx,a.institucionId);
  const datos=await proyectar(tx,s);
  if(!datos.length || datos.some(d=>d.requiereRevision))
    throw new ConflictException('La cobertura laboral tiene huecos, cambios o datos sin acreditar. Revise los tramos antes de autorizar.');
  await tx.coberturaAprobada.create({data:{solicitudId:s.id,actorId:a.usuarioId,datos:JSON.parse(JSON.stringify(datos))}});
  const hechos=await tx.asistencia.findMany({where:{institucionId:a.institucionId,docenteId:s.docenteId,
    designacionId:{in:datos.map(x=>x.designacionId)},fecha:{gte:s.fechaDesde,lte:s.fechaHasta},
    estado:{in:['PRESENTE','PARO','TARDANZA','RETIRO']}}});
  for(const r of hechos)await registrarCaso(tx,a,{clase:'ASISTENCIA',fuente:'licencia:'+s.id+':'+r.id,asistenciaId:r.id,solicitudId:s.id});
}

