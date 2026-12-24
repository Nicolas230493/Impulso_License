import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alerta, Boton, Campo, Cargando, Input, Modal, Select, Tarjeta, Textarea } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { api, mensajesError } from '@/services/api';
import { P } from '@/utils/permisos';

const ruta = '/secretaria/acreditaciones';
const campos = {
  titulo:'Título de la fuente', autoridad:'Autoridad emisora', referencia:'Referencia documental',
  version:'Versión o huella', seccion:'Página o sección', ambito:'Ámbito de aplicación', procedencia:'Identificador del archivo privado',
};
const fecha = (valor:string|null) => valor?.slice(0,10) ?? 'abierta';
interface Revision {
  id:string; tipo:string; estado:string; sintetica:boolean; siguiente:{id:string}|null; anteriorId:string|null;
  actorId:string; fecha:string; fundamento:string; desde:string; hasta:string|null;
  fuente:Record<keyof typeof campos,string>; plantilla:string; reglas:string;
  articulo:{ codigo:string; articulo:string; escalafon:string; reglaId:string; regimenId:string; version:number }|null;
}
interface Contexto {
  contrato:{plantilla:string; reglas:string};
  reglas:Array<{id:string; version:number; vigenciaDesde:string; vigenciaHasta:string|null;
    variante:{codigo:string; encuadreLegal:string|null; revistas:string[]; motivo:{regimen:{codigo:string}}}}>;
}
const acciones = [
  {estado:'REVISADA', texto:'Revisar', permiso:P.DOCUMENTOS_REVISAR, origen:['PENDIENTE_REVISION']},
  {estado:'OBSERVADA', texto:'Observar', permiso:P.DOCUMENTOS_REVISAR, origen:['PENDIENTE_REVISION','REVISADA','ACREDITADA']},
  {estado:'ACREDITADA', texto:'Acreditar', permiso:P.DOCUMENTOS_ACREDITAR, origen:['REVISADA']},
  {estado:'ACTIVA', texto:'Activar', permiso:P.DOCUMENTOS_ACTIVAR, origen:['ACREDITADA']},
  {estado:'SUSTITUIDA', texto:'Cerrar vigencia', permiso:P.DOCUMENTOS_ACTIVAR, origen:['ACTIVA']},
];

export function Acreditaciones() {
  const [tipo, seleccionar] = useState('IL1');
  return <div className="space-y-4">
    <Tarjeta titulo="Fuentes, plantillas y reglas de presentación">
      <Campo etiqueta="Documento">{id=><Select id={id} value={tipo} onChange={e=>seleccionar(e.target.value)}>
        <option value="IL1">IL-01</option><option value="IL2">IL-02</option><option value="CONSTANCIA">Constancia de servicios</option><option value="DISPOSICION">Disposición de licencia</option>
      </Select>}</Campo>
      <p className="mt-2 text-sm text-slate-600">La revisión y la acreditación requieren responsables distintos. Cada decisión queda registrada. No adjunte datos de agentes ni documentación médica.</p>
    </Tarjeta>
    <Revisiones key={tipo} tipo={tipo} />
  </div>;
}

