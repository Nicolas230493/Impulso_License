import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { Actor } from '../../common/actor';

export interface Hallazgo {
  clase: string;
  fuente: string;
  asistenciaId?: string;
  itemId?: string;
  periodoId?: string;
  solicitudId?: string;
  revisionFuente?: number;
}

export function claseDe(problema:string) {
  if (/dni|identidad/i.test(problema)) return 'IDENTIDAD';
  if (/revista/i.test(problema)) return 'REVISTA';
  if (/hora/i.test(problema)) return 'HORAS';
  if (/carrera|oferta|unidad/i.test(problema)) return 'OFERTA';
  if (/repet|duplic|varias designaciones/i.test(problema)) return 'DUPLICADO';
  if (/solap|superpone/i.test(problema)) return 'SOLAPAMIENTO';
  if (/instituci/i.test(problema)) return 'INSTITUCION';
  if (/alta|baja|fecha/i.test(problema)) return 'FECHAS';
  return 'INSTRUMENTO';
}

export async function registrarCaso(tx:Prisma.TransactionClient,a:Actor,h:Hallazgo) {
  return (await registrarCasos(tx, a, [h])) === 1;
}

export async function registrarCasos(tx: Prisma.TransactionClient, a: Actor, hallazgos: Hallazgo[]) {
  let creados = 0;
  for (let i = 0; i < hallazgos.length; i += 500) {
    const data = hallazgos.slice(i, i + 500).map(h => ({
      ...h, institucionId: a.institucionId,
      huella: createHash('sha256').update(JSON.stringify([a.institucionId, h.fuente, h.clase])).digest('hex'),
    }));
    const casos = await tx.incidencia.createManyAndReturn({
      data, skipDuplicates: true, select: { id: true, estado: true, clase: true, fuente: true },
    });
    if (!casos.length) continue;
    await tx.cambioIncidencia.createMany({ data: casos.map(({ id, estado, clase, fuente }) => ({
      incidenciaId: id, version: 1, actorId: a.usuarioId, datos: { estado, clase, fuente },
    })) });
    creados += casos.length;
  }
  return creados;
}

export async function dependencias(tx:Prisma.TransactionClient,a:Actor,periodoId:string) {
  const p=await tx.periodoDesignacion.findUniqueOrThrow({where:{id:periodoId},include:{designacion:true}});
  const vinculos=await tx.solicitudDesignacion.findMany({
    where:{designacionId:p.designacionId,solicitud:{institucionId:a.institucionId,docenteId:p.designacion.docenteId,
      estado:{in:['AUTORIZADA','FINALIZADA','INTERRUMPIDA','CANCELADA_CESE']}}},
    select:{solicitudId:true,solicitud:{select:{fechaDesde:true,fechaHasta:true,solicitanteId:true}}}
  });
  const previa=await tx.revisionPeriodo.findFirst({where:{periodoId},orderBy:{fecha:'desc'}});
  const vieja=previa?.anterior as {alta:string;baja:string|null}|undefined;
  const inicio=vieja && new Date(vieja.alta)<p.alta?new Date(vieja.alta):p.alta;
  const fin=vieja?.baja && p.baja?new Date(Math.max(+new Date(vieja.baja),+p.baja)):vieja?null:p.baja;
  const [constancias,asistencias,reemplazos]=await Promise.all([
    tx.constanciaEmitida.count({where:{docenteId:p.designacion.docenteId,corte:{gte:inicio}}}),
    tx.asistencia.count({where:{designacionId:p.designacionId,fecha:{gte:inicio,lte:fin??undefined}}}),
    tx.reemplazo.count({where:{designacionId:p.designacionId,fechaDesde:{lte:fin??undefined},fechaHasta:{gte:inicio}}}),
  ]);
  if(constancias||asistencias||reemplazos){
    const creado=await registrarCaso(tx,a,{clase:'DEPENDENCIAS',fuente:`periodo:${p.id}:${p.revision}`,periodoId,revisionFuente:p.revision});
    if(creado)await tx.notificacion.create({data:{usuarioId:a.usuarioId,tipo:'PASO_PENDIENTE',titulo:'Revisión de documentos y registros',
      mensaje:`Revise ${constancias} constancias, ${asistencias} asistencias y ${reemplazos} reemplazos.`,entidad:'periodo_designacion',entidadId:p.id}});
  }
  for(const {solicitudId,solicitud:s} of vinculos){
    const cruza=(alta:Date,baja:Date|null)=>alta<=s.fechaHasta && (!baja||baja>=s.fechaDesde);
    if(!cruza(p.alta,p.baja) && !(vieja&&cruza(new Date(vieja.alta),vieja.baja?new Date(vieja.baja):null)))continue;
    const nuevo=await registrarCaso(tx,a,{clase:'DECISION_PREVIA',fuente:`decision:${solicitudId}:${p.id}:${p.revision}`,periodoId,revisionFuente:p.revision,solicitudId});
    if(nuevo)await tx.notificacion.create({data:{usuarioId:a.usuarioId,tipo:'PASO_PENDIENTE',titulo:'Revisión laboral pendiente',
      mensaje:'Revise las decisiones, planillas y constancias afectadas. Los originales se conservan.',entidad:'solicitud',entidadId:solicitudId}});
  }
}

