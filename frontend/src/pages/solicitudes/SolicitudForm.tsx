import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { api, mensajesError } from '@/services/api';
import { useAuth } from '@/hooks/useAuth';
import type { Designacion, Docente, DocenteDetalle, Evaluacion, Nomenclador, Paginado, SolicitudDetalle } from '@/types';
import { esTipoSimulacion, tiposBorrador } from './tiposBorrador';
import { Alerta, Boton, Campo, Cargando, Encabezado, Input, Select, Tarjeta, Textarea } from '@/components/ui';
import { AGRUPACION, AUTORIDAD, CANAL, descripcionDesignacion, isoInput, REVISTA, UNIDAD, variantesPara } from '@/utils/formato';
import { P } from '@/utils/permisos';

interface Datos {
  docenteId: string; motivoId: string; tipoLicenciaId: string; designacionIds: string[]; fechaDesde: string; fechaHasta: string;
  fechaEvento: string; motivo: string; canalIngreso: string; avisoEn: string; ampliaciones: string[];
}

const NIVEL: Record<string, string> = {
  BLOQUEANTE: 'bg-red-50 text-red-800 ring-red-200',
  EXCEPCIONABLE: 'bg-amber-50 text-amber-900 ring-amber-200',
  ADVERTENCIA: 'bg-sky-50 text-sky-900 ring-sky-200',
};

/** Simulación con el motor de reglas: días, topes, saldos y requisitos antes de guardar. */
function Simulacion({ evaluacion, cargando, error }: { evaluacion?: Evaluacion; cargando: boolean; error?: string[] }) {
  if (cargando) return <p className="text-sm text-slate-500">Calculando…</p>;
  if (error) return <Alerta mensajes={error} />;
  if (!evaluacion) return <p className="text-sm text-slate-500">Complete motivo, designaciones y fechas para ver el cálculo.</p>;
  const hallazgos = [...new Map(evaluacion.porDesignacion.flatMap((x) => x.hallazgos).map((h) => [h.mensaje, h])).values()];
  return (
    <div className="space-y-3 text-sm">
      <div className="flex justify-between"><span className="text-slate-500">Días a computar</span><span className="font-semibold">{evaluacion.diasPedidos} {UNIDAD[evaluacion.regla.unidad]}</span></div>
      {evaluacion.porDesignacion.map((x) => (
        <div key={x.designacionId} className="rounded-md bg-slate-50 p-2 text-xs">
          <p className="font-medium text-slate-700">{x.varianteCodigo} · {REVISTA[x.revista]} · encuadre {x.encuadreLegal ?? '—'}</p>
          {x.tope !== null && <p className="text-slate-600">Tope {x.tope} · disponibles {x.disponibles ?? '—'}{x.excedente ? ` · excede ${x.excedente}` : ''}</p>}
          {!!x.tramos.length && <p className="text-slate-600">Haberes: {x.tramos.map((t) => `${t.dias} d al ${t.pct} %`).join(' + ')}</p>}
        </div>
      ))}
      {evaluacion.regla.dictamenRM && <p className="text-xs text-slate-600">Requiere dictamen de Reconocimientos Médicos (24 h desde el reintegro).</p>}
      {evaluacion.regla.autoridad && evaluacion.regla.autoridad !== 'DIRECTOR' && <p className="text-xs text-slate-600">La otorga: {AUTORIDAD[evaluacion.regla.autoridad]}. La escuela la eleva.</p>}
      {hallazgos.map((h) => <p key={h.mensaje} className={`rounded-md px-2 py-1 text-xs ring-1 ${NIVEL[h.nivel]}`}>{h.mensaje}</p>)}
      {evaluacion.porDesignacion.some((x) => x.propuestaParticion) && (
        <p className="text-xs text-slate-600">Puede guardarla y luego partirla: lo que entra en el tope queda en esta solicitud y el resto pasa como prórroga del art. 347.</p>
      )}
    </div>
  );
}

