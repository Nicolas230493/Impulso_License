import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, mensajesError } from '@/services/api';
import { Alerta, Boton, Campo, Input, Modal, Select } from '@/components/ui';
import type { Designacion, PeriodoLaboral } from '@/types';
import { hoyISO, isoInput, REVISTA, fecha } from '@/utils/formato';

export default function HistorialLaboral({docenteId,filas,gestiona,acredita}:{
  docenteId:string; filas:Designacion[]; gestiona:boolean; acredita:boolean;
}) {
  const cache=useQueryClient();
  const [corte,setCorte]=useState(hoyISO());
  const [edicion,setEdicion]=useState<{d:Designacion;p?:PeriodoLaboral}>();
  const [errores,setErrores]=useState<string[]>();
  const [avisos,setAvisos]=useState<string[]>([]);
  const [guardando,setGuardando]=useState(false);
  const {d,p}=edicion??{};
  return <details className="p-4">
    <summary className="cursor-pointer font-medium">Períodos de servicio y reingresos</summary>
    <Campo etiqueta="Vigencia al día">{i=><Input id={i} type="date" required value={corte} onChange={e=>setCorte(e.target.value)}/>}</Campo>
    {avisos.map(x=><p key={x} role="status" className="text-amber-800">{x}</p>)}
    {filas.map(g=><div key={g.id} className="border-b py-3">
      <strong>{g.espacio?.nombre??g.cargo.nombre}</strong>
      {g.periodos?.map(t=><div key={t.id} className="flex flex-wrap items-center gap-3 py-1">
        <span>{fecha(t.alta)} – {t.baja?fecha(t.baja):'Abierto'}</span>
        <span>{t.contexto?.fuente==='legacy'?'Datos históricos pendientes de acreditar':REVISTA[t.revista]} {t.horas?`· ${t.horas} h`:''}</span>
        {corte>=isoInput(t.alta)&&(!t.baja||corte<=isoInput(t.baja))&&<strong>Vigente al corte</strong>}
        {gestiona&&acredita&&<Boton variante="secundario" onClick={()=>{setErrores(undefined);setEdicion({d:g,p:t})}}>Rectificar</Boton>}
      </div>)}
      {gestiona&&<Boton variante="fantasma" onClick={()=>{setErrores(undefined);setEdicion({d:g})}}>Agregar período</Boton>}
    </div>)}
    {d&&<Modal abierto titulo={p?'Rectificar período':'Nuevo período'} onCerrar={()=>setEdicion(undefined)}>
      <form className="space-y-3" onSubmit={async e=>{
        e.preventDefault();
        const valores=Object.fromEntries(new FormData(e.currentTarget));
        const cuerpo={...valores,baja:valores.baja||undefined,horas:valores.horas?Number(valores.horas):undefined};
        const url=`/designaciones/${d.id}/periodos`;
        setGuardando(true);
        try{
          const r=p?await api.put(url+'/'+p.id,cuerpo):await api.post(url,cuerpo);
          await cache.invalidateQueries({queryKey:['docente',docenteId]});
          setAvisos(r.data.avisos??[]);setEdicion(undefined);
        }catch(err){setErrores(mensajesError(err))}finally{setGuardando(false)}
      }}>
        <Alerta mensajes={errores}/>
        <Campo etiqueta="Alta">{i=><Input id={i} name="alta" type="date" required defaultValue={p?isoInput(p.alta):''}/>}</Campo>
        <Campo etiqueta="Baja inclusive">{i=><Input id={i} name="baja" type="date" defaultValue={p?isoInput(p.baja):''}/>}</Campo>
        <Campo etiqueta="Revista">{i=><Select id={i} name="revista" required defaultValue={p?.revista??''}><option value="">Seleccione…</option>{Object.entries(REVISTA).filter(([k])=>k!=='PROVISIONAL').map(([k,v])=><option key={k} value={k}>{v}</option>)}</Select>}</Campo>
        {d.cargo.tipo==='HORAS_CATEDRA'&&<Campo etiqueta="Horas cátedra">{i=><Input id={i} name="horas" type="number" min={1} max={30} required defaultValue={p?.horas??''}/>}</Campo>}
        <Campo etiqueta="Disposición de alta">{i=><Input id={i} name="dispAlta" defaultValue={p?.dispAlta??''}/>}</Campo>
        <Campo etiqueta="Disposición de baja">{i=><Input id={i} name="dispBaja" defaultValue={p?.dispBaja??''}/>}</Campo>
        {p&&<Campo etiqueta="Motivo de rectificación">{i=><Input id={i} name="motivoCambio" required/>}</Campo>}
        <Boton type="submit" cargando={guardando}>Guardar período</Boton>
      </form>
    </Modal>}
  </details>
}

