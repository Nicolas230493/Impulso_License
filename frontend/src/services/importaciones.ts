import type { AxiosError } from 'axios';
import { api } from './api';

/**
 * SPEC-005B · Contrato de importación con el backend (secretaria.controller / secretaria.dto / importacion.service).
 * La huella del plan la calcula y devuelve el servidor (GET /plan); el cliente nunca la calcula ni usa el hash del archivo.
 * La clave idempotente la genera el cliente una vez por intención confirmada y se conserva en los reintentos.
 */

export type TipoLote = 'PLANILLA_MENSUAL' | 'CONSTANCIA_SERVICIOS';
export type EstadoLote = 'ANALIZADO' | 'APLICANDO' | 'PARCIAL' | 'APLICADO' | 'COMPENSADO' | 'DESCARTADO';
export type ModoAplicacion = 'ATOMICO' | 'PARCIAL';

export interface Lote {
  id: string; tipo: TipoLote; archivoNombre: string; estado: EstadoLote; createdAt: string; aplicadoEn: string | null;
  version: number; legado: boolean; periodoFuente: string | null; resumen: Record<string, unknown>;
}
export interface ItemLote {
  id: string; version: number; fila: number; dni: string | null; estado: string; problemas: string[];
  datos: {
    designaciones?: { fila: number; unidad: string; fechaDesde?: string; existente?: boolean }[];
    apellido?: string; nombre?: string; nombreCompleto?: string; archivo?: string; constancia?: { apellidoNombre: string | null } | null;
  };
}
export type LoteDetalle = Lote & { items: ItemLote[] };

export interface FilaPlan {
  id: string; fila: number; version: number; accion: 'CREAR' | 'SIN_CAMBIOS' | 'OMITIR' | 'ERROR'; error: string | null;
  omitido: { itemId: string; loteId: string; fila: number } | null;
  docenteNuevo: boolean; designaciones: number; periodos: number; reutilizados: number; catalogo: number;
}
export interface Plan {
  huella: string; lote: string; version: number; mapeoId: string | null; legado: boolean; periodoFuente: string | null;
  requiereAutorizacion: boolean; limiteAtomico: number; restantes: number; filas: FilaPlan[];
  totales: { filas: number; crear: number; sinCambios: number; omitidas: number; errores: number; docentesNuevos: number;
    designacionesNuevas: number; periodosNuevos: number; catalogoNuevo: number; pendientes: number };
  alcance: { desde: string | null; hasta: string | null }; mesesCerrados: string[]; resumenesMensuales: string | null;
}

export interface Aplicacion {
  id: string; loteId: string; tipo: 'APLICACION' | 'COMPENSACION'; modo: ModoAplicacion; planHuella: string;
  estado: 'APLICANDO' | 'APLICADO' | 'PARCIAL' | 'ERROR'; motivo: string | null; autorizacion: string | null; actorId: string;
  inicio: string; fin: string | null; compensaId: string | null;
  resultado: { aplicados?: number; omitidos?: number; errores?: { fila?: number; error?: string }[]; pendientes?: number; cambios?: number;
    eliminados?: number; conservados?: number; filas?: number } | null;
  _count?: { cambios: number }; compensacion?: { id: string; estado: string; fin: string | null; motivo: string | null } | null;
}
export interface ReciboAplicacion { aplicacion: Aplicacion; aplicados: number; errores: { fila?: number; error?: string }[]; pendientes: number; lote: LoteDetalle }
export interface Cambio { id: string; itemId: string | null; entidad: string; entidadId: string | null; operacion: string; mensaje: string | null; fecha: string; item: { fila: number } | null }
export interface PaginaCambios { aplicacion: Aplicacion; total: number; pagina: number; items: Cambio[] }
export interface CompensacionPrevia {
  aplicacion: Aplicacion; compensada: Aplicacion | null; conflictos: number; huella: string;
  entidades: { entidad: string; entidadId: string; itemId: string | null; accion: 'ELIMINAR' | 'CONSERVAR'; motivo: string | null; conflicto: string | null }[];
  totales: { eliminar: number; conservar: number };
}
export interface ReciboCompensacion { compensacion: Aplicacion; lote: LoteDetalle }

