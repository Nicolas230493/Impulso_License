import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Upload } from 'lucide-react';
import { api, mensajesError } from '@/services/api';
import {
  clasificarError, importaciones, nuevaClave, operacionPendiente,
  type Aplicacion, type AplicarImportacionInput, type ErrorOperacion, type ItemLote, type Lote, type ModoAplicacion,
  type Plan, type ReciboAplicacion, type ReciboCompensacion,
} from '@/services/importaciones';
import { useAuth } from '@/hooks/useAuth';
import { P } from '@/utils/permisos';
import { Alerta, Boton, Campo, Cargando, Input, Insignia, Modal, Paginacion, Select, Tabla, Tarjeta, Textarea, Vacio } from '@/components/ui';

const COLOR_ITEM: Record<string, string> = {
  NUEVO: 'bg-emerald-50 text-emerald-700 ring-emerald-300', EXISTENTE: 'bg-sky-50 text-sky-700 ring-sky-300', CONFLICTO: 'bg-red-50 text-red-700 ring-red-300',
  APLICADO: 'bg-slate-100 text-slate-700 ring-slate-300', DESCARTADO: 'bg-slate-100 text-slate-400 ring-slate-200', COMPENSADO: 'bg-violet-50 text-violet-700 ring-violet-300',
};
const ABIERTOS = ['ANALIZADO', 'PARCIAL'];
const hora = (s?: string | null) => (s ? new Date(s).toLocaleString('es-AR') : '—');
const corta = (h: string) => h.slice(0, 12);

/** El servidor elige el primer bloque por fila e ID. Nunca aprobar una selección truncada o de otra versión. */
function coincideBloque(items: ItemLote[], plan: Plan) {
  const listas = items.filter(i => i.estado === 'NUEVO' || i.estado === 'EXISTENTE')
    .sort((a, b) => a.fila - b.fila || a.id.localeCompare(b.id));
  return plan.filas.length === Math.min(listas.length, plan.limiteAtomico)
    && plan.filas.length + plan.restantes === listas.length
    && plan.filas.every((f, i) => f.id === listas[i].id && f.version === listas[i].version);
}

export function Importacion() {
  const qc = useQueryClient();
  const [lote, setLote] = useState<string>();
  const [error, setError] = useState<string[]>();
  const planillaRef = useRef<HTMLInputElement>(null), constRef = useRef<HTMLInputElement>(null);
  const lotes = useQuery({ queryKey: ['secretaria', 'importaciones'], queryFn: importaciones.listar });
  const subir = useMutation({
    mutationFn: async ({ tipo, files }: { tipo: 'planilla' | 'constancias'; files: File[] }) => {
      const fd = new FormData();
      if (tipo === 'planilla') fd.append('archivo', files[0]); else files.forEach((f) => fd.append('archivos', f));
      return (await api.post<Lote>(`/secretaria/importaciones/${tipo === 'planilla' ? 'planilla-mensual' : 'constancias'}`, fd)).data;
    },
    onSuccess: (l) => { setLote(l.id); qc.invalidateQueries({ queryKey: ['secretaria', 'importaciones'] }); },
    onError: (e) => setError(clasificarError(e).clase === 'formato' ? clasificarError(e).mensajes : mensajesError(e)),
  });
  const alElegir = (tipo: 'planilla' | 'constancias') => (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(undefined);
    // SPEC-005B: copiar antes de limpiar el input; Chrome vacía en el lugar la FileList al asignar value = ''.
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length) subir.mutate({ tipo, files });
  };
  return (
    <div className="space-y-4">
      <Tarjeta titulo="Importar documentación existente">
        <p className="mb-3 text-sm text-slate-600">El análisis guarda el lote y sus incidencias para revisión. Los conflictos (DNI ausente, nombres distintos, carreras sin cargar) se corrigen o descartan antes de validar el plan y aplicarlo.</p>
        <div className="flex flex-wrap gap-3">
          <input ref={planillaRef} type="file" accept=".xlsx" hidden aria-label="Archivo de planilla mensual" onChange={alElegir('planilla')} />
          <input ref={constRef} type="file" accept=".docx,.doc" multiple hidden aria-label="Archivos de constancias" onChange={alElegir('constancias')} />
          <Boton cargando={subir.isPending} onClick={() => planillaRef.current?.click()}><Upload className="h-4 w-4" /> Planilla mensual (.xlsx)</Boton>
          <Boton variante="secundario" cargando={subir.isPending} onClick={() => constRef.current?.click()}><Upload className="h-4 w-4" /> Constancias de servicios (.docx)</Boton>
        </div>
        {error && <div className="mt-3"><Alerta mensajes={error} /></div>}
      </Tarjeta>
      {lote ? <DetalleLote key={lote} id={lote} onVolver={() => setLote(undefined)} /> : (
        <Tarjeta sinPadding titulo="Importaciones">
          {lotes.isLoading ? <Cargando /> : (
            <Tabla<Lote> clave={(l) => l.id} filas={lotes.data ?? []} alClick={(l) => setLote(l.id)} vacio="Todavía no se importó nada"
              columnas={[
                { titulo: 'Fecha', celda: (l) => new Date(l.createdAt).toLocaleString('es-AR') },
                { titulo: 'Tipo', celda: (l) => (l.tipo === 'PLANILLA_MENSUAL' ? 'Planilla mensual' : 'Constancias') },
                { titulo: 'Archivo', celda: (l) => <button type="button" className="text-left text-sky-700 underline-offset-2 hover:underline" onClick={(e) => { e.stopPropagation(); setLote(l.id); }}>{l.archivoNombre}</button> },
                { titulo: 'Estado', celda: (l) => l.estado },
              ]} />
          )}
        </Tarjeta>
      )}
    </div>
  );
}

