// SPEC-004 por HTTP: vista previa con validación, borrador, emisión con folio sobre un mes cerrado sin novedades
// (junio de 2011 del seed sintético), descarga verificada por hash, permisos, rectificación, anulación e idempotencia.
import fixtures from './acreditacion004b.cjs';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {loginCompleto} from './primer-ingreso.mjs';
const api=process.env.API_URL;
assert.equal(process.env.NODE_ENV,'test');
assert.equal(api,'http://127.0.0.1:'+process.env.PORT+'/api');
const cabeceras=token=>({'Content-Type':'application/json','X-Requested-With':'EduLicencias',...(token?{Authorization:'Bearer '+token}:{})});
async function req(token,method,path,body){
  const r=await fetch(api+path,{method,headers:cabeceras(token),body:JSON.stringify(body)});
  return {status:r.status,data:r.status===204?null:await r.json()};
}
async function binario(token,path){
  const r=await fetch(api+path,{headers:cabeceras(token)});
  return {status:r.status,headers:r.headers,buffer:Buffer.from(await r.arrayBuffer())};
}
const login=async email=>(await loginCompleto(req,email,process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
const t={};
for(const [k,email] of Object.entries({secretaria:'secretaria@demo.edu.ar',direccion:'direccion@demo.edu.ar',admin:'admin@demo.edu.ar',laura:'laura.garcia@demo.edu.ar'}))t[k]=await login(email);
async function verificar(token,method,path,body,status=200){
  const r=await req(token,method,path,body);
  assert.equal(r.status,status,JSON.stringify(r.data));
  console.log('✔',method,path.replace(/[0-9a-f-]{36}/g,':id').split('?')[0],status);
  return r.data;
}
const sha=b=>createHash('sha256').update(b).digest('hex');

// Vista previa con estados por fila y conteos; el docente no accede.
const prev=await verificar(t.secretaria,'GET','/secretaria/documentos/il/il2?anio=2026&mes=3');
assert(Array.isArray(prev.candidatas)&&typeof prev.conteos.candidatas==='number');
assert.equal(prev.conteos.candidatas,prev.conteos.incluidas+prev.conteos.excluidas);
assert(prev.candidatas.every(c=>['VALIDA','ADVERTENCIA','OBSERVADA'].includes(c.estado)&&c.hallazgos.every(h=>h.campo&&h.fuente&&h.accion)));
// Seed sin catálogo acreditado: ninguna fila es emitible ni se valida contra sí misma.
assert.equal(prev.conteos.incluidas,0,JSON.stringify(prev.conteos));
await verificar(t.laura,'GET','/secretaria/documentos/il/il2?anio=2026&mes=3',undefined,403);
const borrador=await binario(t.secretaria,'/secretaria/documentos/il/il2/pdf?anio=2026&mes=3');
assert.equal(borrador.status,200); assert.match(borrador.headers.get('content-disposition'),/BORRADOR/);
console.log('✔ borrador PDF');

// El alta directa de referencias fue retirada. Ni administración ni secretaría reciben facultades nuevas.
await verificar(t.secretaria,'GET','/secretaria/catalogo-il?planilla=IL2');
await verificar(t.secretaria,'POST','/secretaria/catalogo-il',{planilla:'IL2',codigo:'2.1.1',articulo:'1',vigenciaDesde:'2011-01-01',fuente:'Sin permiso'},404);
await verificar(t.admin,'POST','/secretaria/catalogo-il',{planilla:'IL2',codigo:'2.1.1',articulo:'1',vigenciaDesde:'2011-01-01'},404);
await verificar(t.laura,'GET','/secretaria/catalogo-il',undefined,403);

// Emisión: exige clave, mes cerrado y permiso.
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6},400);
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave:randomUUID()},409);
await verificar(t.laura,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave:randomUUID()},403);
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il3',{anio:2011,mes:6,clave:randomUUID()},400);
// Con npm run test:e2e la suite cierre003 ya cerró junio de 2011 en la misma base.
const junio=(await verificar(t.secretaria,'GET','/cierres?anio=2011'))[5];
if(junio.estado!=='CERRADO'){
  await verificar(t.secretaria,'POST','/cierres/preflight',{anio:2011,mes:6});
  await verificar(t.secretaria,'POST','/cierres/cerrar',{anio:2011,mes:6,version:junio.version??0,motivo:'Cierre sintético SPEC-004',confirmarAdvertencias:true},201);
}
const intento={anio:2011,mes:6,clave:randomUUID()};
const bloqueada=await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',intento,409);
assert.equal(bloqueada.codigo,'EMISION_BLOQUEADA');
assert.equal(bloqueada.conteos.candidatas,0);
assert.match(bloqueada.puerta.bloqueos.join(' '),/plantilla.*catálogo/);
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{...intento,habilitada:true},400);
await verificar(t.admin,'POST','/secretaria/acreditaciones',fixtures.evidencia('IL2'),403);
await verificar(t.secretaria,'POST','/secretaria/acreditaciones/'+randomUUID()+'/decisiones',{estado:'ACREDITADA',fundamento:'Sin permiso'},403);
await fixtures.escenarioHttp();
const catalogo=await verificar(t.secretaria,'GET','/secretaria/catalogo-il?planilla=IL2');
assert(catalogo.some(c=>c.codigo==='002/A'&&c.estado==='ACTIVA'&&c.revision.sintetica));
const clave=randomUUID();
const e1=await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave},201);
assert.equal(e1.snapshot.acreditacion.muestra,true);
assert.deepEqual([e1.estado,e1.folio,e1.snapshot.filas.length,e1.snapshot.conteos.candidatas],['LISTO',1,0,0]);
const again=await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave},201);
assert.equal(again.id,e1.id,'reintento idempotente');
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave:randomUUID()},409);
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il1',{anio:2011,mes:6,clave},409);