/** Cuerpo exacto de AplicacionImportacionDto. */
export interface AplicarImportacionInput { clave: string; planHuella: string; modo?: ModoAplicacion; motivo?: string; autorizacion?: string }
/** Cuerpo exacto de CompensacionImportacionDto. */
export interface CompensarImportacionInput { clave: string; huella: string; motivo: string }

// Mismos formatos que el DTO: el cliente no envía nada que el servidor vaya a rechazar por forma.
export const FORMATO_CLAVE = /^[A-Za-z0-9_-]{8,100}$/;
export const FORMATO_HUELLA = /^[a-f0-9]{64}$/;

/** Clave de una intención confirmada (UUID v4 del navegador: acepta el formato del DTO). */
export function nuevaClave(): string {
  const c = crypto.randomUUID();
  if (!FORMATO_CLAVE.test(c)) throw new Error('No se pudo generar la clave de la operación');
  return c;
}

const base = '/secretaria/importaciones';

/** Valida la vista previa: sin huella del servidor no hay plan aprobable (el botón de aplicar queda deshabilitado). */
export function validarPlan(p: unknown, loteId: string): Plan {
  const x = p as Partial<Plan> | null;
  if (!x || typeof x !== 'object') throw new ErrorContrato('La vista previa llegó vacía');
  if (typeof x.huella !== 'string' || !FORMATO_HUELLA.test(x.huella)) throw new ErrorContrato('La vista previa no devolvió la huella del plan: no se puede aplicar');
  if (x.lote !== loteId) throw new ErrorContrato('La vista previa corresponde a otro lote');
  if (typeof x.version !== 'number' || !x.totales || !Array.isArray(x.filas) || x.filas.length !== x.totales.filas ||
      !Number.isInteger(x.restantes) || x.restantes! < 0 || !Number.isInteger(x.limiteAtomico) || x.limiteAtomico! < 1)
    throw new ErrorContrato('La vista previa está incompleta');
  return x as Plan;
}

export class ErrorContrato extends Error {}

export const importaciones = {
  listar: async () => (await api.get<Lote[]>(base)).data,
  obtener: async (id: string) => (await api.get<LoteDetalle>(`${base}/${id}`)).data,
  plan: async (id: string, signal?: AbortSignal) => validarPlan((await api.get<unknown>(`${base}/${id}/plan`, { signal })).data, id),
  aplicar: async (id: string, body: AplicarImportacionInput) => {
    if (!FORMATO_CLAVE.test(body.clave) || !FORMATO_HUELLA.test(body.planHuella)) throw new ErrorContrato('Falta la clave o la huella del plan aprobado');
    return (await api.post<ReciboAplicacion>(`${base}/${id}/aplicar`, body, { timeout: 150_000 })).data;
  },
  aplicaciones: async (id: string) => (await api.get<Aplicacion[]>(`${base}/${id}/aplicaciones`)).data,
  cambios: async (aplicacionId: string, pagina = 1) => (await api.get<PaginaCambios>(`${base}/aplicaciones/${aplicacionId}/cambios`, { params: { pagina } })).data,
  compensacionPrevia: async (aplicacionId: string) => {
    const v = (await api.get<CompensacionPrevia>(`${base}/aplicaciones/${aplicacionId}/compensacion`)).data;
    if (!FORMATO_HUELLA.test(v?.huella ?? '')) throw new ErrorContrato('La vista previa de la compensación no devolvió su huella');
    return v;
  },
  compensar: async (aplicacionId: string, body: CompensarImportacionInput) => {
    if (!FORMATO_CLAVE.test(body.clave) || !FORMATO_HUELLA.test(body.huella)) throw new ErrorContrato('Falta la clave o la huella de la compensación');
    return (await api.post<ReciboCompensacion>(`${base}/aplicaciones/${aplicacionId}/compensar`, body, { timeout: 150_000 })).data;
  },
  descartar: async (id: string) => (await api.post<LoteDetalle>(`${base}/${id}/descartar`)).data,
  corregir: async (id: string, itemId: string, body: object) => (await api.patch(`${base}/${id}/items/${itemId}`, body)).data,
};

/**
 * Clasificación de un error de aplicar/compensar (IMP-009). `incierto`: pudo haber commit (5xx, corte, timeout) y se
 * recupera reintentando la MISMA clave y huella; `revalidar`: el plan cambió; `filas`: no se aplicó nada por filas con error.
 */
