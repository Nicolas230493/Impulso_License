import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, esConflicto, mensajesError } from '@/services/api';
import { useAuth } from '@/hooks/useAuth';
import type { EstadoAsistencia } from '@/types';
import { Alerta, Boton, Cargando, Encabezado, Input, Insignia, Modal, Paginacion, Select, Tarjeta, Vacio } from '@/components/ui';
import { ASISTENCIA, hoyISO } from '@/utils/formato';
import { P } from '@/utils/permisos';
import CalendarioAsistencia, { type Sede } from './CalendarioAsistencia';

// SPEC-002: cada fila es una obligación horaria (designación + franja + fecha + persona), no una designación por día.
type Persona = { id: string; apellido: string; nombre: string; legajo: string };
type Registro = {
  id: string; version: number; estado: EstadoAsistencia; justificada: boolean; justificacion: string | null;
  aviso: 'CON_AVISO' | 'SIN_AVISO' | null; tardanza: number; retiro: number; motivo: string | null; horarioId: string | null;
};
type Obligacion = {
  fecha: string; designacionId: string; docente: Persona; sedeId: string | null; sede: string | null;
  cargo?: string; materia?: string; carrera?: string; obligacionId: string | null; reemplazoDocenteId: string | null;
  horario: { id: string; horaDesde: string; horaHasta: string; actividad: string; unidad: string; cantidad: number | null } | null;
  minutos: number; aplica: boolean; clasificacion: string; conflictos: string[]; registrable: boolean;
  registro: Registro | null; licencia: { id: string; numero: string } | null; calendario: string[];
};
type Totales = {
  programadas: number; registradas: number; pendientes: number; presentes: number; ausentes: number; licencias: number;
  paros: number; justificadas: number; tardanzaMin: number; retiroMin: number; minutosReloj: number; horasCatedra: number;
  dias: number; conflictos: number; denominador: number; cobertura: number | null; ausentismo: number | null; sinFranja: number; oficial: boolean;
};
type Consulta = { pagina: number; total: number; resumen: Totales; filas: Obligacion[] };
type Carga = { estado: EstadoAsistencia; tardanza: number; retiro: number; justificada: boolean; justificacion: string; aviso: '' | 'CON_AVISO' | 'SIN_AVISO' };
type FilaMarcada = { x: Obligacion; c: Carga };
type Historial = {
  id: string; incidencias: { id: string; clase: string; estado: string }[];
  historial: { version: number; fecha: string; actorId: string; nuevo: { estado?: string; motivo?: string | null; tardanza?: number; retiro?: number; evidencia?: string | null } }[];
};

// Estados que Secretaría registra. La licencia se deriva de la autorización: nunca se marca localmente.
const ESTADOS: EstadoAsistencia[] = ['PRESENTE', 'AUSENTE', 'PARO', 'NO_APLICA'];
const COLOR: Record<string, string> = {
  PRESENTE: 'bg-emerald-50 text-emerald-700 ring-emerald-300', AUSENTE: 'bg-red-50 text-red-700 ring-red-300',
  PARO: 'bg-slate-100 text-slate-700 ring-slate-300', LICENCIA: 'bg-orange-50 text-orange-700 ring-orange-300',
  PENDIENTE_DE_REGISTRO: 'bg-sky-50 text-sky-700 ring-sky-300', NO_APLICA: 'bg-slate-50 text-slate-500 ring-slate-200',
};
const CLASIFICACION: Record<string, string> = {
  ...ASISTENCIA, PENDIENTE_DE_REGISTRO: 'Pendiente de registro', NO_APLICA: 'Sin actividad (calendario)', LICENCIA: 'Licencia autorizada',
  NO_PROGRAMADA: 'Jornada no programada', SIN_ACREDITAR: 'Horario sin acreditar', CANCELADA: 'Cancelada por excepción',
  POR_CONCILIAR: 'Registro por conciliar',
};
const vacia: Carga = { estado: 'PRESENTE', tardanza: 0, retiro: 0, justificada: false, justificacion: '', aviso: '' };
const clave = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
  (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)));