// Descarga: bytes con hash declarado; registro de acceso; permisos y ruta genérica de archivos cerrada.
const d=await binario(t.secretaria,`/secretaria/emisiones/${e1.id}/archivo`);
assert.equal(d.status,200); assert.equal(sha(d.buffer),d.headers.get('x-documento-sha256'));
assert.equal(d.headers.get('cache-control'),'private, no-store');
assert.equal(d.buffer.subarray(0,4).toString(),'%PDF');
console.log('✔ descarga verificada');
assert.equal((await binario(t.laura,`/secretaria/emisiones/${e1.id}/archivo`)).status,403);
const det=await verificar(t.secretaria,'GET',`/secretaria/emisiones/${e1.id}`);
assert.equal(det.accesos,1); assert.equal(det.clave,undefined);
assert.equal((await binario(t.secretaria,`/archivos/${det.archivoId}`)).status,403);
await verificar(t.secretaria,'GET','/secretaria/emisiones/no-es-uuid',undefined,400);
await verificar(t.secretaria,'GET',`/secretaria/emisiones/${randomUUID()}`,undefined,404);

// Rectificación con motivo y anulación; el historial conserva ambas versiones.
await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave:randomUUID(),rectificaId:e1.id},400);
const e2=await verificar(t.secretaria,'POST','/secretaria/emisiones/il/il2',{anio:2011,mes:6,clave:randomUUID(),rectificaId:e1.id,motivo:'Rectificación sintética'},201);
assert.deepEqual([e2.folio,e2.rectificaId],[2,e1.id]);
await verificar(t.secretaria,'POST',`/secretaria/emisiones/${e2.id}/anular`,{motivo:'x'},400);
const an=await verificar(t.secretaria,'POST',`/secretaria/emisiones/${e2.id}/anular`,{motivo:'Anulación sintética de prueba'});
assert.equal(an.estado,'ANULADO');
const hist=await verificar(t.secretaria,'GET','/secretaria/emisiones?tipo=IL2&anio=2011&mes=6');
assert.deepEqual(hist.documentos.map(x=>[x.folio,x.estado]),[[2,'ANULADO'],[1,'LISTO']]);
assert.equal(sha((await binario(t.secretaria,`/secretaria/emisiones/${e1.id}/archivo`)).buffer),sha(d.buffer),'el original no cambió');
await verificar(t.laura,'GET','/secretaria/emisiones?tipo=IL2',undefined,403);
const propias=await verificar(t.laura,'GET','/secretaria/emisiones');
assert.deepEqual(propias.documentos,[]);
console.log('SPEC-004 HTTP: todo OK');
