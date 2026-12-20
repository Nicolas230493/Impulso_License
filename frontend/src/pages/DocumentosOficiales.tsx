/**
 * SPEC-004 · Documentación oficial: vista previa del IL con validación por fila y campo, conteos de candidatas,
 * emisión con folio (con confirmación), historial de versiones, descarga verificada, rectificación y anulación con
 * motivo, y catálogo IL acreditado. No muestra diagnóstico ni motivo en texto de las solicitudes.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileCheck2, RotateCcw } from 'lucide-react';
import { api, descargar, mensajesError } from '@/services/api';
import { useAuth } from '@/hooks/useAuth';
import { P } from '@/utils/permisos';
import { Alerta, Boton, Campo, Cargando, Input, Insignia, Modal, Tabla, Tarjeta, Textarea } from '@/components/ui';

export interface FilaIL { solicitudId: string; dni: string; sexo: string; apellidoNombre: string; codigoCargo: string; descripcionCargo: string; revista: string; codigoLicencia: string; articulo: string; sancion: string; instrumento: string; desde: string; hasta: string; establecimientoHasta: string }
interface Hallazgo { campo: string; nivel: 'BLOQUEANTE' | 'ADVERTENCIA'; mensaje: string; fuente: string; accion: string }
interface Candidata { id: string; solicitudId: string; numero: string; docente: string; estado: 'VALIDA' | 'ADVERTENCIA' | 'OBSERVADA'; hallazgos: Hallazgo[]; fila: FilaIL }
interface InformeIL {
  titulo: string; filas: FilaIL[]; candidatas: Candidata[];
  conteos: { candidatas: number; incluidas: number; excluidas: number; advertencias: number; motivos: Record<string, number> };
  cierre: { estado: string; revision: number } | null;
}
interface Emision {
  id: string; tipo: string; anio: number; mes: number | null; folio: number; estado: string; plantilla: string; huella: string; emitido: string;
  cierreRevision: number | null; motivo: string | null; motivoAnulacion: string | null; error: string | null; vigente: boolean;
  emisor: { email: string }; rectifica: { id: string; folio: number } | null; rectificacion: { id: string; folio: number } | null;
  archivo: { sha256: string; tamanio: number } | null; docente: { apellido: string; nombre: string } | null;
}
interface Historial { documentos: Emision[]; huecos: { tipo: string; anio: number; ultimo: number; faltan: number[] }[] }
interface ArticuloIL { id: string; planilla: string; codigo: string; articulo: string; vigenciaDesde: string; vigenciaHasta: string | null; fuente: string; acreditadoPor: { email: string } }

const COLOR_ESTADO: Record<string, string> = {
  VALIDA: 'bg-emerald-50 text-emerald-700 ring-emerald-300', ADVERTENCIA: 'bg-amber-50 text-amber-700 ring-amber-300', OBSERVADA: 'bg-red-50 text-red-700 ring-red-300',
  LISTO: 'bg-emerald-50 text-emerald-700 ring-emerald-300', PENDIENTE: 'bg-sky-50 text-sky-700 ring-sky-300', ERROR: 'bg-red-50 text-red-700 ring-red-300', ANULADO: 'bg-slate-100 text-slate-600 ring-slate-300',
};
const TEXTO_ESTADO: Record<string, string> = { VALIDA: 'Válida', ADVERTENCIA: 'Advertencia', OBSERVADA: 'Observada', LISTO: 'Emitido', PENDIENTE: 'Generando', ERROR: 'Error', ANULADO: 'Anulado' };
const fecha = (s?: string | null) => (s ? new Date(s).toLocaleDateString('es-AR', { timeZone: 'UTC' }) : '');
const nuevaClave = () => crypto.randomUUID();

export function DocumentosOficiales({ anio, mes, planilla }: { anio: string; mes: string; planilla: 'il1' | 'il2' }) {
  const { puede } = useAuth();
  const qc = useQueryClient();
  const tipo = planilla === 'il1' ? 'IL1' : 'IL2';
  const nombreIL = planilla === 'il1' ? 'IL-01' : 'IL-02';
  const [error, setError] = useState<string[]>();
  const [confirmar, setConfirmar] = useState<{ clave: string; rectifica?: Emision }>();
  const [motivo, setMotivo] = useState('');
  const [anular, setAnular] = useState<Emision>();
  const il = useQuery({ queryKey: ['secretaria', 'il', planilla, anio, mes], queryFn: async () => (await api.get<InformeIL>(`/secretaria/documentos/il/${planilla}`, { params: { anio, mes } })).data });
  const historial = useQuery({ queryKey: ['secretaria', 'emisiones', tipo, anio, mes], queryFn: async () => (await api.get<Historial>('/secretaria/emisiones', { params: { tipo, anio, mes } })).data });
  const refrescar = () => qc.invalidateQueries({ queryKey: ['secretaria'] });
  const emitir = useMutation({
    // La clave se genera al abrir la confirmación: si la red falla y se reintenta, el servidor devuelve la misma emisión.
    mutationFn: async () => (await api.post<Emision>(`/secretaria/emisiones/il/${planilla}`, {
      anio: Number(anio), mes: Number(mes), clave: confirmar!.clave, ...(confirmar!.rectifica ? { rectificaId: confirmar!.rectifica.id, motivo } : {}),
    })).data,
    onSuccess: () => { setConfirmar(undefined); setMotivo(''); refrescar(); },
    onError: (e) => { setError(mensajesError(e)); refrescar(); },
  });
  const reintentar = useMutation({ mutationFn: async (id: string) => api.post(`/secretaria/emisiones/${id}/reintentar`), onSuccess: refrescar, onError: (e) => setError(mensajesError(e)) });
  const anulacion = useMutation({
    mutationFn: async () => api.post(`/secretaria/emisiones/${anular!.id}/anular`, { motivo }),
    onSuccess: () => { setAnular(undefined); setMotivo(''); refrescar(); }, onError: (e) => setError(mensajesError(e)),
  });
  const bajar = (d: Emision) => descargar(`/secretaria/emisiones/${d.id}/archivo`, `${nombreIL}-folio-${d.folio}-${d.anio}.pdf`).catch((e) => setError(mensajesError(e)));
  const emite = puede(P.DOCUMENTOS_EMITIR);
  const inf = il.data;
  const vigente = historial.data?.documentos.find((d) => d.vigente);
  const cerrado = inf?.cierre?.estado === 'CERRADO';
  const emitible = !!inf && cerrado && inf.conteos.excluidas === 0;

  return (
    <div className="space-y-4">
      {error && <Alerta mensajes={error} />}
      {il.isLoading ? <Cargando /> : il.error ? <Alerta mensajes={mensajesError(il.error)} /> : inf && (
        <Tarjeta sinPadding titulo={<span className="flex flex-wrap items-center gap-2">Vista previa · {inf.titulo}
          <Insignia>{inf.conteos.candidatas} candidata(s)</Insignia>
          <Insignia color={COLOR_ESTADO.VALIDA}>{inf.conteos.incluidas} incluida(s)</Insignia>
          {!!inf.conteos.advertencias && <Insignia color={COLOR_ESTADO.ADVERTENCIA}>{inf.conteos.advertencias} con advertencia</Insignia>}
          {!!inf.conteos.excluidas && <Insignia color={COLOR_ESTADO.OBSERVADA}>{inf.conteos.excluidas} excluida(s)</Insignia>}
        </span>} acciones={emite && (
          <Boton disabled={!emitible || !!vigente} title={!cerrado ? 'El mes debe estar cerrado' : inf.conteos.excluidas ? 'Hay filas observadas' : vigente ? 'Ya hay una emisión vigente: rectifíquela' : undefined}
            onClick={() => { setError(undefined); setMotivo(''); setConfirmar({ clave: nuevaClave() }); }}>
            <FileCheck2 className="h-4 w-4" /> Emitir {nombreIL} oficial
          </Boton>
        )}>
          <div className="space-y-2 p-3 text-sm">
            {!cerrado && <Alerta tipo="info">El mes no está cerrado{inf.cierre ? ` (${inf.cierre.estado.toLowerCase()})` : ''}: solo se puede descargar el borrador. La emisión oficial exige el cierre mensual.</Alerta>}
            {!!inf.conteos.excluidas && (
              <Alerta tipo="error">
                <p className="font-medium">La emisión oficial no omite filas: corrija las observadas o espere la decisión institucional.</p>
                <ul className="mt-1 list-disc pl-5">{Object.entries(inf.conteos.motivos).map(([m, n]) => <li key={m}>{m}: {n}</li>)}</ul>
              </Alerta>
            )}
          </div>
          <Tabla<Candidata> clave={(c) => c.id} filas={inf.candidatas} vacio="Sin novedades en el mes: el informe se emite con la leyenda «Sin novedades en el mes»"
            columnas={[
              { titulo: 'Estado', celda: (c) => <Insignia color={COLOR_ESTADO[c.estado]}>{TEXTO_ESTADO[c.estado]}</Insignia> },
              { titulo: 'Solicitud', celda: (c) => <Link className="text-indigo-700 hover:underline" to={`/solicitudes/${c.solicitudId}`}>{c.numero}</Link> },
              { titulo: 'Agente', celda: (c) => <span>{c.docente}<br /><span className="text-xs text-slate-500">DNI {c.fila.dni || '—'} · {c.fila.sexo || 'sexo s/d'}</span></span> },
              { titulo: 'Cargo', celda: (c) => `${c.fila.codigoCargo || '(sin código)'} · ${c.fila.descripcionCargo || '—'} · ${c.fila.revista || '—'}` },
              { titulo: 'Código / art.', celda: (c) => `${c.fila.codigoLicencia || '—'} · ${c.fila.articulo || '—'}` },
              { titulo: 'Instrumento', celda: (c) => c.fila.instrumento || '—' },
              { titulo: 'Período', celda: (c) => `${c.fila.desde || '?'} – ${c.fila.hasta || '?'}${c.fila.establecimientoHasta ? ` (establ. ${c.fila.establecimientoHasta})` : ''}` },
              { titulo: 'Hallazgos', celda: (c) => c.hallazgos.length ? (
                <ul className="space-y-1 text-xs">{c.hallazgos.map((h, i) => (
                  <li key={i} className={h.nivel === 'BLOQUEANTE' ? 'text-red-700' : 'text-amber-700'}>
                    <b>{h.campo}</b>: {h.mensaje} <span className="text-slate-500">· {h.fuente} → {h.accion}</span>
                  </li>))}
                </ul>) : <span className="text-xs text-slate-400">—</span> },
            ]} />
        </Tarjeta>
      )}

      <Tarjeta sinPadding titulo={`Emisiones del ${nombreIL} · ${mes.padStart(2, '0')}/${anio}`}>
        {historial.isLoading ? <Cargando /> : historial.error ? <div className="p-3"><Alerta mensajes={mensajesError(historial.error)} /></div> : (
          <>
            {!!historial.data!.huecos.length && <div className="p-3"><Alerta tipo="info">Discontinuidades de folio: {historial.data!.huecos.map((h) => `${h.tipo} ${h.anio}: ${h.faltan.join(', ')}`).join(' · ')}</Alerta></div>}
            <Tabla<Emision> clave={(d) => d.id} filas={historial.data!.documentos} vacio="Todavía no hay emisiones oficiales de este período"
              columnas={[
                { titulo: 'Folio', celda: (d) => <b>{d.folio}/{d.anio}</b> },
                { titulo: 'Estado', celda: (d) => <span className="flex flex-wrap gap-1"><Insignia color={COLOR_ESTADO[d.estado]}>{TEXTO_ESTADO[d.estado] ?? d.estado}</Insignia>{d.vigente && <Insignia color={COLOR_ESTADO.VALIDA}>Vigente</Insignia>}</span> },
                { titulo: 'Emitido', celda: (d) => <span>{new Date(d.emitido).toLocaleString('es-AR')}<br /><span className="text-xs text-slate-500">{d.emisor.email} · cierre rev. {d.cierreRevision}</span></span> },
                { titulo: 'Versión', celda: (d) => <span className="text-xs">{d.rectifica ? <>Rectifica folio {d.rectifica.folio}: {d.motivo}</> : 'Original'}{d.rectificacion && <><br />Rectificado por folio {d.rectificacion.folio}</>}{d.motivoAnulacion && <><br />Anulado: {d.motivoAnulacion}</>}{d.error && <><br /><span className="text-red-700">{d.error}</span></>}</span> },
                { titulo: 'Huella', celda: (d) => <code className="text-xs" title={`Snapshot ${d.huella}\nArchivo ${d.archivo?.sha256 ?? '—'}`}>{d.huella.slice(0, 12)}</code> },
                { titulo: '', celda: (d) => (
                  <div className="flex flex-wrap gap-2">
                    {d.archivo && <Boton variante="secundario" onClick={() => bajar(d)} title="Descargar los bytes originales (se verifica el hash)"><Download className="h-4 w-4" /></Boton>}
                    {emite && (d.estado === 'ERROR' || d.estado === 'PENDIENTE') && <Boton variante="secundario" cargando={reintentar.isPending} onClick={() => reintentar.mutate(d.id)}><RotateCcw className="h-4 w-4" /> Reintentar</Boton>}
                    {emite && d.vigente && <Boton variante="secundario" disabled={!cerrado} title={!cerrado ? 'El mes debe estar cerrado' : undefined}
                      onClick={() => { setError(undefined); setMotivo(''); setConfirmar({ clave: nuevaClave(), rectifica: d }); }}>Rectificar</Boton>}
                    {emite && d.estado === 'LISTO' && <Boton variante="secundario" onClick={() => { setMotivo(''); setAnular(d); }}>Anular</Boton>}
                  </div>
                ) },
              ]} />
          </>
        )}
      </Tarjeta>

      {puede(P.REPORTES_VER, P.DOCUMENTOS_CATALOGO) && <CatalogoIL planilla={tipo} />}

      <Modal abierto={!!confirmar} titulo={confirmar?.rectifica ? `Rectificar folio ${confirmar.rectifica.folio}/${confirmar.rectifica.anio}` : `Emitir ${nombreIL} oficial`} onCerrar={() => setConfirmar(undefined)}>
        <div className="space-y-3 text-sm">
          <p>Se asigna un folio nuevo y se guarda un snapshot inmutable con {inf?.conteos.incluidas ?? 0} fila(s) del {mes.padStart(2, '0')}/{anio}. {confirmar?.rectifica && 'El documento original no se modifica: queda vinculado a la nueva versión.'}</p>
          <p className="text-slate-600">El PDF no lleva firma digital: requiere firma manuscrita y sello de la autoridad. El sistema no certifica el cumplimiento normativo.</p>
          {confirmar?.rectifica && <Campo etiqueta="Motivo de la rectificación">{(id) => <Textarea id={id} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>}
          {error && <Alerta mensajes={error} />}
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" onClick={() => setConfirmar(undefined)}>Cancelar</Boton>
            <Boton cargando={emitir.isPending} disabled={!!confirmar?.rectifica && motivo.trim().length < 5} onClick={() => { setError(undefined); emitir.mutate(); }}>Confirmar emisión</Boton>
          </div>
        </div>
      </Modal>
      <Modal abierto={!!anular} titulo={`Anular folio ${anular?.folio}/${anular?.anio}`} onCerrar={() => setAnular(undefined)}>
        <div className="space-y-3 text-sm">
          <p>El documento y su archivo se conservan; queda marcado como anulado con el motivo.</p>
          <Campo etiqueta="Motivo de la anulación">{(id) => <Textarea id={id} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
          <div className="flex justify-end gap-2">
            <Boton variante="secundario" onClick={() => setAnular(undefined)}>Cancelar</Boton>
            <Boton variante="peligro" cargando={anulacion.isPending} disabled={motivo.trim().length < 5} onClick={() => anulacion.mutate()}>Anular</Boton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function CatalogoIL({ planilla }: { planilla: 'IL1' | 'IL2' }) {
  const { puede } = useAuth();
  const qc = useQueryClient();
  const [form, setForm] = useState({ codigo: '', articulo: '', vigenciaDesde: '', fuente: '' });
  const [cierre, setCierre] = useState<{ id: string; hasta: string }>();
  const [error, setError] = useState<string[]>();
  const q = useQuery({ queryKey: ['secretaria', 'catalogo-il', planilla], queryFn: async () => (await api.get<ArticuloIL[]>('/secretaria/catalogo-il', { params: { planilla } })).data });
  const listo = () => { setError(undefined); qc.invalidateQueries({ queryKey: ['secretaria'] }); };
  const acreditar = useMutation({ mutationFn: async () => api.post('/secretaria/catalogo-il', { planilla, ...form }), onSuccess: () => { setForm({ codigo: '', articulo: '', vigenciaDesde: '', fuente: '' }); listo(); }, onError: (e) => setError(mensajesError(e)) });
  const cerrar = useMutation({ mutationFn: async () => api.post(`/secretaria/catalogo-il/${cierre!.id}/cerrar`, { vigenciaHasta: cierre!.hasta }), onSuccess: () => { setCierre(undefined); listo(); }, onError: (e) => setError(mensajesError(e)) });
  const gestiona = puede(P.DOCUMENTOS_CATALOGO);
  return (
    <Tarjeta sinPadding titulo={`Catálogo ${planilla === 'IL1' ? 'IL-01' : 'IL-02'} acreditado (código → artículo)`}>
      <p className="p-3 text-xs text-slate-600">Referencia independiente contra la que se valida el artículo del nomenclador. Cada entrada registra su fuente normativa cotejada; no se edita ni se borra: se cierra su vigencia y se acredita otra. Sin entrada vigente, la fila queda observada.</p>
      {error && <div className="px-3"><Alerta mensajes={error} /></div>}
      {q.isLoading ? <Cargando /> : (
        <Tabla<ArticuloIL> clave={(r) => r.id} filas={q.data ?? []} vacio="Sin artículos acreditados: ninguna fila puede emitirse"
          columnas={[
            { titulo: 'Código', celda: (r) => r.codigo }, { titulo: 'Artículo', celda: (r) => r.articulo },
            { titulo: 'Vigencia', celda: (r) => `${fecha(r.vigenciaDesde)} – ${r.vigenciaHasta ? fecha(r.vigenciaHasta) : 'abierta'}` },
            { titulo: 'Fuente', celda: (r) => <span className="text-xs">{r.fuente}<br /><span className="text-slate-500">{r.acreditadoPor.email}</span></span> },
            { titulo: '', celda: (r) => gestiona && !r.vigenciaHasta && (cierre?.id === r.id
              ? <span className="flex gap-1"><Input type="date" value={cierre.hasta} onChange={(e) => setCierre({ id: r.id, hasta: e.target.value })} /><Boton variante="secundario" cargando={cerrar.isPending} disabled={!cierre.hasta} onClick={() => cerrar.mutate()}>Cerrar</Boton></span>
              : <Boton variante="secundario" onClick={() => setCierre({ id: r.id, hasta: '' })}>Cerrar vigencia</Boton>) },
          ]} />
      )}
      {gestiona && (
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-200 p-3">
          <Campo etiqueta="Código">{(id) => <Input id={id} className="w-24" placeholder="2.1.1" value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} />}</Campo>
          <Campo etiqueta="Artículo">{(id) => <Input id={id} className="w-24" value={form.articulo} onChange={(e) => setForm({ ...form, articulo: e.target.value })} />}</Campo>
          <Campo etiqueta="Vigente desde">{(id) => <Input id={id} type="date" value={form.vigenciaDesde} onChange={(e) => setForm({ ...form, vigenciaDesde: e.target.value })} />}</Campo>
          <Campo etiqueta="Fuente normativa cotejada" className="min-w-64 flex-1">{(id) => <Input id={id} placeholder="Instrumento, versión y fecha del cotejo" value={form.fuente} onChange={(e) => setForm({ ...form, fuente: e.target.value })} />}</Campo>
          <Boton cargando={acreditar.isPending} disabled={!form.codigo || !form.articulo || !form.vigenciaDesde || form.fuente.trim().length < 5} onClick={() => acreditar.mutate()}>Acreditar</Boton>
        </div>
      )}
    </Tarjeta>
  );
}

/** Para el legajo: emisión de constancias de servicios con folio e historial (DOC-003/004). */
export function ConstanciasEmitidas({ docenteId }: { docenteId: string }) {
  const { puede } = useAuth();
  const qc = useQueryClient();
  const [corte, setCorte] = useState('');
  const [clave, setClave] = useState(nuevaClave);
  const [error, setError] = useState<string[]>();
  const q = useQuery({ queryKey: ['secretaria', 'emisiones', 'CONSTANCIA', docenteId], queryFn: async () => (await api.get<Historial>('/secretaria/emisiones', { params: { tipo: 'CONSTANCIA', docenteId } })).data });
  const emitir = useMutation({
    mutationFn: async () => api.post(`/secretaria/emisiones/constancia/${docenteId}`, { clave, ...(corte ? { corte } : {}) }),
    onSuccess: () => { setClave(nuevaClave()); setError(undefined); qc.invalidateQueries({ queryKey: ['secretaria', 'emisiones'] }); },
    onError: (e) => { setError(mensajesError(e)); qc.invalidateQueries({ queryKey: ['secretaria', 'emisiones'] }); },
  });
  return (
    <Tarjeta sinPadding titulo="Constancias de servicios emitidas (con folio)">
      {error && <div className="p-3"><Alerta mensajes={error} /></div>}
      {puede(P.DOCUMENTOS_EMITIR) && (
        <div className="flex flex-wrap items-end gap-2 p-3">
          <Campo etiqueta="Fecha de corte (vacío = hoy)">{(id) => <Input id={id} type="date" value={corte} onChange={(e) => { setCorte(e.target.value); setClave(nuevaClave()); }} />}</Campo>
          <Boton cargando={emitir.isPending} onClick={() => emitir.mutate()}><FileCheck2 className="h-4 w-4" /> Emitir constancia</Boton>
          <span className="text-xs text-slate-500">Sin firma digital: requiere firma manuscrita y sello.</span>
        </div>
      )}
      {q.isLoading ? <Cargando /> : q.error ? <div className="p-3"><Alerta mensajes={mensajesError(q.error)} /></div> : (
        <Tabla<Emision> clave={(d) => d.id} filas={q.data!.documentos} vacio="Sin constancias emitidas"
          columnas={[
            { titulo: 'Folio', celda: (d) => `${d.folio}/${d.anio}` },
            { titulo: 'Estado', celda: (d) => <Insignia color={COLOR_ESTADO[d.estado]}>{TEXTO_ESTADO[d.estado] ?? d.estado}</Insignia> },
            { titulo: 'Emitida', celda: (d) => new Date(d.emitido).toLocaleString('es-AR') },
            { titulo: 'Versión', celda: (d) => (d.rectifica ? `Rectifica folio ${d.rectifica.folio}` : 'Original') },
            { titulo: '', celda: (d) => d.archivo && <Boton variante="secundario" onClick={() => descargar(`/secretaria/emisiones/${d.id}/archivo`, `constancia-folio-${d.folio}-${d.anio}.pdf`).catch((e) => setError(mensajesError(e)))}><Download className="h-4 w-4" /></Boton> },
          ]} />
      )}
    </Tarjeta>
  );
}

