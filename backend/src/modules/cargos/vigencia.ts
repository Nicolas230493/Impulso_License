import { dependencias } from './incidencias';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Designacion, PeriodoDesignacion, Prisma } from '@prisma/client';
import { Actor } from '../../common/actor';
import { formatoISO, parseFecha } from '../../common/fechas';
import { AuditoriaService } from '../auditoria/auditoria.service';

type Tx = Prisma.TransactionClient;
type Tramo = Pick<PeriodoDesignacion,'alta'|'baja'>;

export function fechaCivil(texto: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || formatoISO(parseFecha(texto)) !== texto)
    throw new BadRequestException('Fecha inválida. Use AAAA-MM-DD');
  return parseFecha(texto);
}

export const vigentesEnIntervalo = (desde: Date, hasta: Date) => ({
  alta: { lte: hasta }, OR: [{ baja: null }, { baja: { gte: desde } }],
});
export const vigenteEn = (fecha: Date) => vigentesEnIntervalo(fecha, fecha);
export const cruza = (p: Tramo, desde: Date, hasta: Date) => p.alta <= hasta && (!p.baja || p.baja >= desde);

export function alCorte<T extends Designacion & {periodos: PeriodoDesignacion[]}>(d: T, desde: Date, hasta = desde): T {
  const p = d.periodos.filter(x => cruza(x,desde,hasta)).sort((a,b) => +a.alta - +b.alta)[0];
  return p ? { ...d, activa: true, fechaDesde: p.alta, fechaHasta: p.baja, horasCatedra: p.horas,
    situacionRevista: p.revista ?? d.situacionRevista } : { ...d, activa: false };
}

export async function bloquearDocente(tx: Tx, a: Actor, id: string) {
  const filas = await tx.$queryRaw<{id:string}[]>`SELECT id FROM docentes WHERE id=${id} AND institucion_id=${a.institucionId} FOR UPDATE`;
  if (!filas.length) throw new NotFoundException('Docente no encontrado');
}

type Punto = { dia: Date; total: number; limite: number; bloquear: boolean; exceptuado: boolean };
export async function carga(tx: Tx, id: string, desde: Date, hasta: Date | null) {
  const puntos = await tx.$queryRaw<Punto[]>`SELECT * FROM carga_temporal(${id},${formatoISO(desde)}::date,${hasta && formatoISO(hasta)}::date)`;
  const maximo = Math.max(0,...puntos.map(x => x.total));
  const avisos = puntos.filter(x => x.total > x.limite).map(x =>
    `${formatoISO(x.dia)} · ${x.total} h cátedra sobre ${x.limite}${x.exceptuado ? ' (excepción vigente)' : ''}`);
  return { maximo, avisos };
}

// Todos los escritores de períodos comparten bloqueo, control de intervalos y auditoría.
export async function guardarPeriodo(tx: Tx, audit: AuditoriaService, a: Actor, d: Designacion,
  datos: Pick<PeriodoDesignacion,'alta'|'baja'|'revista'|'horas'> & Partial<Pick<PeriodoDesignacion,
    'dispAlta'|'dispBaja'|'motivoBaja'|'hastaPrimeraObligacion'|'origen'|'ofertaId'>> & {contexto?:Prisma.InputJsonObject},
  anterior?: PeriodoDesignacion, motivo?: string) {
  await bloquearDocente(tx,a,d.docenteId);
  if (anterior) {
    const actual = await tx.periodoDesignacion.findUniqueOrThrow({where:{id:anterior.id}});
    if(actual.revision!==anterior.revision) throw new ConflictException('El período cambió. Actualice el historial');
  }
  if (datos.baja && datos.baja < datos.alta) throw new BadRequestException('La baja es anterior al alta');
  if (anterior && (!motivo?.trim() || anterior.designacionId !== d.id)) throw new BadRequestException('Indique el motivo de rectificación');
  if (datos.ofertaId && !await tx.ofertaAcademica.findFirst({where:{
    id:datos.ofertaId, cursoId:d.cursoId??'', sedeId:d.sedeId??'',
    unidad:{espacioId:d.espacioCurricularId??'',plan:{carrera:{institucionId:a.institucionId}}},
  }})) throw new BadRequestException('Oferta incompatible con la designación');
  const otro = await tx.periodoDesignacion.findFirst({where:{
    designacionId:d.id, id: anterior ? {not:anterior.id}:undefined,
    ...vigentesEnIntervalo(datos.alta,datos.baja ?? new Date('9999-12-31')),
  }});
  if (otro) throw new ConflictException('El período se superpone con otro de la misma designación');
  if (anterior && Object.entries(datos).every(([k,v])=>{
    const previo=anterior[k as keyof PeriodoDesignacion];
    return v===undefined || (v instanceof Date && previo instanceof Date ? +v===+previo : v===previo);
  })) throw new ConflictException('La rectificación no modifica el período');
  const data = {...datos,actorId:a.usuarioId,motivoCambio:motivo?.trim()};
  const p = anterior
    ? await tx.periodoDesignacion.update({where:{id:anterior.id},data})
    : await tx.periodoDesignacion.create({data:{...data,designacionId:d.id}});
  await dependencias(tx,a,p.id);
  const resultado = await carga(tx,d.docenteId,p.alta,p.baja);
  await audit.registrar(a,anterior?'RECTIFICAR':'CREAR','periodo_designacion',p.id,anterior ?? null,{...p,...resultado},tx);
  return {...p,...resultado};
}