const primerDia = (mes: string) => mes + '-01';
const ultimoDia = (mes: string) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
const persona = (p: Persona) => `${p.apellido}, ${p.nombre}`;
const franja = (x: Obligacion) => (x.horario ? `${x.horario.horaDesde}–${x.horario.horaHasta}` : 'Sin franja');
const pct = (v: number | null) => (v == null ? 'Sin dato' : (v * 100).toFixed(1) + ' %');

function cuerpo(x: Obligacion, c: Carga) {
  const presente = c.estado === 'PRESENTE';
  return {
    designacionId: x.designacionId, obligacionId: x.obligacionId!, estado: c.estado,
    tardanza: presente ? c.tardanza : 0, retiro: presente ? c.retiro : 0,
    justificada: c.justificada || undefined, justificacion: c.justificada ? c.justificacion.trim() : undefined,
    aviso: c.estado === 'AUSENTE' && c.aviso ? c.aviso : undefined,
  };
}
// Validación previa, la misma que aplica el servidor. Evita lotes que fallarían enteros.
function errorCarga(x: Obligacion, c: Carga) {
  if (c.estado === 'PRESENTE' && c.tardanza + c.retiro >= x.minutos) return 'La tardanza y el retiro deben quedar dentro de la franja';
  if (c.estado === 'NO_APLICA' && x.aplica) return 'La obligación está programada';
  if (c.justificada && !c.justificacion.trim()) return 'Indique la causa de la justificación';
  if (c.justificada && c.estado !== 'AUSENTE' && !(c.tardanza || c.retiro)) return 'Solo se justifica una ausencia, tardanza o retiro';
  return null;
}

