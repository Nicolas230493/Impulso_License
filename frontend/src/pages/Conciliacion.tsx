import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, mensajesError } from '@/services/api';
import { Alerta, Boton, Campo, Cargando, Input, Modal, Select, Tarjeta } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { P } from '@/utils/permisos';
import { fecha, fechaHora } from '@/utils/formato';

type Propuesta={cargoAcreditado?:string;materiaAcreditada?:string;carreraAcreditada?:string;alta:string; baja?:string; revista:string; horas?:number; dispAlta?:string; ofertaId?:string};
type Caso={
  id:string; clase:string; estado:string; version:number; motivo?:string; evidencia?:string;
  solicitudId?:string; revisionFuente?:number; propuesta?:Propuesta;
  periodo?:Propuesta & {revision:number; designacion:{docenteId:string;cargo:{nombre:string}}};
  item?:{fila:number;loteId:string;estado:string};
  historial:{version:number;fecha:string;datos:{estado:string;motivo?:string}}[];
};
type Vista={pendientes:{clase:string}[];siguiente:string|null};
const clases=['FECHAS','SOLAPAMIENTO','IDENTIDAD','HORAS','DUPLICADO','REVISTA','INSTRUMENTO','OFERTA','INSTITUCION','LEGADO','DECISION_PREVIA','DEPENDENCIAS'];
const estados=['PENDIENTE','EN_REVISION','RESUELTA','DESCARTADA_JUSTIFICADA'];
const texto=(s:string)=>s.replaceAll('_',' ').toLowerCase();

export default function Conciliacion(){
  const [estado,filtrar]=useState('PENDIENTE');
  const [clase,tipo]=useState('');
  const [pagina,ir]=useState(1);
  const [cursor,mover]=useState<string>();
  const [caso,abrir]=useState<Caso>();
  const cache=useQueryClient();
  const bandeja=useQuery({queryKey:['conciliacion',estado,clase,pagina],queryFn:async()=>
    (await api.get<Caso[]>('/conciliacion',{params:{estado:estado||undefined,clase:clase||undefined,pagina}})).data});
  const diagnostico=useMutation({mutationFn:async(registrar:boolean)=>{
    const url='/conciliacion/diagnostico',params={cursor};
    const r=registrar?await api.post<Vista>(url,{}, {params}):await api.get<Vista>(url,{params});
    if(registrar) await cache.invalidateQueries({queryKey:['conciliacion']});
    return r.data;
  }});
  const vista=diagnostico.data;
  return <div className="space-y-4">
    <Tarjeta titulo="Diagnóstico del historial laboral">
      <p className="mb-3 text-sm">Se consultan hasta 100 períodos por página. La vista previa no registra incidencias.</p>
      <div className="flex flex-wrap gap-2">
        <Boton variante="secundario" cargando={diagnostico.isPending} onClick={()=>diagnostico.mutate(false)}>Ver diagnóstico</Boton>
        {vista && !diagnostico.variables && !!vista.pendientes.length &&
          <Boton onClick={()=>diagnostico.mutate(true)}>Registrar esta página</Boton>}
        {vista?.siguiente && <Boton variante="fantasma" onClick={()=>{mover(vista.siguiente!);diagnostico.reset()}}>Página siguiente</Boton>}
        {cursor && <Boton variante="fantasma" onClick={()=>{mover(undefined);diagnostico.reset()}}>Volver al inicio</Boton>}
      </div>
      {vista && <p className="mt-3 text-sm" role="status">{diagnostico.variables?'Página registrada. ':''}
        {vista.pendientes.length} hallazgos. {clases.map(c=>({c,n:vista.pendientes.filter(x=>x.clase===c).length})).filter(x=>x.n).map(x=>texto(x.c)+' ('+x.n+')').join(' · ')}</p>}
      {diagnostico.error && <Alerta mensajes={mensajesError(diagnostico.error)}/>}
    </Tarjeta>
    <Tarjeta titulo="Incidencias de la institución">
      <div className="flex flex-wrap gap-3">
        <Campo etiqueta="Estado">{id=><Select id={id} value={estado} onChange={e=>{filtrar(e.target.value);ir(1)}}>
          <option value="">Todos</option>{estados.map(x=><option key={x} value={x}>{texto(x)}</option>)}</Select>}</Campo>
        <Campo etiqueta="Clase">{id=><Select id={id} value={clase} onChange={e=>{tipo(e.target.value);ir(1)}}>
          <option value="">Todas</option>{clases.map(x=><option key={x} value={x}>{texto(x)}</option>)}</Select>}</Campo>
      </div>
      {bandeja.error?<Alerta mensajes={mensajesError(bandeja.error)}/>:!bandeja.data?<Cargando/>:
        <ul className="my-4 divide-y text-sm">{!bandeja.data.length && <li>Sin incidencias para estos filtros.</li>}
          {bandeja.data.map(c=><li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div><strong className="capitalize">{texto(c.clase)}</strong> · {texto(c.estado)} · v{c.version}
              {c.periodo && <p>{c.periodo.designacion.cargo.nombre} · {fecha(c.periodo.alta)} – {c.periodo.baja?fecha(c.periodo.baja):'abierto'}</p>}
              {c.item && <p>Importación {c.item.loteId.slice(0,8)} · fila {c.item.fila} · {texto(c.item.estado)}</p>}
            </div>
            <Boton variante="secundario" onClick={()=>abrir(c)}>Ver y revisar</Boton>
          </li>)}
        </ul>}
      <Boton variante="fantasma" disabled={pagina===1} onClick={()=>ir(pagina-1)}>Anterior</Boton>
      Página {pagina}
      <Boton variante="fantasma" disabled={bandeja.data?.length!==50} onClick={()=>ir(pagina+1)}>Siguiente</Boton>
    </Tarjeta>
    {caso && <Revision caso={caso} cerrar={()=>abrir(undefined)}/>}
  </div>;
}

