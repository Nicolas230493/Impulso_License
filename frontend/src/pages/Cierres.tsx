import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, LockOpen, RotateCcw } from 'lucide-react';
import { api, mensajesError } from '@/services/api';
import { useAuth } from '@/hooks/useAuth';
import { P } from '@/utils/permisos';
import { Alerta, Boton, Campo, Cargando, Input, Insignia, Modal, Select, Tabla, Tarjeta, Textarea } from '@/components/ui';

/** SPEC-003 · Cierre mensual: tablero, preflight, cierre, reapertura, recierre, historial y diferencias. */
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const COLOR: Record<string, string> = {
  ABIERTO: 'bg-slate-100 text-slate-700 ring-slate-300',
  CERRADO: 'bg-emerald-50 text-emerald-700 ring-emerald-300',
  REABIERTO: 'bg-amber-50 text-amber-700 ring-amber-300',
};
const fechaHora = (s: string) => new Date(s).toLocaleString('es-AR');

interface Mes { id: string | null; anio: number; mes: number; periodo: string; estado: string; revision: number; version: number; materializado: boolean }
interface Hallazgo { codigo: string; mensaje: string; cantidad: number }
interface LicenciaResumen { id: string; numero: string; estado: string; motivoCodigo: string | null; desde: string; hasta: string; diasEnMes: number; mesInicioIL: boolean }
interface Resumen { obligaciones: Record<string, number | boolean | null>; licencias: LicenciaResumen[] }
interface Preflight { periodo: string; estado: string; version: number; revision: number; bloqueantes: Hallazgo[]; advertencias: Hallazgo[]; resumen: Resumen }
interface Evento { id: string; version: number; desde: string; hacia: string; revision: number; motivo: string; instrumento: string | null; fecha: string }
interface Revision { id: string; revision: number; motivo: string; huella: string; fecha: string; resumen: Resumen; diferencias: Diferencias | null }
interface Diferencias { obligaciones: Record<string, { antes: unknown; despues: unknown }>; licencias: { agregadas: string[]; quitadas: string[]; modificadas: string[] }; asistencias: boolean; calendario: boolean }
interface Detalle extends Mes { eventos: Evento[]; revisiones: Revision[] }

type Accion = { tipo: 'cerrar' | 'recerrar' | 'reabrir'; mes: Mes };

export default function Cierres() {
  const { puede } = useAuth();
  const qc = useQueryClient();
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [preflight, setPreflight] = useState<Mes>();
  const [accion, setAccion] = useState<Accion>();
  const [historial, setHistorial] = useState<string>();
  const q = useQuery({ queryKey: ['cierres', anio], queryFn: async () => (await api.get<Mes[]>('/cierres', { params: { anio } })).data });
  const cierra = puede(P.CIERRES_CERRAR), reabre = puede(P.CIERRES_REABRIR);
  const actualizar = () => qc.invalidateQueries({ queryKey: ['cierres'] });
  return (
    <Tarjeta sinPadding titulo="Cierre mensual" acciones={
      <Select aria-label="Año" value={anio} onChange={(e) => setAnio(Number(e.target.value))}>
        {[0, 1, 2, 3].map((i) => new Date().getFullYear() - i).map((a) => <option key={a} value={a}>{a}</option>)}
      </Select>}>
      <div className="p-3">
        <Alerta tipo="info">
          Un mes cerrado no admite cambios de asistencia, calendario, licencias ni vigencias que lo alcancen: hay que reabrirlo con motivo.
          Los meses sin fila figuran abiertos; ningún mes se considera cerrado sin una acción explícita. El cierre técnico no equivale a la aceptación normativa.
        </Alerta>
      </div>
      {q.isLoading ? <Cargando /> : (
        <Tabla<Mes> clave={(m) => m.periodo} filas={q.data ?? []}
          columnas={[
            { titulo: 'Mes', celda: (m) => `${MESES[m.mes - 1]} ${m.anio}` },
            { titulo: 'Estado', celda: (m) => <Insignia color={COLOR[m.estado]}>{m.estado === 'ABIERTO' ? 'Abierto' : m.estado === 'CERRADO' ? 'Cerrado' : 'Reabierto'}</Insignia> },
            { titulo: 'Revisión', celda: (m) => (m.revision ? `#${m.revision}` : '—') },
            { titulo: '', celda: (m) => (
              <div className="flex flex-wrap gap-2">
                {m.estado !== 'CERRADO' && <Boton variante="secundario" onClick={() => setPreflight(m)}>Verificar</Boton>}
                {cierra && m.estado === 'ABIERTO' && <Boton onClick={() => setAccion({ tipo: 'cerrar', mes: m })}><Lock className="h-4 w-4" /> Cerrar</Boton>}
                {cierra && m.estado === 'REABIERTO' && <Boton onClick={() => setAccion({ tipo: 'recerrar', mes: m })}><RotateCcw className="h-4 w-4" /> Recerrar</Boton>}
                {reabre && m.estado === 'CERRADO' && <Boton variante="secundario" onClick={() => setAccion({ tipo: 'reabrir', mes: m })}><LockOpen className="h-4 w-4" /> Reabrir</Boton>}
                {m.id && <Boton variante="secundario" onClick={() => setHistorial(m.id!)}>Historial</Boton>}
              </div>
            ) },
          ]} />
      )}
      {preflight && <VistaPrevia mes={preflight} onCerrar={() => setPreflight(undefined)} />}
      {accion && <Confirmar accion={accion} onCerrar={() => setAccion(undefined)} onListo={() => { setAccion(undefined); actualizar(); }} />}
      {historial && <Historial id={historial} onCerrar={() => setHistorial(undefined)} />}
    </Tarjeta>
  );
}

