import { segmentar, ambiguo } from '../../cargos/tramos';
/**
 * Informes mensuales IL-01 e IL-02 según el instructivo oficial.
 * - IL-01: Informe mensual de licencias por enfermedad (agrupación 1). Período = el que otorga Reconocimientos
 *   Médicos (SR-01); "Establecimiento hasta" = la fecha hasta que otorga la escuela.
 * - IL-02: Informe mensual de licencias, permisos, inasistencias y sanciones (agrupaciones 2, 3 y 4).
 * - Mes del informe = mes de la FECHA DE INICIO de la licencia. Una fila por designación afectada.
 * - Sin motivo en texto: solo código y artículo (lo que exige el formulario).
 * Cada fila se valida antes de salir; lo que no pasa queda como "observada" y no se imprime.
 */
import { EstadoSolicitud } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { Actor } from '../../../common/actor';
import { formatoISO } from '../../../common/fechas';
import { agrupacionDe, claveArticulo, formatoArticulo, letraRevista } from '../normalizacion';

export type PlanillaIL = 'IL1' | 'IL2';
export const AGRUPACIONES_IL: Record<PlanillaIL, number[]> = { IL1: [1], IL2: [2, 3, 4] };
export const TITULOS_IL: Record<PlanillaIL, string> = {
  IL1: 'IL-01 · Informe mensual de licencias por enfermedad',
  IL2: 'IL-02 · Informe mensual de licencias, permisos, inasistencias y sanciones',
};
const OTORGADAS: EstadoSolicitud[] = ['AUTORIZADA', 'FINALIZADA', 'INTERRUMPIDA', 'CANCELADA_CESE'];

export interface FilaIL {
  solicitudId: string;
  dni: string;
  sexo: string;
  apellidoNombre: string;
  codigoCargo: string;
  descripcionCargo: string;
  revista: string;
  codigoLicencia: string;
  articulo: string;
  sancion: string;
  instrumento: string;
  desde: string;
  hasta: string;
  establecimientoHasta: string;
}

/** Datos mínimos para validar una fila antes de imprimirla. */
export interface FilaParaValidar {
  planilla: PlanillaIL;
  dni: string;
  desde: Date | null;
  hasta: Date | null;
  continua: boolean;
  codigo: string | null;
  articulo: string | null;
  /** Encuadre legal de la variante del nomenclador para ese código. */
  articuloVariante: string | null;
  revista: string | null;
  revistasVariante: string[];
}

const fechaValida = (f: Date | null) => !!f && !Number.isNaN(f.getTime()) && f.getUTCFullYear() >= 1990 && f.getUTCFullYear() <= 2100;

/** Problemas de una fila (vacío = se puede imprimir). Son los errores que hoy hace rechazar las planillas. */
export function validarFilaIL(f: FilaParaValidar): string[] {
  const p: string[] = [];
  if (!/^\d{7,8}$/.test(f.dni)) p.push(`DNI inválido (${f.dni})`);
  if (!fechaValida(f.desde)) p.push('Fecha desde inválida');
  if (!f.continua && !fechaValida(f.hasta)) p.push('Fecha hasta inválida');
  if (fechaValida(f.desde) && fechaValida(f.hasta) && !f.continua && f.hasta! < f.desde!) p.push('La fecha hasta es anterior a la fecha desde');
  if (!f.codigo) p.push('Sin código del nomenclador');
  else if (!AGRUPACIONES_IL[f.planilla].includes(agrupacionDe(f.codigo))) p.push(`El código ${f.codigo} no corresponde al ${f.planilla === 'IL1' ? 'IL-01' : 'IL-02'}`);
  if (f.articuloVariante && claveArticulo(f.articulo) !== claveArticulo(f.articuloVariante)) p.push(`El artículo ${f.articulo ?? '—'} no corresponde al código ${f.codigo} (${f.articuloVariante})`);
  if (f.revista && f.revistasVariante.length && !f.revistasVariante.includes(f.revista)) p.push(`El código ${f.codigo} no corresponde a la revista ${f.revista.toLowerCase()}`);
  return p;
}

const dmy = (f: Date) => `${String(f.getUTCDate()).padStart(2, '0')}/${String(f.getUTCMonth() + 1).padStart(2, '0')}/${String(f.getUTCFullYear()).slice(-2)}`;

