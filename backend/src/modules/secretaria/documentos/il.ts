import { segmentar, ambiguo } from '../../cargos/tramos';
/**
 * Informes mensuales IL-01 e IL-02 (SPEC-004 · DOC-001/002).
 * - IL-01: licencias por enfermedad (agrupación 1). Desde/hasta = período de Reconocimientos Médicos (SR-01);
 *   "Establecimiento hasta" = fecha hasta que concede la escuela. Se conservan ambas aunque coincidan.
 * - IL-02: licencias, permisos, inasistencias y sanciones (agrupaciones 2, 3 y 4). Desde/hasta = período otorgado.
 * - Mes del informe = mes de la FECHA DE INICIO de la licencia (una sola vez, aunque cruce meses).
 *   Una fila por designación afectada. Sin motivo en texto: solo código y artículo.
 * - Validación independiente: el artículo REGISTRADO (variante del nomenclador) se contrasta con el catálogo IL
 *   ACREDITADO (ArticuloIL, con fuente y vigencia a la fecha de inicio). Nunca el mismo valor en ambos lados.
 * - Cada candidata queda VALIDA, ADVERTENCIA u OBSERVADA (bloqueante) con hallazgos por campo. Nada se completa por defecto.
 */
import { EstadoSolicitud, Prisma } from '@prisma/client';
import { formatoISO } from '../../../common/fechas';
import { intervaloEfectivo } from '../../cierres/periodo';
import { agrupacionDe, claveArticulo, formatoArticulo, letraRevista } from '../normalizacion';

type Db = Prisma.TransactionClient;
export type PlanillaIL = 'IL1' | 'IL2';
export const AGRUPACIONES_IL: Record<PlanillaIL, number[]> = { IL1: [1], IL2: [2, 3, 4] };
export const TITULOS_IL: Record<PlanillaIL, string> = {
  IL1: 'IL-01 · Informe mensual de licencias por enfermedad',
  IL2: 'IL-02 · Informe mensual de licencias, permisos, inasistencias y sanciones',
};
/** Versión de la plantilla y de las reglas de validación con que se arma cada fila. */
export const PLANTILLA_IL = 'il-v2';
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

export type Nivel = 'BLOQUEANTE' | 'ADVERTENCIA';
/** Hallazgo por campo: sin datos sensibles (ni diagnóstico ni motivo en texto). */
export interface Hallazgo { campo: string; nivel: Nivel; mensaje: string; fuente: string; accion: string }
export interface CandidataIL {
  id: string; solicitudId: string; designacionId: string | null; numero: string; docente: string;
  estado: 'VALIDA' | 'ADVERTENCIA' | 'OBSERVADA'; hallazgos: Hallazgo[]; fila: FilaIL;
}

/** Datos ya resueltos de una fila: la validación es pura (sin base) para poder probarla por campo. */
export interface DatosFila {
  planilla: PlanillaIL;
  dni: string | null;
  sexo: string | null;
  desde: Date | null;
  hasta: Date | null;
  establecimientoHasta: Date | null;
  continua: boolean;
  /** IL-01 sin período de Reconocimientos Médicos o sin dictamen favorable. */
  sinRM: boolean;
  codigo: string | null;
  /** Artículo registrado (encuadre legal de la variante del nomenclador). */
  articulo: string | null;
  /** Referencia acreditada en el catálogo IL vigente a la fecha de inicio (null = sin acreditar). */
  referencia: { articulo: string; fuente: string } | null;
  revista: string | null;
  revistasVariante: string[];
  /** Cambio de revista, horas u otro atributo durante la licencia (regla de presentación no aprobada). */
  tramosCambiantes: boolean;
  escalafon: string | null;
  codigoCargo: string | null;
  cargo: string;
  instrumento: string | null;
  cruzaMes: boolean;
}

const fechaValida = (f: Date | null) => !!f && !Number.isNaN(f.getTime()) && f.getUTCFullYear() >= 1990 && f.getUTCFullYear() <= 2100;

