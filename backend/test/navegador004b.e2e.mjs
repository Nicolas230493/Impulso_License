// D4B-22. Ejecutar con ejecutar-e2e.mjs, una base recién sembrada y el build de frontend.
// Se usa Chrome instalado, un perfil temporal y una tubería local, sin exponer puertos de depuración.
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as esperar} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import {preview} from '../../frontend/node_modules/vite/dist/node/index.js';
import verificar from './destino.cjs';
import fixtures from './acreditacion004b.cjs';
import {loginCompleto} from './primer-ingreso.mjs';

const db=new PrismaClient();
try {await verificar(db)} finally {await db.$disconnect()}
const api=process.env.API_URL;
assert.equal(api,'http://127.0.0.1:'+process.env.PORT+'/api');
async function req(token,method,path,body){
  const r=await fetch(api+path,{method,headers:{'Content-Type':'application/json','X-Requested-With':'EduLicencias',
    ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  return {status:r.status,data:r.status===204?null:await r.json()};
}
const email='secretaria@demo.edu.ar',password=process.env.SEED_ADMIN_PASSWORD;
const token=(await loginCompleto(req,email,password)).data.accessToken;
const mes=(await req(token,'GET','/cierres?anio=2011')).data[5];
if(mes.estado!=='CERRADO') assert.equal((await req(token,'POST','/cierres/cerrar',
  {anio:2011,mes:6,version:mes.version??0,motivo:'Ensayo de navegador',confirmarAdvertencias:true})).status,201);
const web=await preview({configFile:false,root:'../frontend',preview:{host:'127.0.0.1',port:0,
  proxy:{'/api':'http://127.0.0.1:'+process.env.PORT}}});
const chrome=spawn('/usr/bin/google-chrome',['--headless','--disable-background-networking','--disable-sync',
  '--no-first-run','--no-default-browser-check','--disable-dev-shm-usage','--remote-debugging-pipe',
  '--user-data-dir='+mkdtempSync(join(process.env.HOME,'chrome-'))],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const respuestas=new Map();
let contador=0,pendiente='';
chrome.stdio[4].setEncoding('utf8').on('data',fragmento=>{
  const partes=(pendiente+fragmento).split('\0');
  pendiente=partes.pop();
  for(const parte of partes){
    const r=JSON.parse(parte);
    respuestas.get(r.id)?.(r);
    respuestas.delete(r.id);
  }
});
function enviar(method,params={},sessionId){
  const id=++contador;
  return new Promise((resolve,reject)=>{
    const limite=setTimeout(()=>reject(new Error('Tiempo agotado en '+method)),20000);
    respuestas.set(id,r=>{clearTimeout(limite);r.error?reject(new Error(method)):resolve(r.result)});
    chrome.stdio[3].write(JSON.stringify({method,params,id,sessionId})+'\0');
  });
}
try{
  const {targetId}=await enviar('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await enviar('Target.attachToTarget',{targetId,flatten:true});
  const evaluar=async expression=>(await enviar('Runtime.evaluate',{expression,returnByValue:true},sessionId)).result.value;
  async function esperarVista(expression,paso){
    for(let i=0;i<150;i++){
      if(await evaluar(expression))return;
      await esperar(200);
    }
    const ruta=await evaluar('location.pathname');
    const estados=await evaluar("performance.getEntriesByType('resource').filter(e=>e.name.includes('/api/')).map(e=>e.responseStatus).slice(-5)");
    throw new Error('No se completó el paso '+paso+' en '+ruta+' HTTP '+estados);
  }
  const boton=texto=>'Array.from(document.querySelectorAll("button")).find(b=>b.innerText.includes('+JSON.stringify(texto)+'))';
  const texto=t=>'document.body.innerText.includes('+JSON.stringify(t)+')';
  async function cambiar(selector,valor){
    const expresion='document.querySelector('+JSON.stringify(selector)+')';
    await esperarVista(expresion+' !== null','campo '+selector);
    await evaluar('(()=>{const el='+expresion+';Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,'+
      JSON.stringify(valor)+');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))})()');
  }
  const abrir=()=>enviar('Page.navigate',{url:'http://127.0.0.1:'+web.httpServer.address().port+'/secretaria'},sessionId);
  await abrir();
  await cambiar('input[type=email]',email);
  await cambiar('input[type=password]',password);
  await evaluar(boton('Ingresar')+'.click()');
  await esperarVista('!!document.querySelector(\'a[href="/secretaria"]\') || !!'+boton('IL-01 / IL-02'),'sesión');
  await evaluar('if(location.pathname!=="/secretaria")document.querySelector(\'a[href="/secretaria"]\').click()');
  async function elegir(){
    await esperarVista('!!'+boton('IL-01 / IL-02'),'ingreso a Secretaría');
    await evaluar(boton('IL-01 / IL-02')+'.click()');
    await cambiar('input[type=number]','2011');
    await cambiar('select:has(option[value="il2"])','il2');
    await cambiar('select:has(option[value="6"])','6');
    await esperarVista(texto('Cierre mensual · revisión 1'),'cierre');
  }
  await elegir();
  await esperarVista(texto('Falta catálogo')+' && '+boton('Generar muestra')+'?.disabled','bloqueo');
  console.log('✔ navegador bloqueado sin acreditación');
  await fixtures.escenarioHttp();
  await abrir();
  await esperar(800);
  await elegir();
  await esperarVista(boton('Generar muestra')+'?.disabled===false','muestra disponible');
  await evaluar(boton('Generar muestra')+'.click()');
  await esperarVista('!!'+boton('Confirmar muestra'),'confirmación');
  await evaluar(boton('Confirmar muestra')+'.click()');
  await esperarVista(texto('1/2011')+' && '+texto('Emitido'),'folio en historial');
  const hist=await req(token,'GET','/secretaria/emisiones?tipo=IL2&anio=2011&mes=6');
  assert.equal(hist.data.documentos.length,1);
  assert.equal(hist.data.documentos[0].estado,'LISTO');
  console.log('✔ navegador e historial HTTP coinciden');
} finally {
  chrome.kill();
  await web.close();
}