export async function construirIL(prisma: PrismaService, a: Actor, planilla: PlanillaIL, anio: number, mes: number) {
  const desde = new Date(Date.UTC(anio, mes - 1, 1)), hasta = new Date(Date.UTC(anio, mes, 0));
  const [institucion, sols] = await Promise.all([
    prisma.institucion.findUniqueOrThrow({ where: { id: a.institucionId } }),
    prisma.solicitudLicencia.findMany({
      where: {
        institucionId: a.institucionId, estado: { in: OTORGADAS }, fechaDesde: { gte: desde, lte: hasta },
        motivoNomenclador: { agrupacion: { in: AGRUPACIONES_IL[planilla] } },
        // El IL-01 no lleva licencias sin dictamen: hasta tener el SR-01 figuran como "Falta RM".
        ...(planilla === 'IL1' ? { instrumentos: { some: { tipo: 'DICTAMEN', favorable: { not: false } } } } : {}),
      },
      select: {
        id: true, docenteId:true, incidencias:{where:{estado:{in:['PENDIENTE','EN_REVISION']}},select:{id:true},take:1}, fechaDesde: true, fechaHasta: true, continua: true,
        docente: { select: { dni: true, sexo: true, apellido: true, apellidoSoltera: true, nombre: true } },
        motivoNomenclador: { select: { agrupacion: true } },
        designaciones: {
          select: {
            revista: true,
            variante: { select: { codigo: true, encuadreLegal: true, revistas: true } },
            designacion: { select: { docenteId:true,periodos:{orderBy:{alta:'asc'}}, cargo: { select: { nombre: true, codigoOficial: true, tipo: true } } } },
          },
        },
        instrumentos: { select: { tipo: true, numero: true, favorable: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
        reconocimientos: { select: { desde: true, hasta: true }, orderBy: { createdAt: 'desc' } },
      },
      orderBy: [{ fechaDesde: 'asc' }],
    }),
  ]);
  const filas: FilaIL[] = [];
  const observadas: { solicitudId: string; docente: string; problemas: string[] }[] = [];
  for (const s of sols) {
    if(!s.designaciones.length || s.incidencias.length || s.designaciones.some(v=>v.designacion.docenteId!==s.docenteId)){
      observadas.push({solicitudId:s.id,docente:s.docente.apellido,problemas:['Cobertura laboral pendiente de revisión']});
      continue;
    }
    const disp = s.instrumentos.find((i) => i.tipo === 'DISPOSICION');
    const res = s.instrumentos.find((i) => i.tipo === 'RESOLUCION');
    const instrumento = disp ? `D ${disp.numero}` : res ? `R ${res.numero}` : '';
    const rm = s.reconocimientos[0];
    const periodoDesde = planilla === 'IL1' && rm ? rm.desde : s.fechaDesde;
    const periodoHasta = planilla === 'IL1' && rm ? rm.hasta : s.fechaHasta;
    const apellido = s.docente.apellidoSoltera || s.docente.apellido;
    for (const d of s.designaciones) {
      const tramos=segmentar(s.fechaDesde,s.fechaHasta,d.designacion.periodos);
      const periodo=tramos[0];
      if(!periodo.revista || ambiguo(tramos) || (d.revista && d.revista!==periodo.revista)){
        observadas.push({solicitudId:s.id,docente:apellido,problemas:['Cobertura laboral ambigua o sin acreditar']});
        continue;
      }
      const revista = periodo.revista;
      const problemas = validarFilaIL({
        planilla, dni: s.docente.dni, desde: periodoDesde, hasta: periodoHasta, continua: s.continua, codigo: d.variante?.codigo ?? null,
        articulo: d.variante?.encuadreLegal ?? null, articuloVariante: d.variante?.encuadreLegal ?? null, revista, revistasVariante: d.variante?.revistas ?? [],
      });

      if (!instrumento) problemas.push('Sin instrumento legal (disposición o resolución)');
      if (!d.designacion.cargo.codigoOficial) problemas.push(`El cargo "${d.designacion.cargo.nombre}" no tiene código de la Res. 872/02`);
      if (problemas.length) { observadas.push({ solicitudId: s.id, docente: `${apellido}, ${s.docente.nombre}`, problemas }); continue; }
      const g = d.designacion;
      filas.push({
        solicitudId: s.id, dni: s.docente.dni, sexo: s.docente.sexo ?? '', apellidoNombre: `${apellido}, ${s.docente.nombre}`,
        codigoCargo: g.cargo.codigoOficial ?? '',
        descripcionCargo: g.cargo.tipo === 'HORAS_CATEDRA' ? `${String(periodo.horas).padStart(2, '0')} Hs. Cát.` : periodo.cargo ?? '',
        revista: letraRevista(revista), codigoLicencia: d.variante!.codigo, articulo: formatoArticulo(d.variante!.encuadreLegal),
        sancion: s.motivoNomenclador?.agrupacion === 4 ? d.variante!.codigo : '',
        instrumento, desde: dmy(periodoDesde), hasta: s.continua && planilla === 'IL2' ? 'continua' : dmy(periodoHasta),
        establecimientoHasta: planilla === 'IL1' ? (s.continua ? 'continua' : dmy(s.fechaHasta)) : '',
      });
    }
  }
  return {
    planilla, titulo: TITULOS_IL[planilla], anio, mes, periodo: `${String(mes).padStart(2, '0')}/${anio}`,
    institucion: { nombre: institucion.nombre, cuof: institucion.cuof, cue: institucion.cue, tituloAutoridad: institucion.tituloAutoridad, nombreAutoridad: institucion.nombreAutoridad },
    filas, observadas, generado: formatoISO(new Date()),
  };
}

export type InformeIL = Awaited<ReturnType<typeof construirIL>>;
