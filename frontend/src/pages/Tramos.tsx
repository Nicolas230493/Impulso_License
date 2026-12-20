import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { CoberturaLaboral } from '@/types';
import { fecha } from '@/utils/formato';
import { api, mensajesError } from '@/services/api';
import { Alerta, Boton, Cargando, Tarjeta } from '@/components/ui';

type Fila = Pick<CoberturaLaboral,'designacionId'|'tramos'> & {
  docente?: {apellido:string;nombre:string};
  advertencia?:string|null;
  requiereRevision?:boolean;
};

export function Tramos({filas}:{filas:Fila[]}) {
  if(!filas.length) return <p>Sin designaciones en esta consulta.</p>;
  return <ul className="divide-y text-sm">{filas.map(f=><li key={f.designacionId} className="py-3">
    <strong>{f.docente && f.docente.apellido+', '+f.docente.nombre+' · '}Designación {f.designacionId.slice(0,8)}</strong>
    {(f.advertencia || f.requiereRevision) && <p className="text-amber-800">{f.advertencia ?? 'Requiere revisión antes de autorizar'}</p>}
    {f.tramos.map(t=><p key={t.desde} className="mt-1">
      {fecha(t.desde)} – {fecha(t.hasta)} · {t.dias} d · {t.pendiente
        ? <span className="text-amber-800">{t.pendiente.replaceAll('_',' ')}</span>
        : [t.materia ?? t.cargo,t.revista,t.horas && t.horas+' h','Revisión '+t.revision].filter(Boolean).join(' · ')}
    </p>)}
  </li>)}</ul>;
}

export function TramosMensuales({anio,mes}:{anio:string;mes:string}) {
  const [abierto,ver]=useState(false);
  const [pagina,ir]=useState(1);
  const q=useQuery({queryKey:['secretaria','tramos',anio,mes,pagina],enabled:abierto,
    queryFn:async()=>(await api.get<Fila[]>('/secretaria/documentos/planilla-mensual/tramos',{params:{anio,mes,pagina}})).data});
  return <Tarjeta><details onToggle={e=>ver(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Revisar tramos del mes antes de emitir</summary>
    {q.error?<Alerta mensajes={mensajesError(q.error)}/>:q.data?<Tramos filas={q.data}/>:<Cargando/>}
    <Boton variante="fantasma" disabled={pagina===1} onClick={()=>ir(pagina-1)}>Anterior</Boton>
    Página {pagina}
    <Boton variante="fantasma" disabled={q.data?.length!==50} onClick={()=>ir(pagina+1)}>Siguiente</Boton>
  </details></Tarjeta>;
}
