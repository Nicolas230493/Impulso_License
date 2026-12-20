// SPEC-003 por HTTP: permisos por rol, bloqueos del preflight, cierre/reapertura/recierre, 409 de mes cerrado,
// simulación y libro de saldos. Seed sintético: los meses con horarios del seed tienen pendientes (se bloquean);
// junio de 2011 no tiene designaciones y se cierra con advertencia confirmada.
import assert from 'node:assert/strict';
import {loginCompleto} from './primer-ingreso.mjs';
const api=process.env.API_URL;
assert.equal(process.env.NODE_ENV,'test');
assert.equal(api,'http://127.0.0.1:'+process.env.PORT+'/api');
async function req(token,method,path,body){
  const headers={'Content-Type':'application/json','X-Requested-With':'EduLicencias'};
  if(token)headers.Authorization='Bearer '+token;
  const r=await fetch(api+path,{method,headers,body:JSON.stringify(body)});
  return {status:r.status,data:r.status===204?null:await r.json()};
}
const login=async email=>(await loginCompleto(req,email,process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
const t={};
for(const [k,email] of Object.entries({secretaria:'secretaria@demo.edu.ar',direccion:'direccion@demo.edu.ar',admin:'admin@demo.edu.ar',
  laura:'laura.garcia@demo.edu.ar',martin:'martin.fernandez@demo.edu.ar',supervisor:'representante@demo.edu.ar'}))t[k]=await login(email);
async function verificar(token,method,path,body,status=200){
  const r=await req(token,method,path,body);
  assert.equal(r.status,status,JSON.stringify(r.data));
  console.log('✔',method,path.replace(/[0-9a-f-]{36}/g,':id').split('?')[0],status);
  return r.data;
}
const iso=n=>{const d=new Date();d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};

// Tablero y preflight: el docente no ve cierres; el supervisor solo consulta.
await verificar(t.laura,'GET','/cierres?anio=2026',undefined,403);
const tablero=await verificar(t.supervisor,'GET','/cierres?anio=2026');
assert.equal(tablero.length,12);assert(tablero.every(m=>m.estado==='ABIERTO'&&!m.materializado));
await verificar(t.supervisor,'POST','/cierres/cerrar',{anio:2011,mes:6,version:0,motivo:'Sin permiso'},403);
const bloqueado=await verificar(t.secretaria,'POST','/cierres/preflight',{anio:2026,mes:3});
assert(bloqueado.bloqueantes.some(b=>b.codigo==='PENDIENTES_DE_REGISTRO'));
const rechazo=await verificar(t.secretaria,'POST','/cierres/cerrar',{anio:2026,mes:3,version:0,motivo:'Cierre con pendientes'},422);
assert(rechazo.bloqueantes.length);
await verificar(t.secretaria,'POST','/cierres/preflight',{anio:2026,mes:13},400);

// Cierre con advertencia confirmada, idempotencia por versión y protección del mes.
const pf=await verificar(t.secretaria,'POST','/cierres/preflight',{anio:2011,mes:6});
assert.deepEqual([pf.bloqueantes.length,pf.advertencias.map(a=>a.codigo)],[0,['SIN_OBLIGACIONES']]);
await verificar(t.secretaria,'POST','/cierres/cerrar',{anio:2011,mes:6,version:0,motivo:'Cierre sintético'},422);
const cerrado=await verificar(t.secretaria,'POST','/cierres/cerrar',{anio:2011,mes:6,version:0,motivo:'Cierre sintético',confirmarAdvertencias:true},201);
assert.deepEqual([cerrado.estado,cerrado.revision,cerrado.version],['CERRADO',1,2]);
await verificar(t.secretaria,'POST','/cierres/cerrar',{anio:2011,mes:6,version:0,motivo:'Doble envío',confirmarAdvertencias:true},409);
const feriado=await verificar(t.admin,'POST','/calendario',{fecha:'2011-06-15',tipo:'ASUETO',descripcion:'Asueto en mes cerrado'},409);
assert.match(feriado.message,/2011-06 está cerrado/);

// Reapertura: separada de quien cierra; motivo y versión obligatorios.
const id=cerrado.id;
await verificar(t.secretaria,'POST',`/cierres/${id}/reabrir`,{version:2,motivo:'Sin permiso'},403);
await verificar(t.direccion,'POST',`/cierres/${id}/reabrir`,{version:2},400);
await verificar(t.direccion,'POST',`/cierres/${id}/reabrir`,{version:1,motivo:'Versión vieja'},409);
const reabierto=await verificar(t.direccion,'POST',`/cierres/${id}/reabrir`,{version:2,motivo:'Corrección sintética',instrumento:'Disposición 1/11'},201);
assert.equal(reabierto.estado,'REABIERTO');
const asueto=await verificar(t.admin,'POST','/calendario',{fecha:'2011-06-15',tipo:'ASUETO',descripcion:'Asueto tras reapertura'},201);
await verificar(t.direccion,'POST',`/cierres/${id}/recerrar`,{version:3,motivo:'Sin permiso',confirmarAdvertencias:true},403);
const recerrado=await verificar(t.secretaria,'POST',`/cierres/${id}/recerrar`,{version:3,motivo:'Recierre sintético',confirmarAdvertencias:true},201);
assert.equal(recerrado.revision,2);assert.equal(recerrado.diferencias.calendario,true);
const detalle=await verificar(t.supervisor,'GET',`/cierres/${id}`);
assert.deepEqual([detalle.eventos.length,detalle.revisiones.length,detalle.revisiones[0].revision],[3,2,1]);
assert(detalle.revisiones[1].resumen.fuentes.eventos.some(e=>e.startsWith(asueto.id)));
await verificar(t.supervisor,'GET',`/cierres/${id}/revisiones/2/diferencias`);
await verificar(t.supervisor,'GET',`/cierres/${id}/revisiones/9/diferencias`,undefined,404);

// Simulación y libro de saldos de una solicitud propia; terceros no la ven.
const nom=(await req(t.secretaria,'GET','/nomenclador')).data;
const motivo=nom.motivos.find(m=>m.codigo==='1.1');
const yo=(await req(t.laura,'GET','/docentes/yo')).data;
const s=await verificar(t.laura,'POST','/solicitudes',{motivoId:motivo.id,designacionIds:yo.designaciones.map(d=>d.id),fechaDesde:iso(200),fechaHasta:iso(202),motivo:'Prueba sintética'},201);
const sim=await verificar(t.laura,'GET',`/solicitudes/${s.id}/simulacion`);
assert.equal(sim.reglas.length,yo.designaciones.length);assert(sim.reglas.every(r=>r.congelada));
assert.equal(sim.periodos.incidenciaCivil.reduce((n,x)=>n+x.dias,0),3);
await verificar(t.laura,'GET',`/solicitudes/${s.id}/conflictos`);
await verificar(t.martin,'GET',`/solicitudes/${s.id}/simulacion`,undefined,404);
const libro=await verificar(t.laura,'GET',`/nomenclador/saldos/${yo.id}/movimientos`);
assert(Array.isArray(libro.movimientos));
await verificar(t.martin,'GET',`/nomenclador/saldos/${yo.id}/movimientos`,undefined,403);