export default function Asistencia() {
  const { puede } = useAuth();
  const [vista, setVista] = useState<'dia' | 'conflictos' | 'resumen' | 'calendario'>('dia');
  const [sedeId, setSedeId] = useState('');
  const sedes = useQuery({ queryKey: ['secretaria', 'sedes'], queryFn: async () => (await api.get<Sede[]>('/secretaria/sedes')).data });
  const pestanas = [['dia', 'Grilla diaria'], ['conflictos', 'Conflictos'], ['resumen', 'Resumen mensual'], ['calendario', 'Calendario']] as const;
  return (
    <>
      <Encabezado titulo="Asistencia" subtitulo="Registro por franja horaria. La licencia surge de la autorización; los conflictos no modifican lo registrado."
        acciones={!!sedes.data?.length && (
          <Select aria-label="Sede" className="w-52" value={sedeId} onChange={(e) => setSedeId(e.target.value)}>
            <option value="">Todas las sedes</option>{sedes.data.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </Select>
        )} />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {pestanas.map(([id, texto]) => (
          <button key={id} role="tab" aria-selected={vista === id} onClick={() => setVista(id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${vista === id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {texto}
          </button>
        ))}
      </div>
      {vista === 'dia' && <GrillaDiaria sedeId={sedeId} registra={puede(P.ASISTENCIA_REGISTRAR)} rectifica={puede(P.ASISTENCIA_RECTIFICAR)} acredita={puede(P.HISTORIA_ACREDITAR)} />}
      {vista === 'conflictos' && <Conflictos sedeId={sedeId} />}
      {vista === 'resumen' && <Resumen sedeId={sedeId} />}
      {vista === 'calendario' && <CalendarioMensual sedeId={sedeId} sedes={sedes.data ?? []} editar={puede(P.INSTITUCION_GESTIONAR)} />}
    </>
  );
}

function useObligaciones(ruta: string, desde: string, hasta: string, sedeId: string, pagina = 1, soloConFranjaORegistro?: boolean) {
  return useQuery({
    queryKey: ['asistencia', ruta, desde, hasta, sedeId, pagina, soloConFranjaORegistro],
    queryFn: async () => (await api.get<Consulta>('/asistencias/' + ruta, { params: { desde, hasta, sedeId: sedeId || undefined, pagina, soloConFranjaORegistro } })).data,
  });
}

// ───────── Grilla diaria ─────────

function GrillaDiaria({ sedeId, registra, rectifica, acredita }: { sedeId: string; registra: boolean; rectifica: boolean; acredita: boolean }) {
  const qc = useQueryClient();
  const [fecha, setFecha] = useState(hoyISO());
  const [todas, setTodas] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [cargas, setCargas] = useState<Record<string, FilaMarcada>>({});
  const [lote, setLote] = useState<{ clave: string; filas: FilaMarcada[] }>();
  const [msg, setMsg] = useState<{ tipo: 'error' | 'exito'; textos: string[] }>();
  const [enviando, setEnviando] = useState(false);
  const [rectificar, setRectificar] = useState<Obligacion>();
  const [historial, setHistorial] = useState<string>();
  const q = useObligaciones('obligaciones', fecha, fecha, sedeId, pagina, !todas);
  useEffect(() => { setPagina(1); setCargas({}); setLote(undefined); setMsg(undefined); }, [fecha, sedeId]);

  const filas = q.data?.filas ?? [];
  const set = (x: Obligacion, cambios: Partial<Carga>) => {
    const id = x.obligacionId!;
    const c = { ...(cargas[id]?.c ?? vacia), ...cambios };
    if (c.estado !== 'PRESENTE') c.tardanza = c.retiro = 0;
    if (c.estado !== 'AUSENTE' && !c.tardanza && !c.retiro) {
      c.justificada = false;
      c.justificacion = '';
    }
    setCargas({ ...cargas, [id]: { x, c } });
  };
  const quitar = (id: string) => {
    const { [id]: _, ...resto } = cargas;
    setCargas(resto);
    setLote(undefined);
    setMsg(undefined);
  };
  const marcadas = Object.values(cargas);
  const errores = marcadas.map(({ x, c }) => ({ x, e: errorCarga(x, c) })).filter((v) => v.e);

  const enviar = async () => {
    if (!lote || enviando) return;
    setEnviando(true); setMsg(undefined);
    try {
      // La misma clave en cada reintento: el servidor devuelve el recibo sin duplicar.
      await api.post('/asistencias/lote', { fecha, clave: lote.clave, registros: lote.filas.map(({ x, c }) => ({ ...cuerpo(x, c), version: 0 })) });
      setLote(undefined); setCargas({});
      setMsg({ tipo: 'exito', textos: [lote.filas.length === 1 ? 'Se registró una obligación.' : `Se registraron ${lote.filas.length} obligaciones.`] });
      await qc.invalidateQueries({ queryKey: ['asistencia'] });
    } catch (e) {
      setMsg({ tipo: 'error', textos: [...mensajesError(e), esConflicto(e) ? 'Revise la grilla actualizada antes de volver a enviar.' : 'Si perdió la conexión, reintente desde esta ventana para recuperar el resultado sin duplicar registros.'] });
      if (esConflicto(e)) await qc.invalidateQueries({ queryKey: ['asistencia'] });
    } finally { setEnviando(false); }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input type="date" aria-label="Fecha" value={fecha} max={hoyISO()} onChange={(e) => e.target.value && setFecha(e.target.value)} className="w-44" />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={todas} onChange={(e) => { setTodas(e.target.checked); setPagina(1); }} /> Incluir jornadas no programadas o sin horario acreditado
        </label>
        {registra && <Boton className="ml-auto" disabled={!marcadas.length || !!errores.length} onClick={() => { setMsg(undefined); setLote({ clave: clave(), filas: marcadas }); }}>
          Previsualizar lote ({marcadas.length})
        </Boton>}
      </div>
      {marcadas.length >= 200 && <Alerta tipo="info">El lote admite hasta 200 filas. Guárdelo para continuar con las demás.</Alerta>}
      {msg && !lote && <div className="mb-4"><Alerta tipo={msg.tipo} mensajes={msg.textos} /></div>}
      {!!errores.length && <div className="mb-4"><Alerta mensajes={errores.map((v) => `${persona(v.x.docente)} ${franja(v.x)}: ${v.e}`)} /></div>}
      {q.data && <p className="mb-2 text-xs text-slate-500">
        {q.data.resumen.programadas} programadas · {q.data.resumen.registradas} registradas · {q.data.resumen.pendientes} pendientes · {q.data.resumen.conflictos} con conflicto
      </p>}
      <Tarjeta sinPadding>
        {q.isLoading ? <Cargando /> : q.error ? <div className="p-4"><Alerta mensajes={mensajesError(q.error)} /></div> : !filas.length ? <Vacio texto="No hay obligaciones para la fecha." /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr><th className="px-3 py-2.5">Docente</th><th className="px-3 py-2.5">Obligación</th><th className="px-3 py-2.5">Situación</th><th className="px-3 py-2.5">Registro</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filas.map((x, i) => (
                  <tr key={(x.obligacionId ?? x.designacionId + x.registro?.id) + i} className={x.conflictos.length ? 'bg-rose-50/40' : !x.aplica ? 'bg-slate-50/60' : ''}>
                    <td className="px-3 py-2.5 align-top">
                      <p className="font-medium text-slate-900">{persona(x.docente)}</p>
                      <p className="text-xs text-slate-500">Legajo {x.docente.legajo}{x.reemplazoDocenteId ? ' · suplente' : ''}</p>
                    </td>
                    <td className="px-3 py-2.5 align-top text-xs text-slate-600">
                      <p className="font-medium text-slate-800">{franja(x)}{x.horario && ` · ${x.minutos} min`}</p>
                      <p>{[x.cargo, x.materia, x.carrera].filter(Boolean).join(' · ')}</p>
                      <p>{[x.sede, x.horario?.actividad.toLowerCase(), x.horario?.unidad === 'CATEDRA' ? `${x.horario.cantidad} h cát.` : null].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <Insignia color={COLOR[x.clasificacion]}>{CLASIFICACION[x.clasificacion] ?? x.clasificacion}</Insignia>
                      {x.licencia && <Link className="ml-1" to={`/solicitudes/${x.licencia.id}`}><Insignia color={COLOR.LICENCIA}>Licencia {x.licencia.numero}</Insignia></Link>}
                      {!!x.calendario.length && <p className="mt-1 text-xs text-slate-500">{x.calendario.join(' · ')}</p>}
                      {x.conflictos.map((c) => <p key={c} className="mt-1 text-xs text-rose-700">⚠ {c}</p>)}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      {x.registro ? (
                        <div className="space-y-1 text-xs">
                          <Insignia color={COLOR[x.registro.estado]}>{ASISTENCIA[x.registro.estado]}</Insignia>
                          <span className="ml-1 text-slate-500">v{x.registro.version}</span>
                          {(!!x.registro.tardanza || !!x.registro.retiro) && <p>Tardanza {x.registro.tardanza} min · retiro {x.registro.retiro} min</p>}
                          {x.registro.justificada && <p>Justificada: {x.registro.justificacion}</p>}
                          <div className="flex gap-1">
                            <Boton variante="fantasma" onClick={() => setHistorial(x.registro!.id)}>Historial</Boton>
                            {rectifica && (x.horario || acredita) && <Boton variante="fantasma" onClick={() => setRectificar(x)}>{x.horario ? 'Rectificar' : 'Vincular a franja'}</Boton>}
                          </div>
                        </div>
                      ) : x.registrable && registra ? (
                        marcadas.length >= 200 && !cargas[x.obligacionId!] ? <span>Complete el lote actual</span> :
                        <CargaFila x={x} c={cargas[x.obligacionId!]?.c} set={(c) => set(x, c)} quitar={() => quitar(x.obligacionId!)} />
                      ) : <span className="text-xs text-slate-400">{x.horario ? 'No registrable hasta resolver el conflicto' : '—'}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {q.data && (q.data.total > 100 || pagina > 1) && <Paginacion pagina={pagina} porPagina={100} total={q.data.total} onCambiar={setPagina} />}
      </Tarjeta>
      <Modal abierto={!!lote} titulo="Confirmar lote de asistencia" onCerrar={() => !enviando && setLote(undefined)} ancho="max-w-2xl">
        <p className="mb-3 text-sm text-slate-600">Fecha {fecha}. Se guardan juntas las filas marcadas en todas las páginas.</p>
        {msg?.tipo === 'error' && <Alerta mensajes={msg.textos} />}
        <ul className="mb-4 max-h-80 divide-y overflow-y-auto text-sm">
          {lote?.filas.map(({ x, c }) => (
            <li key={x.obligacionId} className="flex justify-between gap-2 py-1.5">
              <span>{persona(x.docente)} · {franja(x)}</span>
              <span className="text-slate-600">{ASISTENCIA[c.estado]}{c.tardanza ? ` · tardanza ${c.tardanza}` : ''}{c.retiro ? ` · retiro ${c.retiro}` : ''}{c.justificada ? ' · justificada' : ''}</span>
              <button type="button" disabled={enviando} className="text-marca-700" onClick={() => quitar(x.obligacionId!)}>Quitar</button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Boton variante="fantasma" disabled={enviando} onClick={() => setLote(undefined)}>Volver</Boton>
          <Boton cargando={enviando} onClick={enviar}>Registrar {lote?.filas.length}</Boton>
        </div>
      </Modal>
      {rectificar && <Rectificar x={rectificar} fecha={fecha}
        cerrar={() => setRectificar(undefined)} listo={async () => { setRectificar(undefined); await qc.invalidateQueries({ queryKey: ['asistencia'] }); }} />}
      {historial && <VerHistorial id={historial} cerrar={() => setHistorial(undefined)} />}
    </>
  );
}

function CargaFila({ x, c, set, quitar }: { x: Obligacion; c?: Carga; set: (c: Partial<Carga>) => void; quitar: () => void }) {
  const v = c ?? vacia;
  return (
    <div className="space-y-1.5">
      <div role="radiogroup" aria-label={`Asistencia de ${persona(x.docente)} ${franja(x)}`} className="flex flex-wrap gap-1">
        {ESTADOS.filter((e) => e !== 'NO_APLICA' || !x.aplica).map((e) => (
          <button key={e} type="button" role="radio" aria-checked={!!c && v.estado === e} onClick={() => set({ estado: e })}
            className={`rounded-md px-2 py-1 text-xs font-medium ring-1 ${c && v.estado === e ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}>
            {ASISTENCIA[e]}
          </button>
        ))}
        {c && <button type="button" className="px-1 text-xs text-slate-400 hover:text-slate-600" onClick={quitar}>Quitar</button>}
      </div>
      {c && <CamposNovedad x={x} v={v} set={set} />}
    </div>
  );
}

function CamposNovedad({ x, v, set }: { x: Obligacion; v: Carga; set: (c: Partial<Carga>) => void }) {
  const minutos = (s: string) => Math.max(0, Math.min(1439, Math.trunc(Number(s) || 0)));
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {v.estado === 'PRESENTE' && <>
        <label className="flex items-center gap-1">Tardanza<Input type="number" min={0} max={x.minutos - 1} className="w-16 py-0.5 text-xs" value={v.tardanza} onChange={(e) => set({ tardanza: minutos(e.target.value) })} /> min</label>
        <label className="flex items-center gap-1">Retiro<Input type="number" min={0} max={x.minutos - 1} className="w-16 py-0.5 text-xs" value={v.retiro} onChange={(e) => set({ retiro: minutos(e.target.value) })} /> min</label>
      </>}
      {v.estado === 'AUSENTE' && (
        <select aria-label="Aviso" className="rounded border-slate-300 py-0.5 text-xs" value={v.aviso} onChange={(e) => set({ aviso: e.target.value as Carga['aviso'] })}>
          <option value="">Aviso…</option><option value="CON_AVISO">Con aviso</option><option value="SIN_AVISO">Sin aviso</option>
        </select>
      )}
      {(v.estado === 'AUSENTE' || v.tardanza > 0 || v.retiro > 0) && <>
        <label className="flex items-center gap-1"><input type="checkbox" checked={v.justificada} onChange={(e) => set({ justificada: e.target.checked })} /> Justificada</label>
        {v.justificada && <Input className="w-48 py-0.5 text-xs" maxLength={500} placeholder="Causa" aria-label="Causa de la justificación" value={v.justificacion} onChange={(e) => set({ justificacion: e.target.value })} />}
      </>}
    </div>
  );
}

// La fila sin franja y sus posibles destinos pueden aparecer en páginas distintas.
async function franjasLibres(fecha: string, designacionId: string, docenteId: string, signal: AbortSignal) {
  const opciones: Obligacion[] = [];
  for (let pagina = 1; ; pagina++) {
    const { data } = await api.get<Consulta>('/asistencias/obligaciones', {
      params: { desde: fecha, hasta: fecha, designacionId, docenteId, pagina }, signal,
    });
    opciones.push(...data.filas.filter(y => y.horario && y.registrable && !y.registro));
    if (pagina * 100 >= data.total || !data.filas.length) return opciones;
  }
}

function Rectificar({ x, fecha, cerrar, listo }: { x: Obligacion; fecha: string; cerrar: () => void; listo: () => Promise<void> }) {
  const r = x.registro!;
  const legado = !x.horario;
  const libres = useQuery({
    queryKey: ['asistencia', 'franjasLibres', fecha, x.designacionId, x.docente.id],
    queryFn: ({ signal }) => franjasLibres(fecha, x.designacionId, x.docente.id, signal),
    enabled: legado,
  });
  const opciones = libres.data ?? [];
  const [destino, setDestino] = useState('');
  const [v, setV] = useState<Carga>({ estado: r.estado, tardanza: r.tardanza, retiro: r.retiro, justificada: r.justificada, justificacion: r.justificacion ?? '', aviso: r.aviso ?? '' });
  const [motivo, setMotivo] = useState('');
  const [evidencia, setEvidencia] = useState('');
  const [error, setError] = useState<string[]>();
  const [enviando, setEnviando] = useState(false);
  const objetivo = legado ? opciones.find((y) => y.obligacionId === destino) : x;
  const invalido = objetivo ? errorCarga(objetivo, v) : 'Elija la franja acreditada';
  const guardar = async () => {
    if (!objetivo || invalido || enviando) return;
    setEnviando(true); setError(undefined);
    try {
      await api.post(`/asistencias/${r.id}/rectificar`, { ...cuerpo(objetivo, v), fecha, version: r.version, motivo: motivo.trim(), evidencia: evidencia.trim() || undefined });
      await listo();
    } catch (e) {
      setError([...mensajesError(e), ...(esConflicto(e) ? ['El registro cambió mientras lo editaba. Cierre y vuelva a abrir.'] : [])]);
    } finally { setEnviando(false); }
  };
  return (
    <Modal abierto titulo={legado ? 'Vincular registro diario a una franja' : 'Rectificar asistencia'} onCerrar={() => !enviando && cerrar()}>
      <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <p className="text-slate-600">{persona(x.docente)} · {fecha} · versión actual {r.version}. La versión anterior queda en el historial.</p>
        {legado && (libres.isLoading ? <Cargando /> : libres.error ? <Alerta mensajes={mensajesError(libres.error)} /> : opciones.length ? (
          <Select aria-label="Franja" value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value="">Seleccione una franja</option>
            {opciones.map((y) => <option key={y.obligacionId} value={y.obligacionId!}>{franja(y)} · {y.minutos} min</option>)}
          </Select>
        ) : <Alerta mensajes={['No hay franjas acreditadas libres para esta designación y fecha. Acredite primero el horario.']} />)}
        <div className="flex flex-wrap gap-1">
          {ESTADOS.map((e) => (
            <button key={e} type="button" onClick={() => setV({ ...v, estado: e })}
              className={`rounded-md px-2 py-1 text-xs font-medium ring-1 ${v.estado === e ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-600 ring-slate-300'}`}>{ASISTENCIA[e]}</button>
          ))}
        </div>
        {objetivo && <CamposNovedad x={objetivo} v={v} set={(c) => setV({ ...v, ...c })} />}
        <label className="block">Motivo de la rectificación<Input required maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
        <label className="block">Evidencia {legado ? '(obligatoria)' : '(opcional)'}<Input required={legado} maxLength={200} placeholder="Libro de firmas, acta, nota…" value={evidencia} onChange={(e) => setEvidencia(e.target.value)} /></label>
        {invalido && <p className="text-xs text-rose-700">{invalido}</p>}
        <Alerta mensajes={error} />
        <div className="flex justify-end gap-2">
          <Boton type="button" variante="fantasma" disabled={enviando} onClick={cerrar}>Cancelar</Boton>
          <Boton type="submit" cargando={enviando} disabled={!!invalido || !motivo.trim()}>Guardar versión {r.version + 1}</Boton>
        </div>
      </form>
    </Modal>
  );
}

function VerHistorial({ id, cerrar }: { id: string; cerrar: () => void }) {
  const q = useQuery({ queryKey: ['asistencia', 'historial', id], queryFn: async () => (await api.get<Historial>(`/asistencias/${id}/historial`)).data });
  return (
    <Modal abierto titulo="Historial del registro" onCerrar={cerrar} ancho="max-w-2xl">
      {q.isLoading ? <Cargando /> : q.error ? <Alerta mensajes={mensajesError(q.error)} /> : (
        <div className="space-y-4 text-sm">
          <ol className="divide-y">
            {q.data!.historial.map((h) => (
              <li key={h.version} className="py-2">
                <p className="font-medium">Versión {h.version} · {new Date(h.fecha).toLocaleString('es-AR')}</p>
                <p className="text-slate-600">{h.nuevo.estado ? ASISTENCIA[h.nuevo.estado as EstadoAsistencia] ?? h.nuevo.estado : ''}
                  {h.nuevo.tardanza ? ` · tardanza ${h.nuevo.tardanza} min` : ''}{h.nuevo.retiro ? ` · retiro ${h.nuevo.retiro} min` : ''}</p>
                {h.nuevo.motivo && <p className="text-xs text-slate-500">Motivo: {h.nuevo.motivo}</p>}
                {h.nuevo.evidencia && <p className="text-xs text-slate-500">Evidencia: {h.nuevo.evidencia}</p>}
              </li>
            ))}
          </ol>
          {!!q.data!.incidencias.length && <div>
            <p className="mb-1 font-medium">Casos de conciliación vinculados</p>
            {q.data!.incidencias.map((i) => <p key={i.id} className="text-xs text-slate-600">{i.clase.replaceAll('_', ' ').toLowerCase()} · {i.estado.toLowerCase()}</p>)}
            <p className="mt-1 text-xs text-slate-500">Se resuelven desde Secretaría › Conciliación.</p>
          </div>}
        </div>
      )}
    </Modal>
  );
}

// ───────── Conflictos ─────────

function Conflictos({ sedeId }: { sedeId: string }) {
  const [mes, setMes] = useState(hoyISO().slice(0, 7));
  const [pagina, setPagina] = useState(1);
  const [historial, setHistorial] = useState<string>();
  useEffect(() => setPagina(1), [mes, sedeId]);
  const hasta = useMemo(() => { const u = ultimoDia(mes); return u > hoyISO() ? hoyISO() : u; }, [mes]);
  const q = useObligaciones('conflictos', primerDia(mes), hasta, sedeId, pagina);
  return (
    <>
      <Input type="month" aria-label="Mes" className="mb-3 w-44" value={mes} max={hoyISO().slice(0, 7)} onChange={(e) => e.target.value && setMes(e.target.value)} />
      <Tarjeta sinPadding>
        {q.isLoading ? <Cargando /> : q.error ? <div className="p-4"><Alerta mensajes={mensajesError(q.error)} /></div> : !q.data!.filas.length ? <Vacio texto="Sin conflictos en el período." /> : (
          <>
            <ul className="divide-y text-sm">
              {q.data!.filas.map((x, i) => (
                <li key={(x.obligacionId ?? x.registro?.id) + String(i)} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5">
                  <div>
                    <p className="font-medium">{x.fecha} · {persona(x.docente)} · {franja(x)}</p>
                    <p className="text-xs text-slate-500">{[x.cargo, x.materia, x.sede].filter(Boolean).join(' · ')} · {CLASIFICACION[x.clasificacion] ?? x.clasificacion}
                      {x.registro && ` · registrado ${ASISTENCIA[x.registro.estado]}`}</p>
                    {x.conflictos.map((c) => <p key={c} className="text-xs text-rose-700">⚠ {c}</p>)}
                  </div>
                  {x.registro && <Boton variante="fantasma" onClick={() => setHistorial(x.registro!.id)}>Historial</Boton>}
                </li>
              ))}
            </ul>
            <Paginacion pagina={pagina} porPagina={100} total={q.data!.total} onCambiar={setPagina} />
          </>
        )}
      </Tarjeta>
      {historial && <VerHistorial id={historial} cerrar={() => setHistorial(undefined)} />}
    </>
  );
}

// ───────── Resumen mensual ─────────

function Resumen({ sedeId }: { sedeId: string }) {
  const [mes, setMes] = useState(hoyISO().slice(0, 7));
  const q = useObligaciones('resumen', primerDia(mes), ultimoDia(mes), sedeId);
  const t = q.data?.resumen;
  const datos: [string, string | number][] = t ? [
    ['Obligaciones programadas (denominador)', t.denominador], ['Registradas', t.registradas], ['Pendientes de registro', t.pendientes],
    ['Presentes', t.presentes], ['Ausentes', t.ausentes], ['Ausencias justificadas', t.justificadas], ['En licencia autorizada', t.licencias],
    ['Paro', t.paros], ['Con conflicto', t.conflictos], ['Registros diarios sin franja', t.sinFranja], ['Días con actividad', t.dias],
    ['Minutos reloj programados', t.minutosReloj], ['Horas cátedra programadas', t.horasCatedra], ['Tardanza (min)', t.tardanzaMin], ['Retiro anticipado (min)', t.retiroMin],
    ['Cobertura de datos', pct(t.cobertura)], ['Ausentismo', pct(t.ausentismo)],
  ] : [];
  return (
    <>
      <Input type="month" aria-label="Mes" className="mb-3 w-44" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
      <Tarjeta titulo="Totales del mes">
        {q.isLoading ? <Cargando /> : q.error ? <Alerta mensajes={mensajesError(q.error)} /> : (
          <>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {datos.map(([k, v]) => <div key={k} className="flex justify-between gap-2 border-b border-slate-100 py-1"><dt className="text-slate-600">{k}</dt><dd className="font-medium tabular-nums">{v}</dd></div>)}
            </dl>
            <p className="mt-4 text-xs text-slate-500">
              Resumen provisorio, sin valor oficial: las fórmulas institucionales (equivalencia de horas, columnas CL/OC/J/I/D/H) están pendientes de confirmación.
              Las magnitudes no se suman entre sí. El ausentismo se informa solo sin pendientes ni conflictos y con denominador mayor que cero.
            </p>
          </>
        )}
      </Tarjeta>
    </>
  );
}

// ───────── Calendario ─────────

function CalendarioMensual({ sedeId, sedes, editar }: { sedeId: string; sedes: Sede[]; editar: boolean }) {
  const [mes, setMes] = useState(hoyISO().slice(0, 7));
  return (
    <>
      <Input type="month" aria-label="Mes" className="mb-3 w-44" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
      <CalendarioAsistencia key={mes + sedeId} desde={primerDia(mes)} hasta={ultimoDia(mes)} sedeId={sedeId} sedes={sedes} editar={editar} />
    </>
  );
}