export type ClaseError = 'invalido' | 'sesion' | 'acceso' | 'revalidar' | 'conflicto' | 'filas' | 'formato' | 'limite' | 'incierto' | 'contrato';
export interface ErrorOperacion { clase: ClaseError; status?: number; mensajes: string[]; reintentarEn?: number }

const PLAN_OBSOLETO = /plan cambió|vista previa de la compensación cambió|Vuelva a validar|Actualice/i;

export function clasificarError(e: unknown): ErrorOperacion {
  if (e instanceof ErrorContrato) return { clase: 'contrato', mensajes: [e.message] };
  const ax = e as AxiosError<{ message?: string | string[]; errores?: unknown[] }>;
  const status = ax?.response?.status;
  const data = ax?.response?.data;
  const textos = Array.isArray(data?.message) ? data.message : data?.message ? [data.message] : [];
  const filas = (data?.errores ?? []).map((x) => (typeof x === 'string' ? x : `Fila ${(x as { fila?: number }).fila ?? '?'}: ${(x as { error?: string }).error ?? 'error'}`));
  if (!status) return { clase: 'incierto', mensajes: ['Sin respuesta del servidor (corte o tiempo agotado). La operación pudo haberse registrado.'] };
  if (status >= 500) return { clase: 'incierto', status, mensajes: ['El servidor no confirmó el resultado. La operación pudo haberse registrado.'] };
  if (status === 400) return { clase: 'invalido', status, mensajes: textos.length ? textos : ['Solicitud inválida'] };
  if (status === 401) return { clase: 'sesion', status, mensajes: ['La sesión venció. Ingrese nuevamente; nada se aplicó automáticamente.'] };
  if (status === 403 || status === 404) return { clase: 'acceso', status, mensajes: ['No tiene permiso para esta operación o el lote no está disponible.'] };
  if (status === 413 || status === 415) return { clase: 'formato', status, mensajes: textos.length ? textos : ['Archivo demasiado grande o de formato no admitido'] };
  if (status === 429) {
    const ra = Number(ax.response?.headers?.['retry-after']);
    return { clase: 'limite', status, reintentarEn: Number.isFinite(ra) && ra > 0 ? ra : undefined,
      mensajes: [`Demasiadas solicitudes.${Number.isFinite(ra) && ra > 0 ? ` Reintente en ${ra} s.` : ' Reintente en unos instantes.'} Se conservará la misma operación.`] };
  }
  if (status === 409 && filas.length) return { clase: 'filas', status, mensajes: [...textos, ...filas] };
  if (status === 409 && textos.some((t) => PLAN_OBSOLETO.test(t))) return { clase: 'revalidar', status, mensajes: textos };
  if (status === 409 || status === 422) return { clase: 'conflicto', status, mensajes: textos.length ? textos : ['Conflicto'] };
  return { clase: 'invalido', status, mensajes: textos.length ? textos : ['No se pudo completar la operación'] };
}

/**
 * Metadatos mínimos para recuperar una operación tras recargar (sin datos personales, ni motivo, ni tokens): solo la
 * clave, la huella y el modo, por usuario y lote, en sessionStorage (se borra al cerrar la pestaña) y con vencimiento.
 * El estado real siempre se consulta al servidor; esto solo permite reintentar con la MISMA clave.
 */
export interface OperacionPendiente { clave: string; planHuella: string; modo: ModoAplicacion; creada: number }
const VIGENCIA_MS = 24 * 3600_000;
const llave = (usuarioId: string, loteId: string) => `impulso.importacion.op.${usuarioId}.${loteId}`;

export const operacionPendiente = {
  leer(usuarioId: string, loteId: string): OperacionPendiente | null {
    try {
      const x = JSON.parse(sessionStorage.getItem(llave(usuarioId, loteId)) ?? 'null') as OperacionPendiente | null;
      if (!x || !FORMATO_CLAVE.test(x.clave) || !FORMATO_HUELLA.test(x.planHuella) || Date.now() - x.creada > VIGENCIA_MS) {
        sessionStorage.removeItem(llave(usuarioId, loteId));
        return null;
      }
      return x;
    } catch { return null; }
  },
  guardar(usuarioId: string, loteId: string, op: OperacionPendiente) { sessionStorage.setItem(llave(usuarioId, loteId), JSON.stringify(op)); },
  borrar(usuarioId: string, loteId: string) { sessionStorage.removeItem(llave(usuarioId, loteId)); },
};
