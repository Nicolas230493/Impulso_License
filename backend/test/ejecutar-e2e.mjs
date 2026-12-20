import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as esperar } from 'node:timers/promises';
import assert from 'node:assert/strict';
const suite=process.argv[2];
assert(['smoke','secretaria','ley647','seguridad','asistencia002','cierre003','integridad-http','documentos004','navegador004b','importacion005b','navegador005b','navegador005b-reproduccion'].includes(suite));
assert.equal(process.env.NODE_ENV,'test');
const api=process.env.API_URL;
assert.equal(api,'http://127.0.0.1:'+process.env.PORT+'/api');
import verificar from './destino.cjs';
import { PrismaClient } from '@prisma/client';
const db=new PrismaClient();
try { await verificar(db); } finally { await db.$disconnect(); }
const prueba=createServer();
prueba.listen(Number(process.env.PORT),'127.0.0.1');
await once(prueba,'listening');
await new Promise(resolve=>prueba.close(resolve));
const servidor=spawn(process.execPath,['dist/main.js'],{stdio:'ignore'});
try {
  let listo=false;
  for(let i=0;i<60 && servidor.exitCode===null;i++) {
    try {
      const r=await fetch(api+'/auth/me',{signal:AbortSignal.timeout(1000)});
      if(r.status===401){listo=true;break}
    }catch{}
    await esperar(500);
  }
  assert(listo,'La API no quedó disponible');
  const hijo=spawn(process.execPath,[suite==='integridad-http'?'test/integridad-http.mjs':'test/'+suite+'.e2e.mjs'],{stdio:['ignore','pipe','pipe']});
  // Conservar únicamente el recuento y la línea de las aserciones fallidas.
  let bien=0,mal=0;
  for(const stream of [hijo.stdout,hijo.stderr]) createInterface({input:stream}).on('line',l=>{
      if(l.startsWith('✔'))bien++;
      if(l.startsWith('✘')){mal++;console.log('fallo en comprobación',bien+mal)}
      if(l.includes('reutilizar un refresh token') && l.startsWith('✘')) console.log('rotación: se esperaba 401');
      if(/: 429\b/.test(l))console.log('HTTP 429 durante preparación');
      if(suite.startsWith('navegador') && /^(?:Error: No se completó el paso|Error: Tiempo agotado en)/.test(l)) console.log(l.slice(0,100));
      if(l.includes('Error:'))console.log('error en prueba');
      // SPEC-005B: líneas informativas redactadas (método, ruta, nombres de campos, estado) y mensajes de aserción sintéticos.
      if(suite.endsWith('005b') || suite.startsWith('navegador005b')){ if(l.startsWith('  ')&&!l.startsWith('   at ')) console.log(l.slice(0,300)); if(/^(AssertionError|Error)\b/.test(l)) console.log(l.slice(0,300)); }
      const linea=l.match(/test\/([a-z0-9.-]+\.mjs:\d+)/);
      if(linea) console.log(linea[1]);
  });
  const [code]=await once(hijo,'close');
  console.log(suite,{bien,mal,code});
  process.exitCode=code??1;
} finally {
  if(servidor.exitCode===null) servidor.kill();
}

