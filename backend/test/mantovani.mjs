import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import { preview } from '../../frontend/node_modules/vite/dist/node/index.js';
import { iniciarNavegador } from './cdp005b.mjs';
import { comprobarTipo } from './mantovani-licencias.mjs';
import { loginCompleto } from './primer-ingreso.mjs';
import { planilla } from './fixtures005b.mjs';

const prueba = process.argv[2] === 'probar';
const e = process.env;
assert(e.NODE_ENV === 'test' && e.MODO === 'DEMO' && e.PORT === '35449');
assert(prueba ? /^127\.0\.0\.1:55449\/impulso_mantovani_demo_copia_[a-f0-9]{8}$/.test(e.CONFIRMAR_DESTINO)
  : process.argv[2] === 'iniciar' && e.CONFIRMAR_DESTINO === '127.0.0.1:55449/impulso_mantovani_demo');
assert(/^postgresql:\/\/demo_app:[a-f0-9]{64}@/.test(e.DATABASE_URL) && e.DATABASE_URL.endsWith('@'+e.CONFIRMAR_DESTINO));

const api = 'http://127.0.0.1:35449';
let lista = false;
for (let i=0;i<100 && !lista;i++) {
  try { lista = (await fetch(api+'/api/salud/listo',{signal:AbortSignal.timeout(3000)})).ok; } catch {}
  if (!lista) await esperar(500);
}
assert(lista,'La API de la demo no está lista');

if (!prueba) {
  await preview({configFile:false,envDir:false,root:fileURLToPath(new URL('../../frontend/',import.meta.url)),
    preview:{port:55450,host:'127.0.0.1',strictPort:true,proxy:{'/api':api}}});
  console.log('DEMO local · http://127.0.0.1:55450 · Ctrl+C para apagar la web');
} else {
  const db = new PrismaClient();
  try {
    const [r] = await db.$queryRaw`SELECT shobj_description(oid,'pg_database') marca FROM pg_database WHERE datname=current_database()`;
    assert(r.marca && r.marca===e.DEMO_MARCA);
    const cuentas = JSON.parse(readFileSync('cuentas.json','utf8'));
    const req = async (token,method,path,body)=>{
      const res = await fetch(api+'/api'+path,{method,headers:{'Content-Type':'application/json','X-Requested-With':'EduLicencias',
        ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
      return {status:res.status,data:res.status===204?null:await res.json()};
    };
    const sec = 'secretaria@example.invalid', consulta = 'consulta@example.invalid';
    const token = (await loginCompleto(req,consulta,cuentas[consulta])).data.accessToken;
    const agente = await db.docente.findFirstOrThrow({where:{legajo:'DEMO-0001'}});
    const solicitud = await db.solicitudLicencia.findFirstOrThrow({where:{docenteId:agente.id}});
    const recibo = await db.importacionAplicacion.findFirstOrThrow({where:{lote:{archivoNombre:'LOTE-DEMO-01.xlsx'}}});
    assert.equal((await req(token,'GET','/docentes/'+agente.id)).status,403);
    assert.equal((await req(token,'GET','/secretaria/importaciones')).status,403);
    const secretaria = (await loginCompleto(req,sec,cuentas[sec])).data.accessToken;
    process.chdir(fileURLToPath(new URL('../',import.meta.url)));
    const nav = await iniciarNavegador();
    const {texto,clic,esperarVista,evaluar,cambiar,navegar} = nav;
    const ver = (...palabras)=>esperarVista(palabras.map(texto).join(' && '),palabras.join(', '));
    try {
      await nav.ingresar(sec,cuentas[sec]);
      await clic('LOTE-DEMO-01.xlsx');
      await esperarVista(`!!document.querySelector('[data-historial="${recibo.id}"]')`,'recibo');
      await ver('1 aplicadas','2 pendientes');
      // Mismas filas en otro libro. El servidor debe reconocer la fuente incluso si cambia el ZIP.
      const items = await db.importacionItem.findMany({where:{loteId:recibo.loteId},orderBy:{fila:'asc'}});
      const filas = items.map(({datos})=>{
        const [f] = datos.originales;
        return [f.nombreCompleto,f.dni,f.cantidad,f.revista,f.disposicion,f.unidad,f.anio,f.carrera,null];
      });
      await clic('Volver');
      await esperarVista('!!document.querySelector(\'input[accept=".xlsx"]\')','carga de planilla');
      await nav.subirArchivo('input[accept=".xlsx"]','relectura.xlsx',
        await planilla(filas,{mes:'marzo 2026',hoja:'MARZO 2026'}));
      await ver('relectura.xlsx ·');
      await clic('Validar plan');
      await esperarVista('!!document.querySelector("[data-plan-huella]")','plan vigente');
      const huella = await evaluar('document.querySelector("[data-plan-huella]").dataset.planHuella');
      const relectura = await db.importacionLote.findFirstOrThrow({where:{archivoNombre:'relectura.xlsx'}});
      const ruta = '/secretaria/importaciones/'+relectura.id;
      const plan = (await req(secretaria,'GET',ruta+'/plan')).data;
      assert(plan.huella===huella && plan.totales.omitidas===1 && plan.totales.pendientes===2 && !plan.totales.crear);
      await clic('Aplicar importación');
      await clic('Confirmar aplicación');
      await esperarVista('!!document.querySelector("[data-aplicacion]")','confirmación de la relectura');
      const enviados = nav.red.filter(x=>x.metodo==='POST' && x.ruta==='/api'+ruta+'/aplicar');
      assert(enviados.length===1 && enviados[0].status===200);
      const body = enviados[0].cuerpo;
      assert(body.planHuella===huella && /^[a-f0-9-]{36}$/.test(body.clave));
      const segundo = await req(secretaria,'POST',ruta+'/aplicar',body);
      assert(segundo.status===200 && segundo.data.aplicacion.id===await evaluar('document.querySelector("[data-aplicacion]").dataset.aplicacion'));
      assert(await db.importacionAplicacion.count({where:{loteId:relectura.id}})===1);
      assert(await db.importacionCambio.count({where:{aplicacionId:segundo.data.aplicacion.id,operacion:'CREATE'}})===0);
      console.log('Chrome OK · misma fuente omitida, dos conflictos, clave y huella del botón verificadas, reintento con recibo único');
      await clic('Sedes, carreras');
      await ver('PEI','PEE','PEP','ART','BIB');
      await clic('IL-01 / IL-02');
      await cambiar('select:has(option[value="3"])','3');
      await ver('Vista previa','Emisión oficial bloqueada');
      await navegar('/docentes/'+agente.id);
      await ver('Legajo DEMO-0001');
      await clic('Designaciones');
      await ver('Períodos de servicio');
      await evaluar('Array.from(document.querySelectorAll("summary")).find(x=>x.innerText.includes("Períodos de servicio")).click()');
      await ver('Interino · 12 h','Titular · 18 h');
      await navegar('/asistencia');
      await cambiar('input[aria-label="Fecha"]','2026-04-09');
      await ver('Legajo DEMO-0001','registradas');
      await navegar('/solicitudes/'+solicitud.id);
      await ver('11 corridos','6 d','5 d','Requiere revisión');
      await comprobarTipo(nav);
      console.log('Chrome OK · recibo, carreras, IL bloqueado, legajo, revista, asistencia, licencia y dos permisos denegados');
    } finally { await nav.cerrar(); }
  } finally { await db.$disconnect(); }
}