function Revisiones({tipo}:{tipo:string}) {
  const { puede }=useAuth();
  const qc=useQueryClient();
  const [reglaId,elegir]=useState('');
  const [decision,decidir]=useState<{revision:Revision; accion:typeof acciones[number]}>();
  const [historia,verHistoria]=useState(false);
  const lista=useQuery({queryKey:['secretaria','acreditaciones',tipo],
    queryFn:async()=>(await api.get<Revision[]>(ruta,{params:{tipo}})).data});
  const contexto=useQuery({queryKey:['secretaria','contexto',tipo],enabled:puede(P.DOCUMENTOS_PREPARAR),
    queryFn:async()=>(await api.get<Contexto>(ruta+'/contexto/'+tipo)).data});
  const regla=contexto.data?.reglas.find(r=>r.id===reglaId);
  const guardar=useMutation({
    mutationFn:({url,datos}:{url:string;datos:object})=>api.post(url,datos),
    onSuccess:()=>{decidir(undefined);elegir('');qc.invalidateQueries({queryKey:['secretaria']});},
  });
  function enviar(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos=Object.fromEntries(new FormData(e.currentTarget));
    if (!datos.hasta) delete datos.hasta;
    if (decision) {
      guardar.mutate({url:ruta+'/'+decision.revision.id+'/decisiones',datos:{...datos,estado:decision.accion.estado}});
    } else if (contexto.data && (!reglaId || regla)) {
      const form=e.currentTarget;
      guardar.mutate({url:ruta,datos:{...datos,tipo,...contexto.data.contrato,...(regla && {reglaId,codigo:regla.variante.codigo})}},
        {onSuccess:()=>form.reset()});
    }
  }
  return <>
    {contexto.error && <Alerta mensajes={mensajesError(contexto.error)}/>}
    {contexto.data && <Tarjeta titulo="Preparar una versión">
      <form onSubmit={enviar} className="space-y-3 text-sm">
        <p className="break-words">{contexto.data.contrato.plantilla} · {contexto.data.contrato.reglas}</p>
        {tipo!=='CONSTANCIA' && <Campo etiqueta="Objeto de la revisión">{id=><Select id={id} value={reglaId} onChange={e=>elegir(e.target.value)}>
          <option value="">Plantilla, identidad institucional, serie y reglas de presentación</option>
          {contexto.data!.reglas.map(r=><option key={r.id} value={r.id}>{r.variante.motivo.regimen.codigo} · {r.variante.codigo} · v{r.version} · {fecha(r.vigenciaDesde)} – {fecha(r.vigenciaHasta)}</option>)}
        </Select>}</Campo>}
        {regla && <Alerta tipo="info">El nomenclador indica {regla.variante.encuadreLegal || 'artículo pendiente'} · {regla.variante.revistas.join(', ') || 'sin restricción de revista'}. Coteje el artículo con una fuente independiente.</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {regla && <>
            <Campo etiqueta="Artículo de la fuente">{id=><Input id={id} name="articulo" required maxLength={50}/>}</Campo>
            <Campo etiqueta="Escalafón">{id=><Select id={id} name="escalafon" required defaultValue="">
              <option value="">Seleccione</option><option value="DOCENTE">Docente</option><option value="NO_DOCENTE">Administración o servicios</option>
            </Select>}</Campo>
          </>}
          {Object.entries(campos).map(([nombre,etiqueta])=><Campo key={nombre} etiqueta={etiqueta}>{id=><Input id={id} name={nombre} required/>}</Campo>)}
          <Campo etiqueta="Vigente desde">{id=><Input id={id} type="date" name="desde" required/>}</Campo>
          <Campo etiqueta="Vigente hasta (opcional)">{id=><Input id={id} type="date" name="hasta"/>}</Campo>
        </div>
        <Fundamento/>
        {guardar.error && !decision && <Alerta mensajes={mensajesError(guardar.error)}/>}
        <Boton type="submit" cargando={guardar.isPending}>Enviar a revisión</Boton>
      </form>
    </Tarjeta>}
    <Tarjeta titulo="Decisiones documentales" acciones={<label className="text-sm"><input type="checkbox" checked={historia} onChange={e=>verHistoria(e.target.checked)}/> Mostrar historial completo</label>}>
      {lista.isLoading ? <Cargando/> : lista.error ? <Alerta mensajes={mensajesError(lista.error)}/> :
        !lista.data?.length ? <p>Sin fuentes en revisión para este documento.</p> :
        lista.data.filter(r=>historia || !r.siguiente).map(r=><article key={r.id} className="space-y-2 border-b border-slate-200 py-3 text-sm break-words">
          <strong>{r.sintetica && 'MUESTRA · '}{r.estado.replaceAll('_',' ')} · {r.articulo ? r.articulo.codigo+' · Art. '+r.articulo.articulo+' · '+r.articulo.escalafon+' · v'+r.articulo.version : r.plantilla}</strong>
          <p>{r.fuente.titulo} · {r.fuente.referencia} · {fecha(r.desde)} – {fecha(r.hasta)}</p>
          <details><summary className="cursor-pointer text-indigo-700">Fuente y fundamento</summary>
            {Object.entries(campos).map(([k,v])=><p key={k}>{v} · {r.fuente[k as keyof typeof campos]}</p>)}
            <p>{r.plantilla} · {r.reglas}</p>
            {r.articulo && <p>Régimen {r.articulo.regimenId} · Regla {r.articulo.reglaId}</p>}
            <p>{r.fundamento} · {new Date(r.fecha).toLocaleString('es-AR')} · Responsable {r.actorId}</p>
            <p>Revisión {r.id}{r.anteriorId && ' · Anterior '+r.anteriorId}</p>
          </details>
          {!r.siguiente && <div className="flex gap-2">{acciones.filter(x=>x.origen.includes(r.estado) && puede(x.permiso)).map(accion=>
            <Boton key={accion.estado} variante="secundario" onClick={()=>{guardar.reset();decidir({revision:r,accion});}}>{accion.texto}</Boton>)}</div>}
        </article>)}
    </Tarjeta>
    <Modal abierto={!!decision} titulo={decision?.accion.texto ?? ''} onCerrar={()=>decidir(undefined)}>
      {decision && <form className="space-y-3" onSubmit={enviar}>
        <p>{decision.revision.sintetica && 'MUESTRA · '}{decision.revision.fuente.referencia} · {decision.revision.fuente.version}</p>
        {decision.accion.estado==='SUSTITUIDA' && <Campo etiqueta="Último día de vigencia">{id=><Input id={id} name="hasta" type="date" required/>}</Campo>}
        <Fundamento/>
        {guardar.error && <Alerta mensajes={mensajesError(guardar.error)}/>}
        <Boton type="submit" cargando={guardar.isPending}>Confirmar decisión</Boton>
      </form>}
    </Modal>
  </>;
}

function Fundamento() {
  return <Campo etiqueta="Fundamento y evidencia">{id=><Textarea id={id} name="fundamento" minLength={5} maxLength={500} required/>}</Campo>;
}
