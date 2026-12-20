import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, mensajesError } from '@/services/api';
import { Alerta, Boton, Cargando, Input, Select, Tarjeta } from '@/components/ui';

type Evento={id?:string;fecha:string;fechaHasta?:string;tipo:string;descripcion:string;sedeId?:string;prioridad:number;lectivo:boolean;administrativo:boolean;version?:number;motivo?:string;activo:boolean};
type Dia={fecha:string;tipos:string[];habil:boolean;lectivo:boolean;conflicto:boolean};
type Impacto={asistencias:number;solicitudes:number;conflictos:string[]};
export type Sede={id:string;nombre:string};
const nuevo=(fecha:string,sedeId?:string):Evento=>({fecha,sedeId,tipo:'FERIADO',descripcion:'',prioridad:0,lectivo:false,administrativo:false,activo:true});
export default function CalendarioAsistencia({desde,hasta,sedeId,sedes,editar}:{desde:string;hasta:string;sedeId:string;sedes:Sede[];editar:boolean}){
  const qc=useQueryClient();
  const [form,setForm]=useState<Evento>(nuevo(desde,sedeId));
  const [impacto,setImpacto]=useState<Impacto>();
  const [error,setError]=useState<string[]>();
  const [ocupado,setOcupado]=useState(false);
  const {data,isLoading,error:fallo}=useQuery({queryKey:['calendario',desde,hasta,sedeId],queryFn:async()=>
    (await api.get<{dias:Dia[];eventos:Evento[]}>('/calendario',{params:{desde,hasta,sedeId:sedeId||undefined}})).data});
  const iniciar=(e:Evento)=>{setForm(e);setImpacto(undefined);setError(undefined)};
  const cambiar=(p:Partial<Evento>)=>iniciar({...form,...p});
  async function enviar(){
    setOcupado(true);setError(undefined);
    const {id,fecha,fechaHasta,descripcion,tipo,sedeId:sede,version,activo,motivo,prioridad,administrativo,lectivo}=form;
    const body={fecha,fechaHasta:fechaHasta||undefined,descripcion,tipo,sedeId:sede||undefined,version,activo,motivo,prioridad,administrativo,lectivo};
    try{
      if(!impacto)setImpacto((await api.post('/calendario/impacto',body,{params:{id}})).data);
      else{
        if(id)await api.patch('/calendario/'+id,body);
        else await api.post('/calendario',body);
        iniciar(nuevo(desde,sedeId));
        await Promise.all(['calendario','asistencia'].map(k=>qc.invalidateQueries({queryKey:[k]})));
      }
    }catch(e){setError(mensajesError(e))}
    finally{setOcupado(false)}
  }
  if(isLoading)return <Cargando/>;
  if(fallo)return <Alerta mensajes={mensajesError(fallo)}/>;
  return <div className="grid gap-5 xl:grid-cols-[1fr_21rem]">
    <Tarjeta titulo={sedeId?'Calendario de la sede':'Calendario general'}>
      <div className="grid grid-cols-7 gap-1 text-xs">
        {['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><div key={d} className="pb-2 text-center text-slate-500">{d}</div>)}
        {data?.dias.map((d,i)=><button key={d.fecha} type="button" disabled={!editar||ocupado}
          style={i===0?{gridColumnStart:new Date(desde).getUTCDay()||7}:undefined}
          className={'min-h-20 overflow-hidden rounded-md p-1 text-left align-top '+(d.conflicto?'bg-rose-100':d.tipos.length?'bg-amber-50':d.habil?'bg-slate-50':'bg-slate-100 text-slate-500')}
          onClick={()=>iniciar(nuevo(d.fecha,sedeId))}>
          <strong>{Number(d.fecha.slice(-2))}</strong>
          <span className="mt-1 block break-words text-[10px]">{d.conflicto?'REVISAR':d.tipos.join(' · ')}</span>
        </button>)}
      </div>
      <p className="my-3 text-xs text-slate-500">La grilla muestra el ámbito elegido. La lista incluye los eventos específicos de sede.</p>
      {data?.eventos.map(e=><div key={e.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm">
        <div><b>{e.descripcion}</b> · {e.fecha.slice(0,10)}{e.fechaHasta?' al '+e.fechaHasta.slice(0,10):''}
          <div className="text-xs text-slate-500">{e.tipo} · {sedes.find(s=>s.id===e.sedeId)?.nombre??'General'} · prioridad {e.prioridad} · v{e.version}</div>
        </div>
        {editar&&<Boton variante="fantasma" disabled={ocupado} onClick={()=>iniciar({...e,fecha:e.fecha.slice(0,10),fechaHasta:e.fechaHasta?.slice(0,10),motivo:''})}>Editar</Boton>}
      </div>)}
    </Tarjeta>
    {editar&&<Tarjeta titulo={form.id?'Editar evento':'Nuevo evento'}>
      <form onSubmit={e=>{e.preventDefault();void enviar()}}>
      <fieldset disabled={ocupado} className="space-y-3 text-sm">
        <label className="block">Motivo del evento<Input required maxLength={200} value={form.descripcion} onChange={e=>cambiar({descripcion:e.target.value})}/></label>
        <Select aria-label="Tipo de evento" value={form.tipo} onChange={e=>cambiar({tipo:e.target.value})}>
          {['FERIADO','ASUETO','RECESO','JORNADA','PARO','EXCEPCION'].map(t=><option key={t}>{t}</option>)}
        </Select>
        <label className="block">Desde<Input required type="date" value={form.fecha} onChange={e=>cambiar({fecha:e.target.value})}/></label>
        <label className="block">Hasta, inclusive<Input type="date" min={form.fecha} value={form.fechaHasta??''} onChange={e=>cambiar({fechaHasta:e.target.value})}/></label>
        <Select aria-label="Ámbito" value={form.sedeId??''} onChange={e=>cambiar({sedeId:e.target.value})}>
          <option value="">Toda la institución</option>{sedes.map(s=><option value={s.id} key={s.id}>{s.nombre}</option>)}
        </Select>
        <label className="block">Prioridad de 0 a 100<Input required type="number" min={0} max={100} value={form.prioridad} onChange={e=>cambiar({prioridad:Number(e.target.value)})}/></label>
        <label className="block"><input type="checkbox" checked={form.administrativo} onChange={e=>cambiar({administrativo:e.target.checked})}/> Hay actividad administrativa</label>
        <label className="block"><input type="checkbox" checked={form.lectivo} onChange={e=>cambiar({lectivo:e.target.checked})}/> Hay actividad lectiva</label>
        {form.id&&<><Input placeholder="Motivo de la corrección" required value={form.motivo??''} onChange={e=>cambiar({motivo:e.target.value})}/>
        <label className="block"><input type="checkbox" checked={!form.activo} onChange={e=>cambiar({activo:!e.target.checked})}/> Retirar este evento</label></>}
        {impacto&&<Alerta tipo="info">{impacto.asistencias} registros y {impacto.solicitudes} licencias para revisar.
          {!!impacto.conflictos.length&&<p>Fechas contradictorias · {impacto.conflictos.join(', ')}</p>}</Alerta>}
        <Alerta mensajes={error}/>
        <Boton cargando={ocupado} type="submit">{impacto?'Confirmar cambio':'Ver impacto'}</Boton>
        <Boton type="button" variante="fantasma" onClick={()=>iniciar(nuevo(desde,sedeId))}>Limpiar</Boton>
      </fieldset>
      </form>
    </Tarjeta>}
  </div>
}
