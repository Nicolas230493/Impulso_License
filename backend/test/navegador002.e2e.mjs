// Grilla diaria de Secretaría con dos páginas reales, solo sobre una base nueva del laboratorio DB-008.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { iniciarNavegador } from './cdp005b.mjs';
import { loginCompleto } from './primer-ingreso.mjs';

const api = process.env.API_URL;
assert.equal(api, 'http://127.0.0.1:' + process.env.PORT + '/api');
const fecha = '2026-03-02';
const db = new PrismaClient();

async function prepararGrilla() {
  const { id: actorId, institucionId } = await db.usuario.findFirstOrThrow({ where: { email: 'admin@demo.edu.ar' } });
  const { id: cargoId } = await db.cargo.findFirstOrThrow({ where: { institucionId, tipo: 'HORAS_CATEDRA' } });
  const desde = new Date('2026-03-01');
  // Las primeras 100 designaciones carecen de horario. Al filtrar, la primera página debe llenarse con franjas.
  const datos = Array.from({ length: 201 }, (_, i) => ({
    docenteId: randomUUID(), designacionId: randomUUID(), edicionId: randomUUID(), i,
  }));
  const conHorario = datos.slice(100);
  await db.$transaction([
    db.docente.createMany({ data: datos.map(({ docenteId, i }) => ({
      id: docenteId, institucionId, legajo: 'GRILLA-' + i, dni: String(81000000 + i),
      apellido: 'AAA' + String(i).padStart(3, '0'), nombre: 'Prueba', fechaIngreso: desde,
    })) }),
    db.designacion.createMany({ data: datos.map(({ docenteId, designacionId }) => ({
      id: designacionId, docenteId, cargoId, fechaDesde: desde, situacionRevista: 'INTERINO', horasCatedra: 1,
    })) }),
    db.periodoDesignacion.createMany({ data: datos.map(({ designacionId }) => ({
      designacionId, alta: desde, revista: 'INTERINO', horas: 1, origen: 'Ensayo sintético de grilla',
    })) }),
    db.edicionHorario.createMany({ data: conHorario.map(({ designacionId, edicionId }) => ({
      id: edicionId, designacionId, actorId, desde, revision: 1, motivo: 'Ensayo sintético de grilla',
    })) }),
    db.horario.createMany({ data: conHorario.map(({ designacionId, edicionId }) => ({
      designacionId, edicionId, diaSemana: 1, horaDesde: '08:00', horaHasta: '08:40',
    })) }),
  ]);
  return [datos[199].designacionId, datos[200].designacionId];
}

async function req(token, method, path, body) {
  const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'EduLicencias' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(api + path, { method, headers, body: JSON.stringify(body) });
  return { status: r.status, data: r.status === 204 ? null : await r.json() };
}