export function validarFilaIL(d: DatosFila): Hallazgo[] {
  const h: Hallazgo[] = [];
  const b = (campo: string, mensaje: string, fuente: string, accion: string) => h.push({ campo, nivel: 'BLOQUEANTE', mensaje, fuente, accion });
  const legajo = 'Legajo del docente';
  if (!d.dni) b('dni', 'DNI sin acreditar', legajo, 'Cargar el DNI en el legajo');
  else if (!/^\d{7,8}$/.test(d.dni)) b('dni', 'DNI con formato ambiguo', legajo, 'Corregir el DNI (7 u 8 dígitos, sin puntos)');
  if (d.sexo !== 'F' && d.sexo !== 'M') b('sexo', 'Sexo según formulario sin acreditar (no se completa por defecto)', legajo, 'Cargar el dato en el legajo');
  if (d.planilla === 'IL1' && d.sinRM) b('desde', 'Sin período de Reconocimientos Médicos (SR-01) o sin dictamen favorable', 'Dictamen de RM', 'Cargar el dictamen y su período');
  else if (!fechaValida(d.desde)) b('desde', 'Fecha desde desconocida o inválida', 'Solicitud / dictamen', 'Revisar la fecha de inicio');
  if (!(d.planilla === 'IL1' && d.sinRM)) {
    if (!d.continua && !fechaValida(d.hasta)) b('hasta', 'Fecha hasta desconocida o inválida', 'Solicitud / dictamen', 'Revisar la fecha de fin');
    else if (!d.continua && fechaValida(d.desde) && d.hasta! < d.desde!) b('hasta', 'La fecha hasta es anterior a la fecha desde', 'Solicitud / dictamen', 'Revisar el período');
  }
  if (d.planilla === 'IL1' && !d.continua && !fechaValida(d.establecimientoHasta))
    b('establecimientoHasta', 'Fecha hasta del establecimiento desconocida', 'Concesión institucional', 'Revisar la solicitud autorizada');
  if (!d.codigo) b('codigoLicencia', 'Sin código del nomenclador', 'Variante de la solicitud', 'Encuadrar la solicitud');
  else if (!AGRUPACIONES_IL[d.planilla].includes(agrupacionDe(d.codigo)))
    b('codigoLicencia', `El código ${d.codigo} no corresponde al ${d.planilla === 'IL1' ? 'IL-01' : 'IL-02'}`, 'Nomenclador', 'Revisar el encuadre');
  if (!d.articulo?.trim()) b('articulo', 'Sin artículo registrado para el código', 'Nomenclador', 'Completar el encuadre legal de la variante');
  else if (d.codigo && !d.referencia)
    b('articulo', `El código ${d.codigo} no tiene artículo acreditado en el catálogo IL a la fecha de inicio`, 'Catálogo IL', 'Acreditar el artículo con su fuente normativa');
  else if (d.referencia && claveArticulo(d.articulo) !== claveArticulo(d.referencia.articulo))
    b('articulo', `El artículo registrado (${formatoArticulo(d.articulo)}) no coincide con el catálogo IL (${formatoArticulo(d.referencia.articulo)} · ${d.referencia.fuente})`,
      'Catálogo IL', 'Corregir el encuadre o la referencia acreditada');
  if (d.tramosCambiantes)
    b('revista', 'La revista, las horas o el cargo cambian durante la licencia y la regla de presentación (fila por tramo o agrupada) no está aprobada',
      'Historia laboral', 'Definir la regla institucional o revisar los tramos');
  else if (!d.revista) b('revista', 'Situación de revista sin acreditar', 'Historia laboral', 'Acreditar el período laboral');
  else if (d.revistasVariante.length && !d.revistasVariante.includes(d.revista))
    b('revista', `El código ${d.codigo} no corresponde a la revista ${d.revista.toLowerCase()}`, 'Nomenclador', 'Revisar el encuadre o la revista');
  // Personal administrativo o de servicios: el instructivo pide omitir el código. No se inventa "0".
  if (d.escalafon === 'NO_DOCENTE') {
    if (d.codigoCargo) h.push({ campo: 'codigoCargo', nivel: 'ADVERTENCIA', mensaje: `Cargo no docente: se omite el código ${d.codigoCargo}`, fuente: 'Catálogo de cargos', accion: 'Verificar el escalafón del cargo' });
  } else if (!d.codigoCargo)
    b('codigoCargo', d.escalafon === 'DOCENTE' ? `El cargo "${d.cargo}" no tiene código oficial` : `El cargo "${d.cargo}" no tiene código ni escalafón acreditado`,
      'Catálogo de cargos', 'Cargar el código oficial o el escalafón del cargo');
  if (!d.instrumento) b('instrumento', 'Sin instrumento legal (disposición o resolución)', 'Instrumentos de la solicitud', 'Registrar el instrumento');
  if (d.cruzaMes) h.push({ campo: 'hasta', nivel: 'ADVERTENCIA', mensaje: 'Continúa en meses siguientes: se informa solo en el mes de inicio', fuente: 'Criterio IL', accion: 'Ninguna' });
  return h;
}