function Revision({caso:c,cerrar}:{caso:Caso;cerrar:()=>void}){
  const {puede}=useAuth();
  const acredita=puede(P.HISTORIA_ACREDITAR);
  const [accion,elegir]=useState(estados.slice(2).includes(c.estado)?'REABRIR':'REVISAR');
  const [propone,activar]=useState(false);
  const cache=useQueryClient();
  const guardar=useMutation({mutationFn:async(form:FormData)=>{
    const {motivo,evidencia,...datos}=Object.fromEntries(form);
    const propuesta=propone && accion==='REVISAR'?Object.fromEntries(Object.entries(datos).filter(([,v])=>v)):undefined;
    if(propuesta?.horas) Object.assign(propuesta,{horas:Number(propuesta.horas)});
    await api.post('/conciliacion/'+c.id+'/decision',{version:c.version,accion,motivo,evidencia,propuesta});
  },onSuccess:async()=>{await cache.invalidateQueries();cerrar()}});
  const p=c.periodo;
  const base=c.propuesta??p;
  return <Modal abierto titulo={'Revisión de '+texto(c.clase)} onCerrar={cerrar}>
    <form className="space-y-3 text-sm" onSubmit={e=>{e.preventDefault();guardar.mutate(new FormData(e.currentTarget))}}>
      {p && <p><Link className="underline" to={'/docentes/'+p.designacion.docenteId}>Ver legajo</Link> · {p.revista} · {p.horas && p.horas+' h · '}Revisión {p.revision}</p>}
      {c.solicitudId && <Link className="underline" to={'/solicitudes/'+c.solicitudId}>Consultar solicitud y cobertura aprobada</Link>}
      {c.item && <p>Revisá la fila {c.item.fila} en Importación. Para resolver debe estar aplicada.</p>}
      {c.propuesta && <p>Propuesta vigente · {Object.values(c.propuesta).join(' · ')}</p>}
      <details><summary>Últimos cambios</summary>{c.historial.map(h=><p key={h.version}>{fechaHora(h.fecha)} · {texto(h.datos.estado)} · {h.datos.motivo}</p>)}</details>
      {accion==='REABRIR' && !acredita?<Alerta tipo="info">Se requiere permiso de acreditación para reabrir.</Alerta>:<>
        <Campo etiqueta="Acción">{id=><Select id={id} value={accion} onChange={e=>elegir(e.target.value)}>
          {accion==='REABRIR'?<option value="REABRIR">Reabrir</option>:<>
            <option value="REVISAR">Revisar y guardar propuesta</option>
            {acredita && c.estado==='EN_REVISION' && <>
              <option value="RESOLVER">Resolver con evidencia</option>
              <option value="DESCARTAR">Descartar con justificación</option>
            </>}
          </>}
        </Select>}</Campo>
        {p && base && !['DEPENDENCIAS','INSTITUCION'].includes(c.clase) && !c.solicitudId && accion==='REVISAR' && <>
          <label><input type="checkbox" checked={propone} onChange={e=>activar(e.target.checked)}/> Proponer rectificación del período</label>
          {propone && <div className="grid grid-cols-2 gap-2">
            {c.clase==='LEGADO' && <>
              <label>Cargo según instrumento<Input name="cargoAcreditado" required maxLength={150} defaultValue={c.propuesta?.cargoAcreditado}/></label>
              <label>Materia acreditada<Input name="materiaAcreditada" maxLength={150} defaultValue={c.propuesta?.materiaAcreditada}/></label>
              <label>Carrera acreditada<Input name="carreraAcreditada" maxLength={150} defaultValue={c.propuesta?.carreraAcreditada}/></label>
            </>}
            <label>Alta<Input name="alta"  type="date" required defaultValue={base.alta.slice(0,10)}/></label>
            <label>Baja<Input name="baja" type="date" defaultValue={base.baja?.slice(0,10)}/></label>
            <label>Revista<Select name="revista" defaultValue={base.revista}>{['TITULAR','INTERINO','TRANSITORIO','SUPLENTE'].map(x=><option key={x}>{x}</option>)}</Select></label>
            {p.horas!=null && <label>Horas<Input name="horas" type="number" required min={1} max={30} defaultValue={base.horas}/></label>}
            <label>Disposición de alta<Input name="dispAlta" maxLength={50} defaultValue={base.dispAlta??''}/></label>
            <label>ID de oferta<Input name="ofertaId" defaultValue={base.ofertaId??''}/></label>
          </div>}
        </>}
        <label className="block">Motivo, sin información médica<Input name="motivo" required maxLength={300}/></label>
        <label className="block">Referencia de evidencia<Input name="evidencia" required={['RESOLVER','DESCARTAR'].includes(accion)} defaultValue={c.evidencia??''} maxLength={160}/></label>
        {guardar.error && <Alerta mensajes={mensajesError(guardar.error)}/>}
        <Boton type="submit" cargando={guardar.isPending}>Registrar decisión</Boton>
      </>}
    </form>
  </Modal>;
}
