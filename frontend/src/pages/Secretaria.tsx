import { Acreditaciones } from './Acreditaciones';
import Conciliacion from './Conciliacion';
import Cierres from './Cierres';
import { TramosMensuales } from './Tramos';
import { DocumentosOficiales } from './DocumentosOficiales';
import { Importacion } from './Importaciones';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { api, descargar, mensajesError } from '@/services/api';
import { useAuth } from '@/hooks/useAuth';
import { P, permisosDocumentales } from '@/utils/permisos';
import { Alerta, Boton, Campo, Cargando, Encabezado, Input, Insignia, Modal, Select, Tabla, Tarjeta } from '@/components/ui';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const fecha = (s?: string | null) => (s ? new Date(s).toLocaleDateString('es-AR', { timeZone: 'UTC' }) : '');

type Pestana = 'tablero' | 'acreditaciones' | 'documentos' | 'actas' | 'cierres' | 'importacion' | 'conciliacion' | 'estructura';

export default function Secretaria() {
  const { puede } = useAuth();
  const pestanas: { id: Pestana; texto: string; ver: boolean }[] = [
    { id: 'tablero', texto: 'Trámites', ver: puede(P.LICENCIAS_REVISAR, P.LICENCIAS_VER_TODAS) },
    { id: 'documentos', texto: 'IL-01 / IL-02 y planillas', ver: puede(P.REPORTES_VER) },
    { id: 'acreditaciones', texto:'Acreditaciones', ver:puede(...permisosDocumentales) },
    { id: 'actas', texto: 'Actas de inasistencia', ver: puede(P.ASISTENCIA_VER, P.ASISTENCIA_REGISTRAR) },
    { id: 'cierres', texto: 'Cierre mensual', ver: puede(P.CIERRES_VER, P.CIERRES_CERRAR, P.CIERRES_REABRIR) },
    { id: 'importacion', texto: 'Importación', ver: puede(P.DOCENTES_GESTIONAR) },
    { id: 'conciliacion', texto: 'Conciliación', ver: puede(P.DOCENTES_GESTIONAR) },
    { id: 'estructura', texto: 'Sedes, carreras y calendario', ver: puede(P.CARGOS_GESTIONAR, P.INSTITUCION_GESTIONAR) },
  ];
  const visibles = pestanas.filter((p) => p.ver);
  const [sel, setSel] = useState<Pestana>(visibles[0]?.id ?? 'tablero');
  return (
    <>
      <Encabezado titulo="Secretaría" subtitulo="Documentación oficial del IES: informes mensuales, planillas, actas e importación" />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {visibles.map((p) => (
          <button key={p.id} role="tab" aria-selected={sel === p.id} onClick={() => setSel(p.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${sel === p.id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {p.texto}
          </button>
        ))}
      </div>
      {sel === 'tablero' && <TableroTramites />}
      {sel === 'documentos' && <Documentos />}
      {sel === 'acreditaciones' && <Acreditaciones />}
      {sel === 'actas' && <Actas />}
      {sel === 'cierres' && <Cierres />}
      {sel === 'importacion' && <Importacion />}
      {sel === 'conciliacion' && <Conciliacion />}
      {sel === 'estructura' && <EstructuraIES />}
    </>
  );
}

// ───────── Tablero ─────────

interface ItemTablero { id: string; numero: string; estado: string; docente: string; desde: string; hasta: string; detalle?: string }
const GRUPOS: { clave: string; titulo: string; color: string }[] = [
  { clave: 'FALTA_RM', titulo: 'Falta RM (sin SR-01)', color: 'bg-red-50 text-red-700 ring-red-300' },
  { clave: 'DOCUMENTACION_INCOMPLETA', titulo: 'Documentación incompleta', color: 'bg-amber-50 text-amber-700 ring-amber-300' },
  { clave: 'FUERA_DE_TERMINO', titulo: 'Fuera de término', color: 'bg-orange-50 text-orange-700 ring-orange-300' },
  { clave: 'CONTINUA', titulo: 'Continúan', color: 'bg-sky-50 text-sky-700 ring-sky-300' },
  { clave: 'RESERVADO', titulo: 'Con reserva', color: 'bg-slate-100 text-slate-700 ring-slate-300' },
];

function TableroTramites() {
  const q = useQuery({ queryKey: ['secretaria', 'tablero'], queryFn: async () => (await api.get<Record<string, ItemTablero[]> & { actasSinEnviar: number }>('/secretaria/tablero')).data });
  if (q.isLoading) return <Cargando />;
  if (q.error) return <Alerta mensajes={mensajesError(q.error)} />;
  const d = q.data!;
  return (
    <div className="space-y-4">
      {d.actasSinEnviar > 0 && <Alerta tipo="info">Hay {d.actasSinEnviar} acta(s) de inasistencia sin enviar por correo.</Alerta>}
      {GRUPOS.map((g) => (
        <Tarjeta key={g.clave} sinPadding titulo={<span className="flex items-center gap-2">{g.titulo} <Insignia color={g.color}>{d[g.clave]?.length ?? 0}</Insignia></span>}>
          <Tabla<ItemTablero> clave={(f) => f.id} filas={d[g.clave] ?? []} vacio="Sin trámites"
            columnas={[
              { titulo: 'Solicitud', celda: (f) => <Link className="font-medium text-indigo-700 hover:underline" to={`/solicitudes/${f.id}`}>{f.numero}</Link> },
              { titulo: 'Docente', celda: (f) => f.docente },
              { titulo: 'Período', celda: (f) => `${fecha(f.desde)} – ${fecha(f.hasta)}` },
              { titulo: 'Estado', celda: (f) => f.estado },
              { titulo: 'Detalle', celda: (f) => <span className="text-xs text-slate-600">{f.detalle}</span> },
            ]} />
        </Tarjeta>
      ))}
    </div>
  );
}

// ───────── Documentos ─────────


function Documentos() {
  const hoy = new Date();
  const [anio, setAnio] = useState(String(hoy.getFullYear()));
  const [mes, setMes] = useState(String(hoy.getMonth() + 1));
  const [planilla, setPlanilla] = useState<'il1' | 'il2'>('il1');
  const [error, setError] = useState<string[]>();
  const [bajando, setBajando] = useState<string>();
  const params = { anio, mes };
  const bajar = async (clave: string, url: string, nombre: string) => {
    setBajando(clave); setError(undefined);
    try { await descargar(`${url}?${new URLSearchParams(params)}`, nombre); } catch (e) { setError(mensajesError(e)); } finally { setBajando(undefined); }
  };
  const mm = mes.padStart(2, '0');
  return (
    <div className="space-y-4">
      <Tarjeta>
        <div className="flex flex-wrap items-end gap-3">
          <Campo etiqueta="Mes">{(id) => <Select id={id} value={mes} onChange={(e) => setMes(e.target.value)}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>}</Campo>
          <Campo etiqueta="Año">{(id) => <Input id={id} type="number" className="w-24" value={anio} onChange={(e) => setAnio(e.target.value)} />}</Campo>
          <Campo etiqueta="Informe">{(id) => (
            <Select id={id} value={planilla} onChange={(e) => setPlanilla(e.target.value as 'il1' | 'il2')}>
              <option value="il1">IL-01 · Enfermedad</option><option value="il2">IL-02 · Licencias, permisos, inasistencias y sanciones</option>
            </Select>
          )}</Campo>
          <Boton variante="secundario" cargando={bajando === 'il'} onClick={() => bajar('il', `/secretaria/documentos/il/${planilla}/pdf`, `${planilla.toUpperCase()}-${anio}-${mm}-BORRADOR.pdf`)}><FileText className="h-4 w-4" /> Borrador del {planilla === 'il1' ? 'IL-01' : 'IL-02'} (PDF)</Boton>
          <Boton variante="secundario" cargando={bajando === 'pm'} onClick={() => bajar('pm', '/secretaria/documentos/planilla-mensual', `planilla-mensual-${anio}-${mm}.xlsx`)}><FileSpreadsheet className="h-4 w-4" /> Planilla mensual (Excel)</Boton>
        </div>
        {error && <div className="mt-3"><Alerta mensajes={error} /></div>}
      </Tarjeta>
      <TramosMensuales key={anio+'-'+mes} anio={anio} mes={mes}/>
      <DocumentosOficiales key={[anio,mes,planilla].join('-')} anio={anio} mes={mes} planilla={planilla} />
    </div>
  );
}

// ───────── Actas ─────────

interface Acta { id: string; generadaEn: string; fechas: string[]; enviadaEn: string | null; enviadaA: string | null; docente: { id: string; apellido: string; nombre: string; email: string | null } }

function Actas() {
  const { puede } = useAuth();
  const qc = useQueryClient();
  const [pendientes, setPendientes] = useState(true);
  const [envio, setEnvio] = useState<Acta>();
  const [mail, setMail] = useState('');
  const [error, setError] = useState<string[]>();
  const q = useQuery({ queryKey: ['secretaria', 'actas', pendientes], queryFn: async () => (await api.get<Acta[]>('/secretaria/actas', { params: { pendientes } })).data });
  const generar = useMutation({ mutationFn: async () => (await api.post<unknown[]>('/secretaria/actas/generar', {})).data, onSuccess: () => qc.invalidateQueries({ queryKey: ['secretaria'] }), onError: (e) => setError(mensajesError(e)) });
  const enviar = useMutation({
    mutationFn: async () => api.post(`/secretaria/actas/${envio!.id}/envio`, { enviadaA: mail }),
    onSuccess: () => { setEnvio(undefined); qc.invalidateQueries({ queryKey: ['secretaria'] }); }, onError: (e) => setError(mensajesError(e)),
  });
  const registra = puede(P.ASISTENCIA_REGISTRAR);
  return (
    <Tarjeta sinPadding titulo="Actas de inasistencia" acciones={
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={pendientes} onChange={(e) => setPendientes(e.target.checked)} /> Solo sin enviar</label>
        {registra && <Boton variante="secundario" cargando={generar.isPending} onClick={() => generar.mutate()}>Generar vencidas</Boton>}
      </div>}>
      {error && <div className="p-3"><Alerta mensajes={error} /></div>}
      {generar.data && <div className="p-3"><Alerta tipo="exito">{generar.data.length} acta(s) nueva(s).</Alerta></div>}
      {q.isLoading ? <Cargando /> : (
        <Tabla<Acta> clave={(a) => a.id} filas={q.data ?? []} vacio="No hay actas"
          columnas={[
            { titulo: 'Docente', celda: (a) => `${a.docente.apellido}, ${a.docente.nombre}` },
            { titulo: 'Inasistencias', celda: (a) => a.fechas.map(fecha).join(', ') },
            { titulo: 'Generada', celda: (a) => fecha(a.generadaEn) },
            { titulo: 'Envío', celda: (a) => (a.enviadaEn ? `${fecha(a.enviadaEn)} · ${a.enviadaA}` : <Insignia color="bg-amber-50 text-amber-700 ring-amber-300">Pendiente</Insignia>) },
            { titulo: '', celda: (a) => (
              <div className="flex gap-2">
                <Boton variante="secundario" onClick={() => descargar(`/secretaria/actas/${a.id}/pdf`, `acta-${a.docente.apellido}.pdf`).catch((e) => setError(mensajesError(e)))}><Download className="h-4 w-4" /></Boton>
                {registra && !a.enviadaEn && <Boton variante="secundario" onClick={() => { setEnvio(a); setMail(a.docente.email ?? ''); }}>Registrar envío</Boton>}
              </div>
            ) },
          ]} />
      )}
      <Modal abierto={!!envio} titulo="Registrar envío por correo" onCerrar={() => setEnvio(undefined)}>
        <Campo etiqueta="Enviada a">{(id) => <Input id={id} type="email" value={mail} onChange={(e) => setMail(e.target.value)} />}</Campo>
        <div className="mt-4 flex justify-end"><Boton cargando={enviar.isPending} disabled={!mail} onClick={() => enviar.mutate()}>Registrar</Boton></div>
      </Modal>
    </Tarjeta>
  );
}

// ───────── Importación ─────────

// ───────── Estructura del IES ─────────

interface Sede { id: string; nombre: string; localidad: string | null; principal: boolean; activa: boolean }
interface Carrera { id: string; sigla: string; nombre: string; activa: boolean; sede: { id: string; nombre: string } | null }
interface Calendario { anio: number; meses: { mes: number; diasClase: number; diasOtrasObligaciones: number }[]; noLaborables: { id: string; fecha: string; fechaHasta: string | null; descripcion: string; tipo: string }[] }

function EstructuraIES() {
  const { puede } = useAuth();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Sedes editable={puede(P.CARGOS_GESTIONAR)} />
      <Carreras editable={puede(P.CARGOS_GESTIONAR)} />
      <div className="lg:col-span-2"><CalendarioEscolar editable={puede(P.INSTITUCION_GESTIONAR)} /></div>
    </div>
  );
}

function FormularioFila({ children, onGuardar, cargando, error }: { children: ReactNode; onGuardar: () => void; cargando: boolean; error?: string[] }) {
  return (
    <form className="space-y-2 border-t border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); onGuardar(); }}>
      <div className="flex flex-wrap items-end gap-2">{children}<Boton type="submit" cargando={cargando}>Agregar</Boton></div>
      {error && <Alerta mensajes={error} />}
    </form>
  );
}

function Sedes({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ nombre: '', localidad: '' });
  const [error, setError] = useState<string[]>();
  const q = useQuery({ queryKey: ['secretaria', 'sedes'], queryFn: async () => (await api.get<Sede[]>('/secretaria/sedes')).data });
  const crear = useMutation({
    mutationFn: async () => api.post('/secretaria/sedes', { nombre: f.nombre, localidad: f.localidad || undefined, principal: !q.data?.length }),
    onSuccess: () => { setF({ nombre: '', localidad: '' }); setError(undefined); qc.invalidateQueries({ queryKey: ['secretaria', 'sedes'] }); }, onError: (e) => setError(mensajesError(e)),
  });
  return (
    <Tarjeta sinPadding titulo="Sedes y anexos">
      <Tabla<Sede> clave={(s) => s.id} filas={q.data ?? []} vacio="Sin sedes cargadas"
        columnas={[{ titulo: 'Nombre', celda: (s) => <>{s.nombre} {s.principal && <Insignia>principal</Insignia>}</> }, { titulo: 'Localidad', celda: (s) => s.localidad }]} />
      {editable && (
        <FormularioFila onGuardar={() => crear.mutate()} cargando={crear.isPending} error={error}>
          <Input placeholder="Nombre" aria-label="Nombre de la sede" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
          <Input placeholder="Localidad" aria-label="Localidad" value={f.localidad} onChange={(e) => setF({ ...f, localidad: e.target.value })} />
        </FormularioFila>
      )}
    </Tarjeta>
  );
}

function Carreras({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ sigla: '', nombre: '', sedeId: '' });
  const [error, setError] = useState<string[]>();
  const q = useQuery({ queryKey: ['secretaria', 'carreras'], queryFn: async () => (await api.get<Carrera[]>('/secretaria/carreras')).data });
  const sedes = useQuery({ queryKey: ['secretaria', 'sedes'], queryFn: async () => (await api.get<Sede[]>('/secretaria/sedes')).data });
  const crear = useMutation({
    mutationFn: async () => api.post('/secretaria/carreras', { sigla: f.sigla, nombre: f.nombre, sedeId: f.sedeId || undefined }),
    onSuccess: () => { setF({ sigla: '', nombre: '', sedeId: '' }); setError(undefined); qc.invalidateQueries({ queryKey: ['secretaria', 'carreras'] }); }, onError: (e) => setError(mensajesError(e)),
  });
  return (
    <Tarjeta sinPadding titulo="Carreras (siglas de la planilla mensual)">
      <Tabla<Carrera> clave={(c) => c.id} filas={q.data ?? []} vacio="Sin carreras cargadas"
        columnas={[{ titulo: 'Sigla', celda: (c) => <strong>{c.sigla}</strong> }, { titulo: 'Carrera', celda: (c) => c.nombre }, { titulo: 'Sede', celda: (c) => c.sede?.nombre }]} />
      {editable && (
        <FormularioFila onGuardar={() => crear.mutate()} cargando={crear.isPending} error={error}>
          <Input className="w-24" placeholder="Sigla" aria-label="Sigla" value={f.sigla} onChange={(e) => setF({ ...f, sigla: e.target.value })} />
          <Input placeholder="Nombre de la carrera" aria-label="Nombre de la carrera" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
          <Select aria-label="Sede" value={f.sedeId} onChange={(e) => setF({ ...f, sedeId: e.target.value })}>
            <option value="">Sede…</option>{sedes.data?.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </Select>
        </FormularioFila>
      )}
    </Tarjeta>
  );
}

function CalendarioEscolar({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [edicion, setEdicion] = useState<Record<number, { cl: string; oc: string }>>({});
  const [nl, setNl] = useState({ fecha: '', fechaHasta: '', descripcion: '', tipo: 'ASUETO' });
  const [error, setError] = useState<string[]>();
  const q = useQuery({ queryKey: ['secretaria', 'calendario', anio], queryFn: async () => (await api.get<Calendario>('/secretaria/calendario', { params: { anio } })).data });
  const valor = (mes: number) => {
    const m = q.data?.meses.find((x) => x.mes === mes);
    return edicion[mes] ?? { cl: m ? String(m.diasClase) : '', oc: m ? String(m.diasOtrasObligaciones) : '' };
  };
  const guardar = useMutation({
    mutationFn: async () => api.put('/secretaria/calendario', {
      anio, meses: Array.from({ length: 11 }, (_, i) => i + 2).filter((m) => valor(m).cl !== '').map((m) => ({ mes: m, diasClase: Number(valor(m).cl), diasOtrasObligaciones: Number(valor(m).oc || 0) })),
    }),
    onSuccess: () => { setEdicion({}); setError(undefined); qc.invalidateQueries({ queryKey: ['secretaria', 'calendario'] }); }, onError: (e) => setError(mensajesError(e)),
  });
  const agregar = useMutation({
    mutationFn: async () => api.post('/secretaria/no-laborables', { ...nl, fechaHasta: nl.fechaHasta || undefined }),
    onSuccess: () => { setNl({ fecha: '', fechaHasta: '', descripcion: '', tipo: 'ASUETO' }); setError(undefined); qc.invalidateQueries({ queryKey: ['secretaria', 'calendario'] }); }, onError: (e) => setError(mensajesError(e)),
  });
  return (
    <Tarjeta titulo="Calendario escolar" acciones={<Input type="number" aria-label="Año" className="w-24" value={anio} onChange={(e) => setAnio(Number(e.target.value))} />}>
      {q.isLoading ? <Cargando /> : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Días de clase (CL) y de otras obligaciones (OC) de cada mes: alimentan la planilla personal anual y la mensual.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 11 }, (_, i) => i + 2).map((m) => (
              <div key={m} className="rounded border border-slate-200 p-2">
                <p className="text-xs font-semibold text-slate-600">{MESES[m - 1]}</p>
                <div className="mt-1 flex gap-1">
                  <Input aria-label={`Días de clase de ${MESES[m - 1]}`} placeholder="CL" className="py-1 text-xs" disabled={!editable} value={valor(m).cl} onChange={(e) => setEdicion({ ...edicion, [m]: { ...valor(m), cl: e.target.value } })} />
                  <Input aria-label={`Otras obligaciones de ${MESES[m - 1]}`} placeholder="OC" className="py-1 text-xs" disabled={!editable} value={valor(m).oc} onChange={(e) => setEdicion({ ...edicion, [m]: { ...valor(m), oc: e.target.value } })} />
                </div>
              </div>
            ))}
          </div>
          {editable && <Boton cargando={guardar.isPending} onClick={() => guardar.mutate()}>Guardar calendario</Boton>}
          <div>
            <p className="mb-1 text-sm font-semibold text-slate-700">Feriados, asuetos y recesos</p>
            <ul className="text-sm text-slate-600">
              {q.data?.noLaborables.map((x) => <li key={x.id}>{fecha(x.fecha)}{x.fechaHasta ? ` al ${fecha(x.fechaHasta)}` : ''} · {x.descripcion} ({x.tipo.toLowerCase()})</li>)}
              {!q.data?.noLaborables.length && <li>Sin días no laborables cargados.</li>}
            </ul>
          </div>
          {editable && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); agregar.mutate(); }}>
              <Input type="date" aria-label="Fecha" value={nl.fecha} onChange={(e) => setNl({ ...nl, fecha: e.target.value })} />
              <Input type="date" aria-label="Hasta (opcional)" value={nl.fechaHasta} onChange={(e) => setNl({ ...nl, fechaHasta: e.target.value })} />
              <Input placeholder="Motivo" aria-label="Motivo" value={nl.descripcion} onChange={(e) => setNl({ ...nl, descripcion: e.target.value })} />
              <Select aria-label="Tipo" value={nl.tipo} onChange={(e) => setNl({ ...nl, tipo: e.target.value })}>
                <option value="FERIADO">Feriado</option><option value="ASUETO">Asueto</option><option value="RECESO">Receso</option>
              </Select>
              <Boton type="submit" variante="secundario" cargando={agregar.isPending}>Agregar</Boton>
            </form>
          )}
          {error && <Alerta mensajes={error} />}
        </div>
      )}
    </Tarjeta>
  );
}