const dmy = (f: Date | null) => (f ? `${String(f.getUTCDate()).padStart(2, '0')}/${String(f.getUTCMonth() + 1).padStart(2, '0')}/${String(f.getUTCFullYear()).slice(-2)}` : '');
const estadoDe = (h: Hallazgo[]) => (h.some((x) => x.nivel === 'BLOQUEANTE') ? 'OBSERVADA' : h.length ? 'ADVERTENCIA' : 'VALIDA');

export async function construirIL(db: Db, institucionId: string, planilla: PlanillaIL, anio: number, mes: number) {
  const desde = new Date(Date.UTC(anio, mes - 1, 1)), hasta = new Date(Date.UTC(anio, mes, 0));
  const [institucion, cierre, catalogo, sols] = await Promise.all([
    db.institucion.findUniqueOrThrow({ where: { id: institucionId } }),
    db.cierreMensual.findUnique({ where: { institucionId_anio_mes: { institucionId, anio, mes } } }),
    db.articuloIL.findMany({ where: { institucionId, planilla } }),
    db.solicitudLicencia.findMany({
      where: { institucionId, estado: { in: OTORGADAS }, fechaDesde: { gte: desde, lte: hasta }, motivoNomenclador: { agrupacion: { in: AGRUPACIONES_IL[planilla] } } },
      select: {
        id: true, numero: true, estado: true, docenteId: true, fechaDesde: true, fechaHasta: true, continua: true, diasComputados: true,
        reincorporacion: { select: { fechaEfectiva: true } },
        incidencias: { where: { estado: { in: ['PENDIENTE', 'EN_REVISION'] } }, select: { id: true }, take: 1 },
        docente: { select: { dni: true, sexo: true, apellido: true, apellidoSoltera: true, nombre: true } },
        motivoNomenclador: { select: { agrupacion: true } },
        designaciones: {
          orderBy: { designacionId: 'asc' },
          select: {
            designacionId: true, revista: true,
            variante: { select: { codigo: true, encuadreLegal: true, revistas: true } },
            designacion: { select: { docenteId: true, periodos: { orderBy: { alta: 'asc' } }, cargo: { select: { nombre: true, codigoOficial: true, tipo: true, escalafon: true } } } },
          },
        },
        instrumentos: { select: { tipo: true, numero: true, favorable: true }, orderBy: { createdAt: 'asc' } },
        reconocimientos: { select: { desde: true, hasta: true }, orderBy: { createdAt: 'desc' } },
      },
      orderBy: [{ fechaDesde: 'asc' }, { numero: 'asc' }],
    }),
  ]);
  const candidatas: CandidataIL[] = [];
  const vacia: Omit<FilaIL, 'solicitudId'> = { dni: '', sexo: '', apellidoNombre: '', codigoCargo: '', descripcionCargo: '', revista: '', codigoLicencia: '', articulo: '', sancion: '', instrumento: '', desde: '', hasta: '', establecimientoHasta: '' };
  for (const s of sols) {
    // Mismo criterio que el cierre (SPEC-003): solo licencias con días efectivos.
    if (!intervaloEfectivo(s, s.reincorporacion?.fechaEfectiva)) continue;
    const apellido = s.docente.apellidoSoltera || s.docente.apellido;
    const nombre = `${apellido}, ${s.docente.nombre}`;
    if (!s.designaciones.length || s.incidencias.length || s.designaciones.some((v) => v.designacion.docenteId !== s.docenteId)) {
      candidatas.push({ id: `${s.id}:`, solicitudId: s.id, designacionId: null, numero: s.numero, docente: nombre, estado: 'OBSERVADA',
        hallazgos: [{ campo: 'cobertura', nivel: 'BLOQUEANTE', mensaje: 'Cobertura laboral pendiente de revisión', fuente: 'Conciliación', accion: 'Resolver el caso en Conciliación' }],
        fila: { ...vacia, solicitudId: s.id, apellidoNombre: nombre } });
      continue;
    }
    const disp = s.instrumentos.find((i) => i.tipo === 'DISPOSICION');
    const res = s.instrumentos.find((i) => i.tipo === 'RESOLUCION');
    const instrumento = disp ? `D ${disp.numero}` : res ? `R ${res.numero}` : null;
    const dictamen = s.instrumentos.some((i) => i.tipo === 'DICTAMEN' && i.favorable !== false);
    const rm = s.reconocimientos[0];
    const sinRM = planilla === 'IL1' && (!rm || !dictamen);
    // IL-01: el período es el de RM; nunca se reemplaza por el de la solicitud.
    const periodoDesde = planilla === 'IL1' ? rm?.desde ?? null : s.fechaDesde;
    const periodoHasta = planilla === 'IL1' ? rm?.hasta ?? null : s.fechaHasta;
    for (const d of s.designaciones) {
      const tramos = segmentar(s.fechaDesde, s.fechaHasta, d.designacion.periodos);
      const tramosCambiantes = ambiguo(tramos) || (!!d.revista && !!tramos[0].revista && d.revista !== tramos[0].revista);
      const periodo = tramos[0];
      const v = d.variante;
      const fechaRef = s.fechaDesde;
      const ref = v ? catalogo.find((c) => c.codigo === v.codigo && c.vigenciaDesde <= fechaRef && (!c.vigenciaHasta || c.vigenciaHasta >= fechaRef)) : undefined;
      const cargo = d.designacion.cargo;
      const hallazgos = validarFilaIL({
        planilla, dni: s.docente.dni, sexo: s.docente.sexo, desde: periodoDesde, hasta: periodoHasta, establecimientoHasta: s.fechaHasta,
        continua: s.continua, sinRM, codigo: v?.codigo ?? null, articulo: v?.encuadreLegal ?? null,
        referencia: ref ? { articulo: ref.articulo, fuente: ref.fuente } : null,
        revista: tramosCambiantes ? null : periodo.revista, revistasVariante: v?.revistas ?? [], tramosCambiantes,
        escalafon: cargo.escalafon, codigoCargo: cargo.codigoOficial, cargo: cargo.nombre, instrumento, cruzaMes: s.fechaHasta > hasta || s.continua,
      });
      const fila: FilaIL = {
        solicitudId: s.id, dni: s.docente.dni, sexo: s.docente.sexo ?? '', apellidoNombre: nombre,
        codigoCargo: cargo.escalafon === 'NO_DOCENTE' ? '' : cargo.codigoOficial ?? '',
        descripcionCargo: tramosCambiantes ? '' : cargo.tipo === 'HORAS_CATEDRA' ? `${String(periodo.horas ?? '').padStart(2, '0')} Hs. Cát.` : periodo.cargo ?? cargo.nombre,
        revista: !tramosCambiantes && periodo.revista ? letraRevista(periodo.revista) : '',
        codigoLicencia: v?.codigo ?? '', articulo: formatoArticulo(v?.encuadreLegal),
        sancion: s.motivoNomenclador?.agrupacion === 4 ? v?.codigo ?? '' : '',
        instrumento: instrumento ?? '', desde: dmy(periodoDesde), hasta: s.continua && planilla === 'IL2' ? 'continua' : dmy(periodoHasta),
        establecimientoHasta: planilla === 'IL1' ? (s.continua ? 'continua' : dmy(s.fechaHasta)) : '',
      };
      candidatas.push({ id: `${s.id}:${d.designacionId}`, solicitudId: s.id, designacionId: d.designacionId, numero: s.numero, docente: nombre,
        estado: estadoDe(hallazgos), hallazgos, fila });
    }
  }
  const incluidas = candidatas.filter((c) => c.estado !== 'OBSERVADA');
  const excluidas = candidatas.filter((c) => c.estado === 'OBSERVADA');
  const motivos: Record<string, number> = {};
  for (const c of excluidas) for (const h of c.hallazgos.filter((x) => x.nivel === 'BLOQUEANTE')) motivos[h.mensaje] = (motivos[h.mensaje] ?? 0) + 1;
  return {
    planilla, titulo: TITULOS_IL[planilla], plantilla: PLANTILLA_IL, anio, mes, periodo: `${String(mes).padStart(2, '0')}/${anio}`,
    institucion: { nombre: institucion.nombre, cuof: institucion.cuof, cue: institucion.cue, tituloAutoridad: institucion.tituloAutoridad, nombreAutoridad: institucion.nombreAutoridad },
    cierre: cierre ? { id: cierre.id, estado: cierre.estado, revision: cierre.revision, version: cierre.version } : null,
    candidatas,
    filas: incluidas.map((c) => c.fila),
    // Compatibilidad con la vista anterior: una entrada por candidata excluida con sus mensajes bloqueantes.
    observadas: excluidas.map((c) => ({ solicitudId: c.solicitudId, docente: c.docente, problemas: c.hallazgos.filter((x) => x.nivel === 'BLOQUEANTE').map((x) => x.mensaje) })),
    conteos: { candidatas: candidatas.length, incluidas: incluidas.length, excluidas: excluidas.length, advertencias: incluidas.filter((c) => c.estado === 'ADVERTENCIA').length, motivos },
    generado: formatoISO(new Date()),
  };
}

export type InformeIL = Awaited<ReturnType<typeof construirIL>>;
