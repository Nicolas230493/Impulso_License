// SPEC-005B · I5B-01: reproducción del defecto con el frontend ANTERIOR a la corrección (build de línea base).
// El botón «Aplicar N sin conflicto» enviaba POST /aplicar sin cuerpo → HTTP 400 del DTO y ninguna escritura.
// Con el frontend corregido el botón ya no existe: esta suite solo se ejecuta sobre la línea base.
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { iniciarNavegador, redactar } from './cdp005b.mjs';
import { fila, planilla, dniNuevo } from './fixtures005b.mjs';
import { loginCompleto } from './primer-ingreso.mjs';

const db = new PrismaClient();
await verificar(db);
const req = async (token, method, path, body) => { const r = await fetch(process.env.API_URL + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EduLicencias', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: r.status === 204 ? null : await r.json() }; };
const tk = (await loginCompleto(req, 'secretaria@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
const nav = await iniciarNavegador();
try {
  await nav.ingresar('secretaria@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD);
  const dnis = [dniNuevo(), dniNuevo()];
  const xlsx = await planilla(dnis.map((dni) => fila({ dni })));
  // Defecto adicional de la línea base: la carga desde la UI envía el formulario sin archivo (FileList vaciada al limpiar el input).
  const lotesAntes = await db.importacionLote.count();
  await nav.subirArchivo('input[accept=".xlsx"]', 'r005b-reproduccion.xlsx', xlsx);
  await nav.esperarVista(nav.texto('Adjunte la planilla'), 'carga rechazada');
  const carga = nav.red.filter((x) => x.metodo === 'POST' && /planilla-mensual$/.test(x.ruta));
  assert.equal(carga.length, 1); assert.equal(carga[0].status, 400);
  assert.equal(await db.importacionLote.count(), lotesAntes);
  console.log('  carga desde la UI: ' + redactar(carga[0]) + ' «Adjunte la planilla mensual (.xlsx)»');
  console.log('✔ I5B-01b línea base: la carga desde el navegador llega sin archivo → 400, sin lote');
  // El lote se analiza por API (mismo endpoint) para llegar al botón de aplicar de la UI anterior.
  const fd = new FormData();
  fd.append('archivo', new Blob([xlsx], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'r005b-reproduccion.xlsx');
  const sub = await fetch(process.env.API_URL + '/secretaria/importaciones/planilla-mensual', { method: 'POST', headers: { 'X-Requested-With': 'EduLicencias', Authorization: 'Bearer ' + tk }, body: fd });
  assert.equal(sub.status, 200);
  const lote = await db.importacionLote.findFirstOrThrow({ where: { archivoNombre: 'r005b-reproduccion.xlsx' }, orderBy: { createdAt: 'desc' } });
  await nav.s('Page.reload', {});
  await nav.esperarVista(nav.boton('Importación'), 'recarga');
  await nav.clic('Importación');
  await nav.esperarVista(`Array.from(document.querySelectorAll("tr")).some(t=>t.innerText.includes("r005b-reproduccion.xlsx"))`, 'lote en la lista');
  await nav.evaluar(`Array.from(document.querySelectorAll("tr")).find(t=>t.innerText.includes("r005b-reproduccion.xlsx")).click()`);
  await nav.esperarVista(nav.boton('sin conflicto'), 'lote analizado');
  const antes = { aplicaciones: await db.importacionAplicacion.count(), docentes: await db.docente.count(), auditoria: await db.auditoria.count({ where: { accion: { startsWith: 'APLICAR_IMPORTACION' } } }) };
  await nav.clic('sin conflicto');
  await nav.esperarVista(nav.texto('clave') + ' || ' + nav.texto('planHuella') + ' || ' + nav.texto('must'), 'mensaje de error');
  const ap = nav.red.filter((x) => x.metodo === 'POST' && /\/aplicar$/.test(x.ruta));
  assert.equal(ap.length, 1);
  console.log('  petición: ' + redactar(ap[0]));
  assert.equal(ap[0].status, 400, 'el DTO rechaza el cuerpo vacío');
  assert.equal(ap[0].campos, null, 'sin cuerpo: no envía clave ni planHuella');
  const despues = { aplicaciones: await db.importacionAplicacion.count(), docentes: await db.docente.count(), auditoria: await db.auditoria.count({ where: { accion: { startsWith: 'APLICAR_IMPORTACION' } } }) };
  assert.deepEqual(despues, antes);
  assert.equal((await db.importacionLote.findUniqueOrThrow({ where: { id: lote.id } })).estado, 'ANALIZADO');
  assert.equal(await db.docente.count({ where: { dni: { in: dnis } } }), 0);
  console.log('✔ I5B-01 reproducido: POST /aplicar sin cuerpo → 400, sin escrituras (aplicaciones, agentes, auditoría, lote)');
  // Control: el mismo lote por API con el contrato correcto sí se aplica.
  const plan = await req(tk, 'GET', `/secretaria/importaciones/${lote.id}/plan`);
  const ok = await req(tk, 'POST', `/secretaria/importaciones/${lote.id}/aplicar`, { clave: crypto.randomUUID(), planHuella: plan.data.huella });
  assert.equal(ok.status, 200); assert.equal(await db.docente.count({ where: { dni: { in: dnis } } }), 2);
  console.log('✔ control API: mismo lote con clave y planHuella → 200 y 2 agentes');
} finally {
  await nav.cerrar();
  await db.$disconnect();
}