let nav;
try {
  await verificar(db);
  const ids = await prepararGrilla();
  const email = 'secretaria@demo.edu.ar', password = process.env.SEED_ADMIN_PASSWORD;
  await loginCompleto(req, email, password);
  nav = await iniciarNavegador();
  const { esperarVista, texto, evaluar, clic, cambiar, interceptar, red } = nav;
  await nav.ingresar(email, password);
  await evaluar(`document.querySelector('a[href="/asistencia"]').click()`);
  await cambiar('input[aria-label="Fecha"]', fecha);
  await esperarVista(texto('Página 1 de 2') + ' && ' + texto('AAA100'), 'primera página con franjas');
  assert.equal(await evaluar('document.querySelectorAll("tbody tr").length'), 100);
  await evaluar(`document.querySelector('tbody tr:last-child button[role=radio]').click()`);
  await clic('Siguiente');
  await esperarVista(texto('Página 2 de 2') + ' && ' + texto('AAA200'), 'segunda página con franjas');
  await clic('Ausente');
  await evaluar(`document.querySelector('input[type="checkbox"]').click()`);
  await esperarVista(texto('Página 1 de 3') + ' && ' + texto('AAA000'), 'incluir jornadas sin horario');
  await clic('Previsualizar lote (2)');
  await esperarVista('document.querySelectorAll("dialog[open] li").length === 2', 'dos filas en la confirmación');
  console.log('✔ Filtro anterior a la paginación y selección conservada entre páginas');

  let cortes = 0;
  await interceptar([{ patron: '*/asistencias/lote', accion: () => cortes++ === 0 ? { tipo: 'fallar' } : { tipo: 'seguir' } }]);
  await clic('Registrar 2');
  await esperarVista('!!document.querySelector("dialog[open] [role=alert]")', 'error de red dentro de la confirmación');
  const where = { designacionId: { in: ids }, fecha: new Date(fecha) };
  assert.equal(await db.asistencia.count({ where }), 2);
  await clic('Registrar 2');
  await esperarVista(texto('Se registraron 2 obligaciones.'), 'recibo recuperado');
  const peticiones = red.filter(x => x.ruta === '/api/asistencias/lote' && x.metodo === 'POST');
  assert.equal(peticiones.length, 2);
  assert.equal(peticiones[1].status, 201);
  assert.deepEqual(peticiones[0].cuerpo, peticiones[1].cuerpo);
  assert.deepEqual(peticiones[0].cuerpo.registros.map(r => r.version), [0, 0]);
  const hechos = await db.asistencia.findMany({ where });
  assert.equal(hechos.length, 2);
  assert.deepEqual(ids.map(id => hechos.find(h => h.designacionId === id)?.estado), ['PRESENTE', 'AUSENTE']);
  assert.equal(await db.reciboAsistencia.count({ where: { clave: peticiones[0].cuerpo.clave } }), 1);
  console.log('✔ Lote con versión cero y reintento tras corte con un solo recibo');

  // Una nueva edición deja la franja libre en la fila 100 y el registro anterior en la 101.
  await nav.cerrar();
  nav = undefined;
  const admin = 'admin@demo.edu.ar';
  const token = (await loginCompleto(req, admin, password)).data.accessToken;
  const cambio = await req(token, 'POST', '/designaciones/' + ids[0] + '/horarios', {
    version: 1, desde: fecha, excepcion: true, motivo: 'Corrección sintética',
    horarios: [{ diaSemana: 1, horaDesde: '10:00', horaHasta: '10:40' }],
  });
  assert.equal(cambio.status, 201);
  nav = await iniciarNavegador();
  await nav.ingresar(admin, password);
  await nav.evaluar(`document.querySelector('a[href="/asistencia"]').click()`);
  await nav.cambiar('input[aria-label="Fecha"]', fecha);
  await nav.esperarVista(nav.texto('AAA199') + ' && ' + nav.texto('10:00–10:40'), 'franja nueva en la primera página');
  await nav.clic('Siguiente');
  await nav.clic('Vincular a franja');
  const selector = 'dialog[open] select[aria-label="Franja"]';
  await nav.esperarVista(`document.querySelector('${selector}')?.options.length === 2`, 'franja de la página anterior');
  await nav.cambiar(selector, await nav.evaluar(`document.querySelector('${selector}').options[1].value`));
  await nav.cambiar('dialog[open] input[maxlength="300"]', 'Corrección de franja');
  await nav.cambiar('dialog[open] input[maxlength="200"]', 'Acta sintética');
  await nav.clic('Guardar versión 2');
  await nav.esperarVista('!document.querySelector("dialog[open]")', 'rectificación confirmada');
  const original = hechos.find(h => h.designacionId === ids[0]);
  const actualizado = await db.asistencia.findUniqueOrThrow({ where: { id: original.id }, include: { horario: true } });
  assert.equal(actualizado.version, 2);
  assert.equal(actualizado.horario.horaDesde, '10:00');
  assert.equal(await db.asistencia.count({ where }), 2);
  console.log('✔ Vinculación entre páginas con evidencia, mismo registro y nueva versión');
} finally {
  await nav?.cerrar();
  await db.$disconnect();
}