export default function SolicitudForm() {
  const { id } = useParams();
  const { usuario, puede } = useAuth();
  const navegar = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string[]>();
  const cargaTerceros = puede(P.LICENCIAS_CARGAR);
  const [buscarDoc, setBuscarDoc] = useState('');
  const [elegidas, setElegidas] = useState<Record<string, string>>({});

  const { register, handleSubmit, watch, reset, setValue, formState: { isSubmitting } } = useForm<Datos>({
    defaultValues: { docenteId: cargaTerceros ? '' : usuario?.docenteId ?? '', designacionIds: [], fechaDesde: '', fechaHasta: '', fechaEvento: '', motivo: '', motivoId: '', tipoLicenciaId: '', canalIngreso: 'SISTEMA', avisoEn: '', ampliaciones: [] },
  });
  const desde = watch('fechaDesde'), hasta = watch('fechaHasta');
  const [buscarTipo, setBuscarTipo] = useState('');
  const [aviso, setAviso] = useState('');
  const corte = desde || undefined;
  const existente = useQuery({ queryKey: ['solicitud', id], queryFn: async () => (await api.get<SolicitudDetalle>(`/solicitudes/${id}`)).data, enabled: !!id });
  const nomenclador = useQuery({
    queryKey: ['nomenclador','solicitud',usuario?.institucion.id,corte],
    queryFn: async () => (await api.get<Nomenclador>('/nomenclador', { params: { fecha:corte, solicitud:true } })).data,
    placeholderData: keepPreviousData, retry:false,
  });
  const practica = nomenclador.data?.regimen?.codigo === 'DEMO-008';
  const usaNomenclador = !!nomenclador.data?.motivos.length && (!id || !!existente.data?.motivoId);
  const tipos = useQuery({
    queryKey: ['tipos','borrador',usuario?.institucion.id,corte],
    queryFn: () => tiposBorrador(corte), placeholderData:keepPreviousData, retry:false,
    enabled: nomenclador.isSuccess && !usaNomenclador && (!id || existente.isSuccess),
  });
  const simulacionDemo = !usaNomenclador && tipos.data?.find(esTipoSimulacion);
  const docentes = useQuery({
    queryKey: ['docentes', 'buscar', buscarDoc],
    queryFn: async () => (await api.get<Paginado<Docente>>('/docentes', { params: { buscar: buscarDoc || undefined, estadoLaboral: 'ACTIVO', porPagina: 50 } })).data.items,
    enabled: cargaTerceros && !id,
  });

  useEffect(() => {
    const s = existente.data;
    if (!s || (!usaNomenclador && !tipos.isSuccess)) return;
    reset({
      docenteId: s.docenteId, motivoId: s.motivoId ?? '', tipoLicenciaId: s.tipoLicenciaId, designacionIds: s.designaciones.map((d) => d.id),
      fechaDesde: isoInput(s.fechaDesde), fechaHasta: isoInput(s.fechaHasta), fechaEvento: s.fechaEvento ? isoInput(s.fechaEvento) : '', motivo: s.motivo ?? '',
      canalIngreso: s.canalIngreso ?? 'SISTEMA', avisoEn: s.avisoEn ? s.avisoEn.slice(0, 16) : '', ampliaciones: s.ampliaciones ?? [],
    });
    setElegidas(Object.fromEntries((s.variantes ?? []).map((v) => [v.designacionId, v.id])));
  }, [existente.data, reset, usaNomenclador, tipos.isSuccess]);

  useEffect(() => {
    if (!id && simulacionDemo) setValue('tipoLicenciaId', simulacionDemo.id);
  }, [id, simulacionDemo, setValue]);

  const docenteId = watch('docenteId');
  const designaciones = useQuery({
    queryKey: ['docente', docenteId],
    queryFn: async () => (await api.get<DocenteDetalle>(`/docentes/${docenteId}`)).data,
    enabled: !!docenteId,
    select: (d) => d.designaciones.flatMap((x: Designacion) => {
      if (!desde || !x.periodos) return x.activa ? [x] : [];
      const p = x.periodos.find(v => isoInput(v.alta) <= desde && (!v.baja || isoInput(v.baja) >= desde));
      return p?.revista ? [{...x,situacionRevista:p.revista,horasCatedra:p.horas}] : [];
    }),
  });

  const seleccion = watch('designacionIds') ?? [];
  const cargos = designaciones.data ?? [];
  const vigentes = useMemo(() => (nomenclador.data?.motivos ?? [])
    .filter(m => m.activo && m.habilitado !== false && m.agrupacion <= 3)
    .map(m => ({...m,variantes:m.variantes.filter(v => v.activa && v.reglaVigente?.resumen?.origen === 'SOLICITUD')}))
    .filter(m => m.variantes.length), [nomenclador.data]);
  const motivos = vigentes.filter(m => cargos.every(d =>
    (!seleccion.includes(d.id) && m.variantes[0].reglaVigente?.resumen?.alcanceCargos !== 'TODOS')
      || variantesPara(m.variantes,d.situacionRevista).candidatas.length));
  const motivoId = watch('motivoId'), tipoId = watch('tipoLicenciaId');
  const motivo = motivos.find(m => m.id === motivoId);
  const resumen = motivo?.variantes[0].reglaVigente?.resumen;
  const todas = resumen?.alcanceCargos === 'TODOS';
  const ids = todas ? cargos.map(d => d.id) : seleccion;
  const fechaEvento = watch('fechaEvento'), ampliaciones = watch('ampliaciones');
  const actualizando = nomenclador.isFetching || (!usaNomenclador && tipos.isFetching);
  const errorCatalogo = nomenclador.error || (!usaNomenclador && tipos.error);
  const faltanCargos = designaciones.isSuccess && seleccion.some(id => !cargos.some(d => d.id === id));
  const tipoInvalido = usaNomenclador ? !!motivoId && !motivo : !!tipoId && !tipos.data?.some(t=>t.id===tipoId);
  const porDesignacion = cargos.filter(d => ids.includes(d.id)).map(d => {
    const { candidatas, hayQueElegir } = motivo ? variantesPara(motivo.variantes, d.situacionRevista) : { candidatas: [], hayQueElegir: false };
    const auto = !hayQueElegir ? [...candidatas].sort((a, b) => (b.pctHaberes ?? 0) - (a.pctHaberes ?? 0))[0]?.id : undefined;
    return { d, candidatas, hayQueElegir, varianteId: hayQueElegir ? elegidas[d.id] : auto };
  });
  const varianteInvalida = porDesignacion.some(x => elegidas[x.d.id] && !x.candidatas.some(v => v.id === elegidas[x.d.id]));
  useEffect(() => {
    if (actualizando || errorCatalogo || designaciones.isLoading) return;
    if (faltanCargos) {
      setValue('designacionIds',[]);
      setAviso('Cambió la vigencia de las designaciones. Vuelva a elegir las afectadas.');
    }
    if (tipoInvalido || varianteInvalida) {
      setValue(usaNomenclador ? 'motivoId' : 'tipoLicenciaId','');
      setElegidas({});
      setValue('ampliaciones',[]);
      setAviso('La opción anterior no corresponde a la fecha o revista elegida. Seleccione otro tipo de licencia.');
    }
  }, [actualizando,errorCatalogo,designaciones.isLoading,faltanCargos,tipoInvalido,varianteInvalida,usaNomenclador,setValue]);
  const completo = !!motivo && !actualizando && !varianteInvalida && !!docenteId && porDesignacion.length > 0 && porDesignacion.every((x) => x.varianteId) && !!desde && !!hasta && hasta >= desde;
  const pedido = completo ? {
    docenteId, designacionIds: porDesignacion.map((x) => x.d.id), variantes: porDesignacion.map((x) => ({ designacionId: x.d.id, varianteId: x.varianteId! })),
    desde, hasta, fechaEvento: fechaEvento || undefined, ampliaciones: ampliaciones?.length ? ampliaciones : undefined, excluirSolicitudId: id,
  } : null;
  const simulacion = useQuery({
    queryKey: ['simular', pedido],
    queryFn: async () => (await api.post<Evaluacion>('/nomenclador/simular', pedido)).data,
    enabled: !!pedido,
    retry: false,
  });

  const enviar = async (d: Datos) => {
    setError(undefined);
    if (actualizando || errorCatalogo || tipoInvalido || varianteInvalida || faltanCargos) return setError(['Revise el tipo y las designaciones antes de guardar']);
    if (d.fechaHasta < d.fechaDesde) return setError(['La fecha final no puede ser anterior a la inicial']);
    let cuerpo: Record<string, unknown>;
    if (usaNomenclador) {
      if (!motivo) return setError(['Elija el motivo de la licencia']);
      if (!porDesignacion.length) return setError(['Seleccione al menos una designación afectada']);
      if (porDesignacion.some((x) => !x.varianteId)) return setError(['Elija la variante del nomenclador de cada designación']);
      cuerpo = {
        motivoId: motivo.id, designacionIds: porDesignacion.map((x) => x.d.id),
        variantes: porDesignacion.filter((x) => x.hayQueElegir).map((x) => ({ designacionId: x.d.id, varianteId: x.varianteId })),
        fechaDesde: d.fechaDesde, fechaHasta: d.fechaHasta, fechaEvento: d.fechaEvento || undefined, ampliaciones: d.ampliaciones ?? [], motivo: d.motivo || undefined,
        ...(cargaTerceros && d.docenteId !== usuario?.docenteId && { canalIngreso: d.canalIngreso, avisoEn: d.avisoEn ? new Date(d.avisoEn).toISOString() : undefined }),
      };
    } else {
      if (!d.designacionIds?.length) return setError(['Seleccione al menos una designación afectada']);
      cuerpo = { tipoLicenciaId: d.tipoLicenciaId, designacionIds: d.designacionIds, fechaDesde: d.fechaDesde, fechaHasta: d.fechaHasta, motivo: d.motivo || undefined };
    }
    try {
      const r = id
        ? await api.patch(`/solicitudes/${id}`, { ...cuerpo, version: existente.data?.version })
        : await api.post('/solicitudes', { ...cuerpo, docenteId: d.docenteId || undefined });
      await qc.invalidateQueries({ queryKey: ['solicitudes'] });
      await qc.invalidateQueries({ queryKey: ['solicitud', r.data.id] });
      navegar(`/solicitudes/${r.data.id}`);
    } catch (e) { setError(mensajesError(e)); }
  };

  if (id && existente.isLoading) return <Cargando />;
  if (id && existente.isError) return <Alerta mensajes={mensajesError(existente.error)} />;
  const sinTipos = usaNomenclador ? !motivos.length : !tipos.data?.length;
  const vacio = usaNomenclador ? (vigentes.length ? 'Sin opciones para las designaciones y revistas elegidas' : 'Sin reglas vigentes en la fecha de inicio') : 'Sin catálogo de tipos vigentes para esta fecha';
  const coincide = (t: {codigo:string;nombre:string;id:string}) => t.id === motivoId || t.id === tipoId ||
    (t.codigo+' '+t.nombre).toLocaleLowerCase().includes(buscarTipo.trim().toLocaleLowerCase());
  const porAgrupacion: Record<string, typeof motivos> = {};
  for (const m of motivos.filter(coincide)) (porAgrupacion[AGRUPACION[m.agrupacion]] ??= []).push(m);
  const tercero = cargaTerceros && !!docenteId && docenteId !== usuario?.docenteId;

  return (
    <>
      <Encabezado titulo={id ? `Editar solicitud ${existente.data?.numero}` : 'Nueva solicitud de licencia'}
        subtitulo={practica && usaNomenclador ? 'DEMO · Simulación sin valor oficial. Use solo datos ficticios. El circuito de práctica no emite disposiciones.' : simulacionDemo ? 'Solo simulación. Puede guardar y editar borradores. La presentación y la autorización están deshabilitadas.' : 'Se guarda como borrador. Podrá adjuntar la documentación y presentarla desde el detalle.'} />
      <form onSubmit={handleSubmit(enviar, () => setError(['Complete los campos obligatorios indicados.']))} className="grid gap-6 lg:grid-cols-3" noValidate>
        <div className="space-y-6 lg:col-span-2">
          <Alerta mensajes={error} />
          <Tarjeta titulo="Datos de la licencia">
            <div className="grid gap-4 sm:grid-cols-2">
              {cargaTerceros && !id && (
                <>
                  <Campo etiqueta="Buscar docente">{(i) => <Input id={i} placeholder="Apellido, DNI o legajo" value={buscarDoc} onChange={(e) => setBuscarDoc(e.target.value)} />}</Campo>
                  <Campo etiqueta="Docente">{(i) => (
                    <Select id={i} {...register('docenteId', { required: true, onChange: () => {
                      setValue('designacionIds',[]); setElegidas({});
                      if (motivoId || (tipoId && !simulacionDemo)) {
                        setValue('motivoId',''); setValue('tipoLicenciaId',''); setValue('ampliaciones',[]);
                        setAviso('Cambió el docente. Vuelva a elegir el tipo y las designaciones.');
                      }
                    } })}>
                      <option value="">Seleccione…</option>
                      {usuario?.docenteId && <option value={usuario.docenteId}>Yo mismo/a</option>}
                      {docentes.data?.map((d) => <option key={d.id} value={d.id}>{d.apellido}, {d.nombre} ({d.legajo})</option>)}
                    </Select>
                  )}</Campo>
                </>
              )}
              <Campo etiqueta="Desde">{(i) => <Input id={i} type="date" required {...register('fechaDesde', { required: true })} />}</Campo>
              <Campo etiqueta="Hasta">{(i) => <Input id={i} type="date" required min={desde} {...register('fechaHasta', { required: true })} />}</Campo>
              {actualizando && <p role="status" className="sm:col-span-2">Consultando tipos de licencia…</p>}
              {!!errorCatalogo && <div className="sm:col-span-2 space-y-2">
                <Alerta mensajes={[(errorCatalogo as {response?:{status:number}}).response?.status === 403 ? 'No tiene permiso para consultar el catálogo.' : 'No se pudo cargar el catálogo. Revise la conexión.']} />
                <Boton type="button" variante="secundario" onClick={() => nomenclador.isError ? nomenclador.refetch() : tipos.refetch()}>Reintentar</Boton>
              </div>}
              {aviso && <div className="sm:col-span-2" role="status"><Alerta tipo="info" mensajes={[aviso]} /></div>}
              {!sinTipos && !simulacionDemo && <Campo className="sm:col-span-2" etiqueta="Buscar tipo por código o nombre">{(i) =>
                <Input id={i} type="search" value={buscarTipo} onChange={e=>setBuscarTipo(e.target.value)} />}</Campo>}
              {usaNomenclador ? (
                <Campo className="sm:col-span-2" etiqueta="Tipo de licencia" ayuda={nomenclador.data?.regimen?.nombre}>{(i) => (
                  <Select id={i} disabled={sinTipos || actualizando} {...register('motivoId', { required: true })} onChange={(e) => { setAviso(''); setValue('motivoId', e.target.value); setElegidas({}); setValue('ampliaciones', []); }}>
                    <option value="">{sinTipos ? vacio : !Object.keys(porAgrupacion).length ? 'Sin coincidencias' : 'Seleccione…'}</option>
                    {Object.entries(porAgrupacion).map(([agr, ms]) => (
                      <optgroup key={agr} label={agr}>{ms.map((m) => <option key={m.id} value={m.id}>{m.codigo} – {m.nombre.charAt(0) + m.nombre.slice(1).toLowerCase()}</option>)}</optgroup>
                    ))}
                  </Select>
                )}</Campo>
              ) : (
                <Campo className="sm:col-span-2" etiqueta="Tipo de licencia">{(i) => (
                  <Select id={i} disabled={sinTipos || actualizando} {...register('tipoLicenciaId', { required: true })}>
                    <option value="">{sinTipos ? vacio : 'Seleccione…'}</option>
                    {tipos.data?.filter(coincide).map((t) => <option key={t.id} value={t.id}>{!simulacionDemo && t.codigo + ' – '}{t.nombre}</option>)}
                  </Select>
                )}</Campo>
              )}
              {sinTipos && !actualizando && !errorCatalogo && <p role="status" className="text-sm sm:col-span-2">{vacio}. Revise la fecha, las designaciones o consulte a Administración.</p>}
              {resumen?.fechaEvento && (
                <Campo etiqueta={`Fecha de ${resumen.fechaEvento.etiqueta}`} ayuda={resumen.fechaEvento.dentroDelPeriodo ? 'Debe estar dentro del período pedido.' : undefined}>
                  {(i) => <Input id={i} type="date" required={resumen.fechaEvento!.requerida} {...register('fechaEvento')} />}
                </Campo>
              )}
              {!!resumen?.ampliaciones.length && (
                <fieldset className="sm:col-span-2 space-y-1">
                  <legend className="text-sm font-medium text-slate-700">Ampliaciones (deben acreditarse)</legend>
                  {resumen.ampliaciones.map((a) => (
                    <label key={a.clave} className="flex items-center gap-2 text-sm"><input type="checkbox" value={a.clave} {...register('ampliaciones')} className="rounded border-slate-300" /> {a.condicion} (+{a.dias} días)</label>
                  ))}
                </fieldset>
              )}
              {tercero && (
                <>
                  <Campo etiqueta="Ingresó por">{(i) => (
                    <Select id={i} {...register('canalIngreso')}>{Object.entries(CANAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                  )}</Campo>
                  <Campo etiqueta="Fecha y hora del aviso" ayuda={practica ? undefined : "Arts. 313 d y 326"}>{(i) => <Input id={i} type="datetime-local" {...register('avisoEn')} />}</Campo>
                </>
              )}
              <Campo className="sm:col-span-2" etiqueta="Motivo / observaciones" ayuda={resumen?.sensible || resumen?.reservada ? 'Información sensible: solo visible para usted y personal autorizado.' : undefined}>
                {(i) => <Textarea id={i} {...register('motivo')} />}
              </Campo>
            </div>
          </Tarjeta>
          <Tarjeta titulo="Designaciones afectadas">
            {!docenteId ? <p className="text-sm text-slate-500">Seleccione un docente.</p>
              : designaciones.isLoading ? <Cargando /> : designaciones.isError ? <Alerta mensajes={mensajesError(designaciones.error)} /> : (
                <fieldset className="space-y-2">
                  <legend className="sr-only">Designaciones afectadas</legend>
                  {todas && <p className="text-xs text-slate-600">Esta licencia abarca todas las designaciones del docente (arts. 331 y 340).</p>}
                  {designaciones.data?.map((d) => {
                    const x = porDesignacion.find((p) => p.d.id === d.id);
                    return (
                      <div key={d.id} className="rounded-lg p-3 ring-1 ring-slate-200">
                        <label className="flex cursor-pointer items-start gap-3">
                          <input type="checkbox" value={d.id} disabled={todas} checked={todas || undefined} {...(todas ? {} : register('designacionIds'))} className="mt-0.5 rounded border-slate-300" />
                          <span>
                            <span className="block text-sm font-medium text-slate-900">{d.cargo.nombre} · {REVISTA[d.situacionRevista]}</span>
                            <span className="block text-xs text-slate-500">{descripcionDesignacion(d)}{d.horasCatedra ? ` · ${d.horasCatedra} hs` : ''}</span>
                          </span>
                        </label>
                        {x && motivo && (x.candidatas.length === 0
                          ? <p className="mt-2 text-xs text-red-700">El motivo no tiene variante para la revista {REVISTA[d.situacionRevista].toLowerCase()}.</p>
                          : x.hayQueElegir && (
                            <Select aria-label="Variante" className="mt-2" value={elegidas[d.id] ?? ''} onChange={(e) => setElegidas({ ...elegidas, [d.id]: e.target.value })}>
                              <option value="">Elija la variante…</option>
                              {x.candidatas.map((v) => <option key={v.id} value={v.id}>{v.codigo} – {v.denominacion ?? v.observaciones ?? `${v.pctHaberes ?? '?'} % de haberes`}</option>)}
                            </Select>
                          ))}
                      </div>
                    );
                  })}
                  {!designaciones.data?.length && <p className="text-sm text-slate-500">Sin designaciones vigentes en la fecha seleccionada.</p>}
                </fieldset>
              )}
          </Tarjeta>
          <div className="flex justify-end gap-2">
            <Boton type="button" variante="secundario" onClick={() => navegar(-1)}>Cancelar</Boton>
            <Boton type="submit" disabled={sinTipos || !!errorCatalogo || actualizando || (usaNomenclador && (simulacion.isFetching || simulacion.isError))} cargando={isSubmitting}>Guardar borrador</Boton>
          </div>
        </div>
        <aside className="space-y-4">
          {usaNomenclador && (
            <Tarjeta titulo={practica ? "Cálculo de práctica · NO OFICIAL" : "Cálculo según la Ley 647-E"}>
              <Simulacion evaluacion={simulacion.data} cargando={simulacion.isFetching} error={simulacion.error ? mensajesError(simulacion.error) : undefined} />
            </Tarjeta>
          )}
          {resumen && (
            <Tarjeta titulo="Requisitos">
              {resumen.topeTexto && <p className="mb-2 text-sm text-slate-600">{resumen.topeTexto}</p>}
              <p className="text-xs font-semibold uppercase text-slate-500">Documentación</p>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {resumen.documentacion.length ? resumen.documentacion.map((d) => <li key={d.nombre}>{d.nombre}{d.plazoHoras ? ` (dentro de ${d.plazoHoras} h)` : ''}</li>) : <li>No requiere</li>}
              </ul>
              {!!resumen.informativos.length && <ul className="mt-2 list-disc pl-5 text-xs text-slate-600">{resumen.informativos.map((t) => <li key={t}>{t}</li>)}</ul>}
              {resumen.nota && <p className="mt-2 text-xs text-slate-500">{resumen.nota}</p>}
            </Tarjeta>
          )}
        </aside>
      </form>
    </>
  );
}