/** Intención confirmada: una clave por intención; los reintentos reenvían exactamente el mismo cuerpo. */
interface Intencion { loteId: string; body: AplicarImportacionInput }
type Fase =
  | { f: 'inicial' }
  | { f: 'aplicando'; op: Intencion }
  | { f: 'incierto'; op: Intencion; mensajes: string[] }
  | { f: 'reintentable'; op: Intencion; error: ErrorOperacion }
  | { f: 'revalidar'; mensajes: string[] }
  | { f: 'error'; error: ErrorOperacion }
  | { f: 'aplicado'; recibo: { aplicacion: Aplicacion; aplicados: number; errores: { fila?: number; error?: string }[]; pendientes: number } };

function DetalleLote({ id, onVolver }: { id: string; onVolver: () => void }) {
  const qc = useQueryClient();
  const { usuario, puede } = useAuth();
  const usuarioId = usuario?.id ?? '';
  const puedeAplicar = puede(P.IMPORTACION_APLICAR), puedeCompensar = puede(P.IMPORTACION_COMPENSAR);
  const [error, setError] = useState<string[]>();
  const [editar, setEditar] = useState<ItemLote>();
  const [alta, setAlta] = useState('');
  const [evidencia, acreditar] = useState('');
  const [form, setForm] = useState({ dni: '', apellido: '', nombre: '' });
  const [plan, setPlan] = useState<Plan | null>(null);
  const [pagina, setPagina] = useState(1);
  const [errorPlan, setErrorPlan] = useState<string[]>();
  const [validando, setValidando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [fase, setFase] = useState<Fase>({ f: 'inicial' });
  const [pendiente, setPendiente] = useState(() => (usuarioId ? operacionPendiente.leer(usuarioId, id) : null));
  const [consulta, setConsulta] = useState<string[]>();
  const solicitud = useRef(0);
  const enviando = useRef(false);
  const abortar = useRef<AbortController | null>(null);

  const q = useQuery({ queryKey: ['secretaria', 'importacion', id], queryFn: () => importaciones.obtener(id) });
  const refrescar = () => qc.invalidateQueries({ queryKey: ['secretaria'] });
  const descartar = useMutation({ mutationFn: () => importaciones.descartar(id), onSuccess: () => { refrescar(); onVolver(); }, onError: (e) => setError(mensajesError(e)) });
  const pendienteFila = editar?.datos.designaciones?.find((d) => !d.existente && !d.fechaDesde);
  const corregir = useMutation({
    mutationFn: (body: object) => importaciones.corregir(id, editar!.id, { ...body, version: editar!.version, evidencia }),
    onSuccess: () => { setEditar(undefined); refrescar(); }, onError: (e) => setError(mensajesError(e)),
  });

  useEffect(() => () => abortar.current?.abort(), []);

  const l = q.data;
  // El plan solo es vigente para el mismo lote, la misma versión y la misma selección de filas que aprobó.
  const vigente = useMemo(() => !!(plan && l && plan.lote === l.id && plan.version === l.version && coincideBloque(l.items, plan)), [plan, l]);
  const porId = useMemo(() => new Map(plan?.filas.map(f => [f.id, f])), [plan]);
  const filas = useMemo(() => {
    if (!l) return [];
    if (!vigente) return l.items;
    return [...l.items.filter(i => porId.has(i.id)), ...l.items.filter(i => !porId.has(i.id))];
  }, [l, vigente, porId]);
  const enCurso = fase.f === 'aplicando' || fase.f === 'incierto' || fase.f === 'reintentable';
  // Cambió el lote, la selección o una resolución: el plan y la confirmación se invalidan (nunca se actualiza la huella en silencio).
  useEffect(() => {
    if (plan && l && !vigente && !enCurso) { setPlan(null); setConfirmar(false); }
  }, [plan, l, vigente, enCurso]);

  async function validar() {
    if (!l) return;
    abortar.current?.abort();
    const ctrl = new AbortController();
    abortar.current = ctrl;
    const n = ++solicitud.current, loteId = l.id;
    setValidando(true); setErrorPlan(undefined); setPlan(null); setConfirmar(false);
    if (fase.f !== 'aplicando') setFase({ f: 'inicial' });
    try {
      const fresco = await qc.fetchQuery({ queryKey: ['secretaria', 'importacion', id], queryFn: () => importaciones.obtener(id), staleTime: 0 });
      const p = await importaciones.plan(loteId, ctrl.signal);
      // Respuesta obsoleta (otra validación posterior u otro lote): se ignora.
      if (n !== solicitud.current || p.lote !== fresco.id) return;
      setPagina(1);
      setPlan(p);
    } catch (e) {
      if (n !== solicitud.current || ctrl.signal.aborted) return;
      setErrorPlan(clasificarError(e).mensajes);
    } finally {
      if (n === solicitud.current) setValidando(false);
    }
  }

  async function enviar(op: Intencion) {
    if (enviando.current) return; // doble clic: una sola intención en vuelo
    enviando.current = true;
    setFase({ f: 'aplicando', op });
    try {
      const r: ReciboAplicacion = await importaciones.aplicar(op.loteId, op.body);
      operacionPendiente.borrar(usuarioId, op.loteId); setPendiente(null);
      setPlan(null);
      setFase({ f: 'aplicado', recibo: r });
      qc.setQueryData(['secretaria', 'importacion', id], r.lote);
      refrescar();
    } catch (e) {
      const err = clasificarError(e);
      if (err.clase === 'incierto') setFase({ f: 'incierto', op, mensajes: err.mensajes });
      else if (err.clase === 'limite') setFase({ f: 'reintentable', op, error: err });
      else {
        // Rechazo definitivo: la clave no produjo efectos (o quedó registrada como intento fallido). Se exige revalidar.
        if (err.clase !== 'sesion') { operacionPendiente.borrar(usuarioId, op.loteId); setPendiente(null); }
        setPlan(null);
        setFase(err.clase === 'revalidar' ? { f: 'revalidar', mensajes: err.mensajes } : { f: 'error', error: err });
        refrescar();
      }
    } finally {
      enviando.current = false;
    }
  }

  function confirmarAplicacion(modo: ModoAplicacion, motivo: string, autorizacion: string) {
    if (!plan || !vigente || enviando.current || fase.f === 'aplicando') return;
    const body: AplicarImportacionInput = { clave: nuevaClave(), planHuella: plan.huella, modo,
      ...(modo === 'PARCIAL' ? { motivo: motivo.trim() } : {}), ...(autorizacion.trim() ? { autorizacion: autorizacion.trim() } : {}) };
    operacionPendiente.guardar(usuarioId, plan.lote, { clave: body.clave, planHuella: body.planHuella, modo, creada: Date.now() });
    setConfirmar(false);
    void enviar({ loteId: plan.lote, body });
  }

  /** Recuperación tras recarga o corte: se consulta el historial del servidor; nada se aplica automáticamente. */
  const consultar = useMutation({
    mutationFn: async () => {
      const op = pendiente ?? (fase.f === 'incierto' || fase.f === 'reintentable' ? { ...fase.op.body, creada: 0 } : null);
      if (!op) return null;
      const lista = await importaciones.aplicaciones(id);
      return { op, ap: lista.find((x) => x.tipo === 'APLICACION' && x.planHuella === op.planHuella) ?? null };
    },
    onSuccess: (r) => {
      if (!r) return;
      setConsulta(undefined);
      if (!r.ap) {
        if (fase.f === 'incierto' || fase.f === 'reintentable') {
          // Puede seguir en curso: se conserva la operación para reintentarla con la misma clave.
          setConsulta(['El servidor todavía no registra esa operación. Si el corte fue reciente vuelva a consultar o reintente la misma operación; reintentar nunca duplica cambios.']);
          return;
        }
        operacionPendiente.borrar(usuarioId, id); setPendiente(null);
        setFase({ f: 'inicial' });
        setConsulta(['El servidor no registra ninguna aplicación de esa operación: no se aplicó nada. Valide el plan y confirme de nuevo si corresponde.']);
      } else if (r.ap.estado === 'APLICANDO') {
        setConsulta(['La aplicación parcial quedó en curso: puede reanudarla con la misma operación.']);
      } else {
        operacionPendiente.borrar(usuarioId, id); setPendiente(null);
        const res = r.ap.resultado ?? {};
        if (r.ap.estado === 'ERROR') setFase({ f: 'error', error: { clase: 'filas', mensajes: ['No se aplicó ningún cambio.', ...(res.errores ?? []).map((x) => `Fila ${x.fila ?? '?'}: ${x.error ?? ''}`)] } });
        else setFase({ f: 'aplicado', recibo: { aplicacion: r.ap, aplicados: res.aplicados ?? 0, errores: res.errores ?? [], pendientes: res.pendientes ?? 0 } });
        refrescar();
      }
    },
    onError: (e) => setConsulta(clasificarError(e).mensajes),
  });
  const reanudar = () => {
    if (!pendiente) return;
    void enviar({ loteId: id, body: { clave: pendiente.clave, planHuella: pendiente.planHuella, modo: pendiente.modo } });
  };

  const candidatos = useMemo(() => l?.items.filter((i) => i.estado === 'NUEVO' || i.estado === 'EXISTENTE').length ?? 0, [l]);
  if (q.isLoading) return <Cargando />;
  if (!l) return <Vacio texto="Importación no encontrada" />;
  const abierto = ABIERTOS.includes(l.estado) && !l.legado;
  const conteo = (e: string) => l.items.filter((i) => i.estado === e).length;
  const nombre = (i: ItemLote) => i.datos.nombreCompleto ?? i.datos.constancia?.apellidoNombre ?? i.datos.archivo ?? '';
  const puedeConfirmar = abierto && puedeAplicar && vigente && !enCurso && !validando;
  return (
    <div className="space-y-4">
      <Tarjeta sinPadding titulo={`${l.archivoNombre} · ${l.estado}`} acciones={
        <div className="flex flex-wrap gap-2">
          <Boton variante="secundario" onClick={onVolver}>Volver</Boton>
          {abierto && l.estado === 'ANALIZADO' && <Boton variante="secundario" cargando={descartar.isPending} disabled={enCurso} onClick={() => descartar.mutate()}>Descartar</Boton>}
          {abierto && <Boton variante="secundario" cargando={validando} disabled={enCurso || !candidatos} onClick={() => void validar()}><RefreshCw className="h-4 w-4" /> {plan ? 'Revalidar plan' : 'Validar plan'}</Boton>}
          {abierto && puedeAplicar && <Boton disabled={!puedeConfirmar} cargando={fase.f === 'aplicando'} aria-describedby="estado-plan" onClick={() => setConfirmar(true)}>Aplicar importación</Boton>}
        </div>}>
        <div className="flex flex-wrap gap-2 p-3">
          {['NUEVO', 'EXISTENTE', 'CONFLICTO', 'APLICADO', 'DESCARTADO', 'COMPENSADO'].map((e) => <Insignia key={e} color={COLOR_ITEM[e]}>{e.toLowerCase()}: {conteo(e)}</Insignia>)}
        </div>
        <div className="space-y-2 px-3 pb-3" aria-live="polite">
          {error && <Alerta mensajes={error} />}
          {l.legado && <Alerta tipo="info">Lote anterior a SPEC-005 (sin mapeo ni recibos): vuelva a analizar la fuente para aplicarla.</Alerta>}
          {pendiente && fase.f === 'inicial' && (
            <Alerta tipo="info">
              <div className="space-y-2">
                <p>Hay una aplicación iniciada el {new Date(pendiente.creada).toLocaleString('es-AR')} cuyo resultado no se confirmó en esta pantalla.</p>
                <div className="flex flex-wrap gap-2">
                  <Boton variante="secundario" cargando={consultar.isPending} onClick={() => consultar.mutate()}>Consultar resultado</Boton>
                  {consulta?.[0]?.includes('reanudar') && <Boton onClick={reanudar}>Reanudar la misma operación</Boton>}
                </div>
              </div>
            </Alerta>
          )}
          {consulta && <Alerta tipo="info" mensajes={consulta} />}
          <EstadoPlan id="estado-plan" plan={plan} vigente={vigente} errorPlan={errorPlan} validando={validando} abierto={abierto} candidatos={candidatos} />
          <EstadoOperacion candidatos={candidatos} fase={fase} onReintentar={(op) => void enviar(op)} onConsultar={() => consultar.mutate()} consultando={consultar.isPending} />
        </div>
        <Tabla<ItemLote> clave={(i) => i.id} filas={filas.slice((pagina - 1) * 100, pagina * 100)}
          columnas={[
            { titulo: 'Fila', celda: (i) => i.fila },
            { titulo: 'DNI', celda: (i) => i.dni ?? '—' },
            { titulo: 'Nombre', celda: (i) => nombre(i) },
            { titulo: 'Estado', celda: (i) => <Insignia color={COLOR_ITEM[i.estado]}>{i.estado.toLowerCase()}</Insignia> },
            { titulo: 'Plan', celda: (i) => { const f = vigente ? porId.get(i.id) : undefined; return f ? <span className={f.accion === 'ERROR' ? 'text-xs text-red-700' : 'text-xs'}>{f.accion.toLowerCase()}{f.error ? `: ${f.error}` : ''}</span> : null; } },
            { titulo: 'Problemas', celda: (i) => <span className="text-xs text-red-700">{i.problemas.join('; ')}</span> },
            { titulo: '', celda: (i) => abierto && !enCurso && (i.estado === 'CONFLICTO' || i.estado === 'NUEVO' || i.estado === 'EXISTENTE') && (
              <Boton variante="secundario" onClick={() => { setAlta(''); acreditar(''); setEditar(i); setForm({ dni: i.dni ?? '', apellido: i.datos.apellido ?? '', nombre: i.datos.nombre ?? '' }); }}>Revisar</Boton>
            ) },
          ]} />
        {filas.length > 100 && <Paginacion pagina={pagina} porPagina={100} total={filas.length} onCambiar={setPagina} />}
        <Modal abierto={!!editar} titulo={`Revisar fila ${editar?.fila ?? ''}`} onCerrar={() => setEditar(undefined)}>
          <div className="space-y-3">
            <Campo etiqueta="Evidencia de la corrección o del descarte">{(i) => <Input id={i} required maxLength={160} value={evidencia} onChange={(e) => acreditar(e.target.value)} />}</Campo>
            {pendienteFila && <Campo etiqueta={`Alta acreditada · fila ${pendienteFila.fila} · ${pendienteFila.unidad}`}>{(i) => <Input id={i} type="date" value={alta} onChange={(e) => setAlta(e.target.value)} />}</Campo>}
            {editar?.problemas.length ? <Alerta mensajes={editar.problemas} /> : null}
            <Campo etiqueta="DNI">{(i) => <Input id={i} value={form.dni} onChange={(e) => setForm({ ...form, dni: e.target.value })} />}</Campo>
            {l.tipo === 'PLANILLA_MENSUAL' && <>
              <Campo etiqueta="Apellido">{(i) => <Input id={i} value={form.apellido} onChange={(e) => setForm({ ...form, apellido: e.target.value })} />}</Campo>
              <Campo etiqueta="Nombre">{(i) => <Input id={i} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />}</Campo>
            </>}
            <div className="flex justify-between">
              <Boton variante="secundario" disabled={!evidencia.trim()} cargando={corregir.isPending} onClick={() => corregir.mutate({ descartar: true })}>Descartar fila</Boton>
              <Boton disabled={!evidencia.trim()} cargando={corregir.isPending} onClick={() => corregir.mutate(l.tipo === 'PLANILLA_MENSUAL' ? { ...form, filaAlta: pendienteFila?.fila, altaConfirmada: alta || undefined } : { dni: form.dni })}>Guardar corrección</Boton>
            </div>
          </div>
        </Modal>
        {plan && confirmar && <ConfirmarAplicacion plan={plan} onCerrar={() => setConfirmar(false)} onConfirmar={confirmarAplicacion} />}
      </Tarjeta>
      <HistorialAplicaciones loteId={l.id} puedeCompensar={puedeCompensar} />
    </div>
  );
}

function EstadoPlan({ id, plan, vigente, errorPlan, validando, abierto, candidatos }: { id: string; plan: Plan | null; vigente: boolean; errorPlan?: string[]; validando: boolean; abierto: boolean; candidatos: number }) {
  if (!abierto) return <p id={id} className="sr-only">El lote no admite aplicaciones.</p>;
  if (validando) return <p id={id} className="text-sm text-slate-600" role="status">Validando el plan con el servidor…</p>;
  if (errorPlan) return <div id={id}><Alerta mensajes={errorPlan} /></div>;
  if (!plan || !vigente) return <p id={id} className="text-sm text-slate-600">{candidatos ? 'Valide el plan para revisar qué se creará antes de aplicar.' : 'No hay filas listas: corrija o descarte los conflictos.'}</p>;
  const t = plan.totales;
  return (
    <div id={id} className="rounded-lg bg-slate-50 p-3 text-sm ring-1 ring-slate-200" data-plan-lote={plan.lote} data-plan-huella={plan.huella}>
      <p className="font-medium text-slate-800">Plan vigente · huella {corta(plan.huella)} · versión {plan.version}</p>
      {plan.restantes > 0 && <p>Este bloque incluye las primeras {t.filas} filas listas, destacadas al inicio del listado. Quedarán {plan.restantes} para validar en los siguientes bloques.</p>}
      <ul className="mt-1 grid gap-x-6 text-slate-700 sm:grid-cols-2">
        <li>Filas: {t.filas} (crear {t.crear}, sin cambios {t.sinCambios}, omitidas {t.omitidas})</li>
        <li className={t.errores ? 'text-red-700' : ''}>Con error: {t.errores}</li>
        <li>Agentes nuevos: {t.docentesNuevos} · designaciones: {t.designacionesNuevas} · períodos: {t.periodosNuevos}</li>
        <li>Catálogo nuevo: {t.catalogoNuevo} · pendientes de conciliación: {t.pendientes}</li>
        <li>Alcance: {plan.alcance.desde ?? '—'} a {plan.alcance.hasta ?? 'abierto'}</li>
      </ul>
      {plan.mesesCerrados.length > 0 && <p className="mt-1 text-amber-700">Meses cerrados afectados: {plan.mesesCerrados.join(', ')}</p>}
      {plan.resumenesMensuales && <p className="mt-1 text-slate-500">{plan.resumenesMensuales}</p>}
    </div>
  );
}

function EstadoOperacion({ candidatos, fase, onReintentar, onConsultar, consultando }: { candidatos: number; fase: Fase; onReintentar: (op: Intencion) => void; onConsultar: () => void; consultando: boolean }) {
  const [espera, setEspera] = useState(0);
  const reintentarEn = fase.f === 'reintentable' ? fase.error.reintentarEn ?? 0 : 0;
  useEffect(() => {
    if (!reintentarEn) return;
    setEspera(reintentarEn);
    const t = setInterval(() => setEspera((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [fase, reintentarEn]);
  switch (fase.f) {
    case 'aplicando': return <Alerta tipo="info"><span role="status" aria-busy="true">Aplicando la importación… no cierre esta pantalla.</span></Alerta>;
    case 'incierto': return (
      <Alerta tipo="error">
        <div className="space-y-2" data-estado="incierto">
          <p className="font-medium">Resultado incierto</p>
          {fase.mensajes.map((m) => <p key={m}>{m}</p>)}
          <p>Reintentar reenvía la misma operación (misma clave y huella): si ya se registró, el servidor devuelve el recibo original sin repetir cambios.</p>
          <div className="flex flex-wrap gap-2">
            <Boton onClick={() => onReintentar(fase.op)}>Reintentar la misma operación</Boton>
            <Boton variante="secundario" cargando={consultando} onClick={onConsultar}>Consultar resultado</Boton>
          </div>
        </div>
      </Alerta>);
    case 'reintentable': return (
      <Alerta tipo="error">
        <div className="space-y-2" data-estado="reintentable">
          {fase.error.mensajes.map((m) => <p key={m}>{m}</p>)}
          <Boton disabled={espera > 0} onClick={() => onReintentar(fase.op)}>{espera > 0 ? `Reintentar en ${espera} s` : 'Reintentar la misma operación'}</Boton>
        </div>
      </Alerta>);
    case 'revalidar': return <Alerta tipo="error" mensajes={[...fase.mensajes, 'No se aplicó ningún cambio. Revalide el plan y vuelva a confirmar.']} />;
    case 'error': return <Alerta tipo="error" mensajes={fase.error.mensajes} />;
    case 'aplicado': {
      const r = fase.recibo, ap = r.aplicacion;
      const parcial = ap.estado === 'PARCIAL';
      return (
        <Alerta tipo={parcial ? (r.errores.length ? 'error' : 'info') : 'exito'}>
          <div data-estado={parcial ? 'parcial' : 'aplicado'} data-aplicacion={ap.id}>
            <p className="font-medium">{parcial ? 'Aplicación PARCIAL confirmada por el servidor' : 'Aplicación confirmada por el servidor'}</p>
            {candidatos > 0 && <p>Use «Validar plan» para revisar el siguiente bloque antes de confirmarlo.</p>}
            <p>Recibo {ap.id.slice(0, 8)} · modo {ap.modo.toLowerCase()} · {r.aplicados} fila(s) aplicadas · {r.pendientes} pendiente(s){ap.resultado?.omitidos ? ` · ${ap.resultado.omitidos} omitida(s)` : ''}</p>
            {r.errores.length > 0 && <ul className="mt-1 list-disc pl-5">{r.errores.map((x, i) => <li key={i}>Fila {x.fila ?? '?'}: {x.error}</li>)}</ul>}
          </div>
        </Alerta>);
    }
    default: return null;
  }
}

function ConfirmarAplicacion({ plan, onCerrar, onConfirmar }: { plan: Plan; onCerrar: () => void; onConfirmar: (modo: ModoAplicacion, motivo: string, autorizacion: string) => void }) {
  const [modo, setModo] = useState<ModoAplicacion>(plan.restantes > 0 ? 'PARCIAL' : 'ATOMICO');
  const [motivo, setMotivo] = useState('');
  const [autorizacion, setAutorizacion] = useState('');
  const t = plan.totales;
  const faltaMotivo = modo === 'PARCIAL' && motivo.trim().length < 5;
  const faltaAutorizacion = plan.requiereAutorizacion && autorizacion.trim().length < 5;
  return (
    <Modal abierto titulo="Confirmar aplicación de la importación" onCerrar={onCerrar} ancho="max-w-xl">
      <div className="space-y-3 text-sm">
        <p>Se aplicará el plan validado (huella {corta(plan.huella)}): {t.crear} fila(s) con altas, {t.docentesNuevos} agente(s) nuevo(s), {t.designacionesNuevas} designación(es) y {t.periodosNuevos} período(s). {t.omitidas} fila(s) ya aplicadas en otro lote se omiten.</p>
        {t.errores > 0 && <Alerta mensajes={[`${t.errores} fila(s) con error. En modo atómico no se aplicará nada y esas filas pasarán a conciliación; en modo parcial se aplican las demás con recibo por fila.`]} />}
        {plan.mesesCerrados.length > 0 && <Alerta mensajes={[`Afecta meses cerrados (${plan.mesesCerrados.join(', ')}): el guard de cierre rechazará esas filas.`]} />}
        {plan.restantes > 0 && <Alerta tipo="info">Se procesarán solo las {t.filas} filas de este bloque. Las {plan.restantes} restantes requieren otra validación y confirmación.</Alerta>}
        <Campo etiqueta="Modo">{(i) => (
          <Select id={i} value={modo} onChange={(e) => setModo(e.target.value as ModoAplicacion)}>
            <option value="ATOMICO" disabled={plan.restantes > 0}>Atómico: todo o nada</option>
            <option value="PARCIAL">Parcial autorizado: fila por fila, con recibo</option>
          </Select>)}</Campo>
        {modo === 'PARCIAL' && <Campo etiqueta="Motivo de la autorización del modo parcial" error={faltaMotivo ? 'Obligatorio (mínimo 5 caracteres)' : undefined}>{(i) => <Textarea id={i} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>}
        {plan.requiereAutorizacion && <Campo etiqueta={`Autorización acreditada (fuente de ${plan.periodoFuente})`} error={faltaAutorizacion ? 'Obligatoria para aplicar una fuente de un año anterior' : undefined}>{(i) => <Input id={i} maxLength={500} value={autorizacion} onChange={(e) => setAutorizacion(e.target.value)} />}</Campo>}
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton disabled={faltaMotivo || faltaAutorizacion} onClick={() => onConfirmar(modo, motivo, autorizacion)}>Confirmar aplicación</Boton>
        </div>
      </div>
    </Modal>
  );
}

function HistorialAplicaciones({ loteId, puedeCompensar }: { loteId: string; puedeCompensar: boolean }) {
  const q = useQuery({ queryKey: ['secretaria', 'importacion', loteId, 'aplicaciones'], queryFn: () => importaciones.aplicaciones(loteId) });
  const [verCambios, setVerCambios] = useState<Aplicacion>();
  const [compensar, setCompensar] = useState<Aplicacion>();
  const lista = q.data ?? [];
  const compensadas = new Set(lista.filter((x) => x.compensaId).map((x) => x.compensaId));
  return (
    <Tarjeta sinPadding titulo="Historial de aplicaciones y compensaciones">
      {q.isLoading ? <Cargando /> : (
        <Tabla<Aplicacion> clave={(x) => x.id} filas={lista} vacio="Sin aplicaciones registradas"
          columnas={[
            { titulo: 'Inicio', celda: (x) => hora(x.inicio) },
            { titulo: 'Operación', celda: (x) => <span data-historial={x.id}>{x.tipo === 'APLICACION' ? 'Aplicación' : 'Compensación'} · {x.modo.toLowerCase()}</span> },
            { titulo: 'Estado', celda: (x) => x.estado },
            { titulo: 'Resultado', celda: (x) => x.tipo === 'APLICACION'
              ? `${x.resultado?.aplicados ?? 0} aplicadas · ${x.resultado?.omitidos ?? 0} omitidas · ${x.resultado?.errores?.length ?? 0} con error · ${x.resultado?.pendientes ?? 0} pendientes`
              : `${x.resultado?.eliminados ?? 0} eliminados · ${x.resultado?.conservados ?? 0} conservados` },
            { titulo: 'Cambios', celda: (x) => x._count?.cambios ?? 0 },
            { titulo: 'Motivo', celda: (x) => <span className="text-xs">{x.motivo ?? ''}</span> },
            { titulo: '', celda: (x) => (
              <div className="flex gap-2">
                <Boton variante="secundario" onClick={() => setVerCambios(x)}>Cambios</Boton>
                {puedeCompensar && x.tipo === 'APLICACION' && ['APLICADO', 'PARCIAL'].includes(x.estado) && !x.compensacion && !compensadas.has(x.id) &&
                  <Boton variante="peligro" onClick={() => setCompensar(x)}>Compensar</Boton>}
                {(x.compensacion || compensadas.has(x.id)) && <Insignia color={COLOR_ITEM.COMPENSADO}>compensada</Insignia>}
              </div>) },
          ]} />
      )}
      {verCambios && <CambiosAplicacion aplicacion={verCambios} onCerrar={() => setVerCambios(undefined)} />}
      {compensar && <CompensarAplicacion aplicacion={compensar} onCerrar={() => setCompensar(undefined)} />}
    </Tarjeta>
  );
}

function CambiosAplicacion({ aplicacion, onCerrar }: { aplicacion: Aplicacion; onCerrar: () => void }) {
  const [pagina, setPagina] = useState(1);
  const q = useQuery({ queryKey: ['secretaria', 'importacion', 'cambios', aplicacion.id, pagina], queryFn: () => importaciones.cambios(aplicacion.id, pagina) });
  return (
    <Modal abierto titulo={`Cambios de la ${aplicacion.tipo === 'APLICACION' ? 'aplicación' : 'compensación'} ${aplicacion.id.slice(0, 8)}`} onCerrar={onCerrar} ancho="max-w-3xl">
      {q.isLoading ? <Cargando /> : q.error ? <Alerta mensajes={clasificarError(q.error).mensajes} /> : (
        <div className="space-y-2">
          <Tabla clave={(c) => c.id} filas={q.data?.items ?? []} vacio="Sin cambios"
            columnas={[
              { titulo: 'Fila', celda: (c) => c.item?.fila ?? '—' },
              { titulo: 'Entidad', celda: (c) => c.entidad },
              { titulo: 'Operación', celda: (c) => c.operacion },
              { titulo: 'Detalle', celda: (c) => <span className="text-xs">{c.mensaje ?? ''}</span> },
            ]} />
          <Paginacion pagina={pagina} porPagina={100} total={q.data?.total ?? 0} onCambiar={setPagina} />
        </div>
      )}
    </Modal>
  );
}

/** Compensación (IMP-010): vista previa propia, motivo obligatorio, clave idempotente propia y confirmación separada. */
function CompensarAplicacion({ aplicacion, onCerrar }: { aplicacion: Aplicacion; onCerrar: () => void }) {
  const qc = useQueryClient();
  const vista = useQuery({ queryKey: ['secretaria', 'importacion', 'compensacion', aplicacion.id], queryFn: () => importaciones.compensacionPrevia(aplicacion.id), staleTime: 0, gcTime: 0 });
  const [motivo, setMotivo] = useState('');
  const [op, setOp] = useState<{ clave: string; huella: string; motivo: string }>();
  const [estado, setEstado] = useState<{ error?: ErrorOperacion; recibo?: ReciboCompensacion }>({});
  const enviando = useRef(false);
  const comp = useMutation({
    mutationFn: (body: { clave: string; huella: string; motivo: string }) => importaciones.compensar(aplicacion.id, body),
    onSuccess: (r) => { setEstado({ recibo: r }); qc.invalidateQueries({ queryKey: ['secretaria'] }); },
    onError: (e) => {
      const err = clasificarError(e);
      setEstado({ error: err });
      // Solo un resultado incierto o un límite conservan la clave; un rechazo definitivo exige revisar la vista previa.
      if (err.clase !== 'incierto' && err.clase !== 'limite') { setOp(undefined); void vista.refetch(); }
    },
    onSettled: () => { enviando.current = false; },
  });
  const enviar = (body: { clave: string; huella: string; motivo: string }) => {
    if (enviando.current) return;
    enviando.current = true;
    setEstado({});
    comp.mutate(body);
  };
  const v = vista.data;
  const bloqueada = !v || v.conflictos > 0 || !!v.compensada;
  return (
    <Modal abierto titulo={`Compensar la aplicación ${aplicacion.id.slice(0, 8)}`} onCerrar={onCerrar} ancho="max-w-3xl">
      <div className="space-y-3 text-sm">
        {vista.isLoading ? <Cargando /> : vista.error ? <Alerta mensajes={clasificarError(vista.error).mensajes} /> : v && (
          <>
            {v.compensada && <Alerta tipo="info">Esta aplicación ya fue compensada ({hora(v.compensada.fin)}).</Alerta>}
            <p>Se eliminarán {v.totales.eliminar} registro(s) creados por la importación y se conservarán {v.totales.conservar} de catálogo. Huella de la vista previa {corta(v.huella)}.</p>
            {v.conflictos > 0 && <Alerta mensajes={[`${v.conflictos} registro(s) bloquean la compensación (cambios posteriores, dependencias o meses cerrados). No se sobrescribe: requiere rectificación manual acreditada.`]} />}
            <Tabla clave={(e) => `${e.entidad}:${e.entidadId}`} filas={v.entidades} vacio="Sin entidades"
              columnas={[
                { titulo: 'Entidad', celda: (e) => e.entidad },
                { titulo: 'Acción', celda: (e) => e.accion.toLowerCase() },
                { titulo: 'Detalle', celda: (e) => <span className={e.conflicto ? 'text-xs text-red-700' : 'text-xs'}>{e.conflicto ?? e.motivo ?? ''}</span> },
              ]} />
          </>
        )}
        {estado.recibo && <Alerta tipo="exito"><span data-estado="compensado" data-compensacion={estado.recibo.compensacion.id}>Compensación confirmada por el servidor · recibo {estado.recibo.compensacion.id.slice(0, 8)} · {estado.recibo.compensacion.resultado?.eliminados ?? 0} eliminados.</span></Alerta>}
        {estado.error && <Alerta mensajes={estado.error.mensajes} />}
        {!estado.recibo && !bloqueada && (
          <>
            <Campo etiqueta="Motivo de la compensación (obligatorio)">{(i) => <Textarea id={i} maxLength={500} value={motivo} disabled={!!op} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
            <div className="flex justify-end gap-2">
              <Boton variante="secundario" onClick={onCerrar}>Cerrar</Boton>
              {op ? <Boton variante="peligro" cargando={comp.isPending} onClick={() => enviar(op)}>Reintentar la misma compensación</Boton> : (
                <Boton variante="peligro" cargando={comp.isPending} disabled={motivo.trim().length < 3}
                  onClick={() => { if (enviando.current || op) return; const nueva = { clave: nuevaClave(), huella: v!.huella, motivo: motivo.trim() }; setOp(nueva); enviar(nueva); }}>Confirmar compensación</Boton>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