function Hallazgos({ titulo, items, tipo }: { titulo: string; items: Hallazgo[]; tipo: 'error' | 'info' }) {
  if (!items.length) return null;
  return <div className="mb-3"><Alerta tipo={tipo} mensajes={items.map((h) => `${titulo}: ${h.mensaje} (${h.cantidad})`)} /></div>;
}

function Totales({ resumen }: { resumen: Resumen }) {
  const o = resumen.obligaciones;
  const filas: [string, unknown][] = [['Programadas', o.programadas], ['Registradas', o.registradas], ['Pendientes', o.pendientes], ['Presentes', o.presentes],
    ['Ausentes', o.ausentes], ['Licencias', o.licencias], ['Paros', o.paros], ['Conflictos', o.conflictos]];
  return (
    <>
      <dl className="mb-3 grid grid-cols-4 gap-2 text-sm">
        {filas.map(([k, v]) => <div key={k} className="rounded bg-slate-50 p-2"><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold">{String(v ?? 0)}</dd></div>)}
      </dl>
      <p className="mb-1 text-xs text-slate-500">Licencias efectivas del mes ({resumen.licencias.length}). Los motivos sensibles figuran reservados.</p>
      <ul className="max-h-40 overflow-auto text-sm">
        {resumen.licencias.map((l) => (
          <li key={l.id}>{l.numero} · {l.motivoCodigo ?? 'Sin motivo'} · {l.desde} a {l.hasta} · {l.diasEnMes} día(s) en el mes{l.mesInicioIL ? ' · inicia en el mes (IL)' : ''}</li>
        ))}
      </ul>
    </>
  );
}

function VistaPrevia({ mes, onCerrar }: { mes: Mes; onCerrar: () => void }) {
  const q = useQuery({ queryKey: ['cierres', 'preflight', mes.periodo], queryFn: async () => (await api.post<Preflight>('/cierres/preflight', { anio: mes.anio, mes: mes.mes })).data });
  return (
    <Modal abierto titulo={`Verificación de ${MESES[mes.mes - 1]} ${mes.anio}`} onCerrar={onCerrar} ancho="max-w-2xl">
      {q.isLoading ? <Cargando texto="Consolidando el mes…" /> : q.isError ? <Alerta mensajes={mensajesError(q.error)} /> : (
        <>
          {!q.data!.bloqueantes.length && <div className="mb-3"><Alerta tipo="exito">Sin bloqueantes: el mes puede cerrarse.</Alerta></div>}
          <Hallazgos titulo="Bloqueante" items={q.data!.bloqueantes} tipo="error" />
          <Hallazgos titulo="Advertencia" items={q.data!.advertencias} tipo="info" />
          <Totales resumen={q.data!.resumen} />
        </>
      )}
    </Modal>
  );
}

function Confirmar({ accion, onCerrar, onListo }: { accion: Accion; onCerrar: () => void; onListo: () => void }) {
  const { tipo, mes } = accion;
  const [motivo, setMotivo] = useState('');
  const [instrumento, setInstrumento] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState<string[]>();
  const pf = useQuery({ queryKey: ['cierres', 'preflight', mes.periodo], enabled: tipo !== 'reabrir',
    queryFn: async () => (await api.post<Preflight>('/cierres/preflight', { anio: mes.anio, mes: mes.mes })).data });
  const m = useMutation({
    mutationFn: async () => {
      if (tipo === 'reabrir') return api.post(`/cierres/${mes.id}/reabrir`, { version: mes.version, motivo, instrumento: instrumento || undefined });
      const cuerpo = { version: mes.version, motivo, confirmarAdvertencias: confirmar };
      return tipo === 'recerrar' ? api.post(`/cierres/${mes.id}/recerrar`, cuerpo) : api.post('/cierres/cerrar', { ...cuerpo, anio: mes.anio, mes: mes.mes });
    },
    onSuccess: onListo, onError: (e) => setError(mensajesError(e)),
  });
  const titulo = { cerrar: 'Cerrar', recerrar: 'Recerrar', reabrir: 'Reabrir' }[tipo];
  const bloqueado = tipo !== 'reabrir' && (!pf.data || pf.data.bloqueantes.length > 0 || (pf.data.advertencias.length > 0 && !confirmar));
  return (
    <Modal abierto titulo={`${titulo} ${MESES[mes.mes - 1]} ${mes.anio}`} onCerrar={onCerrar} ancho="max-w-2xl">
      {error && <div className="mb-3"><Alerta mensajes={error} /></div>}
      {tipo !== 'reabrir' && (pf.isLoading ? <Cargando /> : pf.data && (
        <>
          <Hallazgos titulo="Bloqueante" items={pf.data.bloqueantes} tipo="error" />
          <Hallazgos titulo="Advertencia" items={pf.data.advertencias} tipo="info" />
          {pf.data.advertencias.length > 0 && !pf.data.bloqueantes.length && (
            <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} /> Revisé las advertencias y cierro igualmente</label>
          )}
          <Totales resumen={pf.data.resumen} />
        </>
      ))}
      {tipo === 'reabrir' && <Alerta tipo="info">La reapertura habilita correcciones del mes. Las revisiones anteriores se conservan; al recerrar se genera una nueva con sus diferencias.</Alerta>}
      <div className="mt-3 space-y-3">
        <Campo etiqueta="Motivo">{(id) => <Textarea id={id} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />}</Campo>
        {tipo === 'reabrir' && <Campo etiqueta="Instrumento (opcional)">{(id) => <Input id={id} value={instrumento} onChange={(e) => setInstrumento(e.target.value)} maxLength={200} />}</Campo>}
      </div>
      <div className="mt-4 flex justify-end">
        <Boton cargando={m.isPending} disabled={motivo.trim().length < 3 || bloqueado} onClick={() => m.mutate()}>{titulo}</Boton>
      </div>
    </Modal>
  );
}

function Historial({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const q = useQuery({ queryKey: ['cierres', 'detalle', id], queryFn: async () => (await api.get<Detalle>(`/cierres/${id}`)).data });
  const [revision, setRevision] = useState<number>();
  const r = q.data?.revisiones.find((x) => x.revision === (revision ?? q.data?.revision));
  return (
    <Modal abierto titulo={q.data ? `Historial de ${MESES[q.data.mes - 1]} ${q.data.anio}` : 'Historial'} onCerrar={onCerrar} ancho="max-w-3xl">
      {q.isLoading ? <Cargando /> : q.data && (
        <>
          <h4 className="mb-1 text-sm font-semibold">Eventos</h4>
          <ul className="mb-4 space-y-1 text-sm">
            {q.data.eventos.map((e) => (
              <li key={e.id}>{fechaHora(e.fecha)} · {e.desde} → {e.hacia} · rev. {e.revision} · {e.motivo}{e.instrumento ? ` · ${e.instrumento}` : ''}</li>
            ))}
          </ul>
          {q.data.revisiones.length > 0 && (
            <>
              <div className="mb-2 flex items-center gap-2">
                <h4 className="text-sm font-semibold">Revisión</h4>
                <Select aria-label="Revisión" value={r?.revision} onChange={(e) => setRevision(Number(e.target.value))}>
                  {q.data.revisiones.map((x) => <option key={x.id} value={x.revision}>#{x.revision} · {fechaHora(x.fecha)}</option>)}
                </Select>
              </div>
              {r && (
                <>
                  <p className="mb-2 break-all text-xs text-slate-500">Motivo: {r.motivo} · Huella: {r.huella}</p>
                  {r.diferencias && <DiferenciasVista d={r.diferencias} />}
                  <Totales resumen={r.resumen} />
                </>
              )}
            </>
          )}
        </>
      )}
    </Modal>
  );
}

function DiferenciasVista({ d }: { d: Diferencias }) {
  const lineas = [
    ...Object.entries(d.obligaciones).map(([k, v]) => `${k}: ${String(v.antes)} → ${String(v.despues)}`),
    ...(d.licencias.agregadas.length ? [`Licencias agregadas: ${d.licencias.agregadas.join(', ')}`] : []),
    ...(d.licencias.quitadas.length ? [`Licencias quitadas: ${d.licencias.quitadas.join(', ')}`] : []),
    ...(d.licencias.modificadas.length ? [`Licencias modificadas: ${d.licencias.modificadas.join(', ')}`] : []),
    ...(d.asistencias ? ['Cambiaron registros de asistencia'] : []),
    ...(d.calendario ? ['Cambió el calendario del mes'] : []),
  ];
  return (
    <div className="mb-3">
      <Alerta tipo="info" mensajes={[...(lineas.length ? lineas : ['Sin diferencias con la revisión anterior']),
        'Los documentos emitidos con la revisión anterior no se modifican: requieren rectificación.']} />
    </div>
  );
}
