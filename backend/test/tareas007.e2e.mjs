// SPEC-007 · INF-002/INF-005 (F10, F11) y SPEC-006 · H-016/CAL-002: sondas de salud y tareas programadas exclusivas.
// Se ejecuta con ejecutar-e2e.mjs sobre el laboratorio efímero (DB-008). Sin correos reales: solo notificaciones internas.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';

const require = createRequire(import.meta.url);
const { TareasService } = require('../dist/modules/tareas/tareas.service.js');
const { TAREAS, ventanaVigente } = require('../dist/modules/tareas/calendario-tareas.js');
const { NotificacionesService } = require('../dist/modules/notificaciones/notificaciones.service.js');
const API = process.env.API_URL, TOKEN = process.env.TAREAS_TOKEN;
assert.equal(API, 'http://127.0.0.1:' + process.env.PORT + '/api');
assert.ok(TOKEN && TOKEN.length >= 64);
const db = new PrismaClient();
await verificar(db);
let n = 0;
const bien = (m) => { n++; console.log('✔ ' + m); };
const tarea = (cuerpo = {}, auth) => fetch(API + '/tareas/' + cuerpo.nombre + '/ejecutar', { method: 'POST', headers: auth ? { Authorization: auth } : {} });
const secretos = [TOKEN, process.env.DATABASE_URL, process.env.JWT_ACCESS_SECRET, process.env.CLAVE_CIFRADO, process.env.STORAGE_DIR, 'postgres', 'lic_test'];
const ba = (s) => new Date(s + '-03:00');

const otros = [];
try {
  // ── F11: sondas redactadas ──
  const vivo = await fetch(API + '/salud/vivo');
  assert.equal(vivo.status, 200); assert.deepEqual(await vivo.json(), { estado: 'vivo' });
  assert.equal(vivo.headers.get('cache-control'), 'no-store');
  const listo = await fetch(API + '/salud/listo');
  const cuerpo = await listo.text();
  assert.equal(listo.status, 200, cuerpo);
  const j = JSON.parse(cuerpo);
  assert.ok(['listo', 'degradado'].includes(j.estado));
  assert.deepEqual(Object.keys(j).sort(), ['componentes', 'estado', 'tareasAtrasadas']);
  assert.deepEqual(j.componentes, { baseDatos: 'ok', redis: 'no_configurado', almacenamiento: 'ok', tareas: j.tareasAtrasadas.length ? 'atrasadas' : 'ok' });
  assert.ok(!secretos.some((s) => cuerpo.includes(s)), 'readiness sin configuración interna');
  bien(`F11 /salud/vivo {estado:vivo}; /salud/listo 200 «${j.estado}» con componentes ok y sin URLs, rutas, usuarios ni secretos`);

  // Instancia con almacenamiento inutilizable: readiness 503 y el script de CI falla.
  const puerto = Number(process.env.PORT) + 700;
  const roto = spawn(process.execPath, ['dist/main.js'], { stdio: 'ignore', env: { ...process.env, PORT: String(puerto), STORAGE_DIR: '/proc/impulso-sin-permiso/storage' } });
  otros.push(roto);
  let r503;
  for (let i = 0; i < 60 && roto.exitCode === null; i++) {
    try { r503 = await fetch(`http://127.0.0.1:${puerto}/api/salud/listo`, { signal: AbortSignal.timeout(3000) }); if (r503) break; } catch { /* arrancando */ }
    await esperar(500);
  }
  assert.equal(r503?.status, 503);
  const t503 = await r503.text();
  assert.deepEqual(JSON.parse(t503).componentes.almacenamiento, 'falla');
  assert.ok(!t503.includes('/proc') && !t503.includes('EACCES') && !t503.includes('ENOENT'), 'sin detalle del error');
  assert.equal((await fetch(`http://127.0.0.1:${puerto}/api/salud/vivo`)).status, 200, 'liveness no depende de dependencias');
  const ci = spawnSync(process.execPath, ['test/esperar-listo.mjs', `http://127.0.0.1:${puerto}/api/salud/listo`, '4'], { encoding: 'utf8' });
  assert.equal(ci.status, 1, 'esperar-listo debe fallar');
  const ciOk = spawnSync(process.execPath, ['test/esperar-listo.mjs', `${API}/salud/listo`, '10'], { encoding: 'utf8' });
  assert.equal(ciOk.status, 0);
  roto.kill('SIGTERM');
  bien('F11 dependencia caída (almacenamiento): /listo 503 redactado, /vivo 200; el paso de CI (esperar-listo) sale con 1 y con la API sana sale con 0');

  // ── Endpoint del planificador externo ──
  assert.equal((await tarea({ nombre: 'purgar-sesiones' })).status, 401);
  assert.equal((await tarea({ nombre: 'purgar-sesiones' }, 'Bearer ' + 'x'.repeat(64))).status, 401);
  assert.equal((await tarea({ nombre: 'purgar-sesiones' }, TOKEN)).status, 401, 'sin esquema Bearer');
  assert.equal((await tarea({ nombre: 'no-existe' }, 'Bearer ' + TOKEN)).status, 404);
  const sinToken = spawn(process.execPath, ['dist/main.js'], { stdio: 'ignore', env: { ...process.env, PORT: String(puerto + 1), TAREAS_TOKEN: '' } });
  otros.push(sinToken);
  let r404;
  for (let i = 0; i < 60 && sinToken.exitCode === null; i++) {
    try { r404 = await fetch(`http://127.0.0.1:${puerto + 1}/api/tareas/purgar-sesiones/ejecutar`, { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN }, signal: AbortSignal.timeout(3000) }); break; } catch { /* arrancando */ }
    await esperar(500);
  }
  assert.equal(r404?.status, 404, 'sin TAREAS_TOKEN configurado el endpoint no existe');
  sinToken.kill('SIGTERM');
  bien('planificador externo: sin credencial/credencial errónea/sin Bearer → 401; tarea desconocida → 404; sin TAREAS_TOKEN en el servidor el endpoint no existe (404)');

  // F10: doble invocación concurrente por HTTP → un solo efecto.
  const destinatarios = await db.usuario.count({ where: { activo: true, roles: { some: { rol: { permisos: { some: { permiso: { codigo: 'reportes.ver' } } } } } } } });
  const antes = await db.notificacion.count({ where: { tipo: 'ESTADISTICA_MENSUAL' } });
  const cinco = await Promise.all([1, 2, 3, 4, 5].map(() => tarea({ nombre: 'estadistica-mensual' }, 'Bearer ' + TOKEN).then(async (r) => ({ s: r.status, b: await r.json() }))));
  assert.ok(cinco.every((x) => x.s === 200), JSON.stringify(cinco));
  assert.equal(cinco.filter((x) => x.b.estado === 'ejecutada').length, 1);
  assert.equal(cinco.filter((x) => x.b.estado === 'omitida').length, 4);
  const despues = await db.notificacion.count({ where: { tipo: 'ESTADISTICA_MENSUAL' } });
  assert.equal(despues - antes, destinatarios);
  const fila = await db.ejecucionTarea.findFirstOrThrow({ where: { tarea: 'estadistica-mensual', ventana: cinco[0].b.ventana } });
  assert.equal(fila.estado, 'EXITOSA'); assert.equal(fila.origen, 'externo'); assert.equal(fila.intentos, 1);
  assert.equal((await (await tarea({ nombre: 'estadistica-mensual' }, 'Bearer ' + TOKEN)).json()).estado, 'omitida');
  bien(`F10 cinco disparos simultáneos de estadistica-mensual (${cinco[0].b.ventana}): 1 ejecutada + 4 omitidas; ${destinatarios} notificaciones (no ${destinatarios * 5}); repetir la ventana → omitida`);

  // ── Dos instancias (clientes y pools distintos) sobre la misma base, con el dominio real ──
  const dbA = new PrismaClient(), dbB = new PrismaClient();
  const A = new TareasService(dbA), B = new TareasService(dbB);
  new NotificacionesService(dbA, A); new NotificacionesService(dbB, B);
  const marzo = ba('2031-03-01T12:00:00');
  const previo = await db.notificacion.count({ where: { tipo: 'ESTADISTICA_MENSUAL' } });
  const dos = await Promise.all([A.ejecutar('estadistica-mensual', 'manual', marzo), B.ejecutar('estadistica-mensual', 'manual', marzo)]);
  assert.deepEqual(dos.map((x) => x.estado).sort(), ['ejecutada', 'omitida']);
  assert.equal((await db.notificacion.count({ where: { tipo: 'ESTADISTICA_MENSUAL' } })) - previo, destinatarios);
  assert.notEqual(A.instancia, B.instancia);
  bien('F10 dos instancias con pools distintos disparan la misma ventana (2031-03) a la vez: una ejecuta, la otra omite; efectos una sola vez');

  // Lease renovado mientras corre: otra instancia no lo roba aunque supere la duración nominal.
  const leaseOriginal = TAREAS['purgar-sesiones'].leaseMin;
  TAREAS['purgar-sesiones'].leaseMin = 0.02; // 1,2 s, renovación cada 0,4 s
  const C = new TareasService(dbA), D = new TareasService(dbB);
  let corridas = 0;
  C.registrar('purgar-sesiones', async () => { corridas++; await esperar(3000); return 0; });
  D.registrar('purgar-sesiones', async () => { corridas++; return 0; });
  const larga = C.ejecutar('purgar-sesiones', 'manual', ba('2031-04-10T12:00:00'));
  await esperar(2000);
  const intruso = await D.ejecutar('purgar-sesiones', 'manual', ba('2031-04-10T12:00:00'));
  assert.equal(intruso.estado, 'omitida', 'lease renovado');
  assert.equal((await larga).estado, 'ejecutada'); assert.equal(corridas, 1);
  TAREAS['purgar-sesiones'].leaseMin = leaseOriginal;
  bien('lease con renovación: una tarea que dura 2,5× el lease no es tomada por otra instancia; corre una vez');

  // Instancia muerta (lease vencido): otra retoma la ventana.
  await db.ejecucionTarea.create({ data: { tarea: 'purgar-sesiones', ventana: '2031-05-10', estado: 'EJECUTANDO', dueno: 'instancia-caida', leaseHasta: new Date(Date.now() - 60_000) } });
  await db.ejecucionTarea.create({ data: { tarea: 'purgar-sesiones', ventana: '2031-05-11', estado: 'EJECUTANDO', dueno: 'instancia-viva', leaseHasta: new Date(Date.now() + 600_000) } });
  assert.equal((await D.ejecutar('purgar-sesiones', 'revision', ba('2031-05-10T12:00:00'))).estado, 'ejecutada');
  assert.equal((await D.ejecutar('purgar-sesiones', 'revision', ba('2031-05-11T12:00:00'))).estado, 'omitida');
  const retomada = await db.ejecucionTarea.findFirstOrThrow({ where: { tarea: 'purgar-sesiones', ventana: '2031-05-10' } });
  assert.equal(retomada.estado, 'EXITOSA'); assert.equal(retomada.intentos, 2); assert.equal(retomada.dueno, D.instancia);
  bien('Q06 caída de instancia: lease vencido → otra instancia retoma (intento 2); lease vigente → no se toca');

  // Fallo, espera creciente y tope de reintentos.
  const E = new TareasService(dbA);
  let fallar = true;
  E.registrar('vencimiento-dictamen', async () => { if (fallar) throw new Error('falla simulada\nlinea 2 con detalle'); return { marcadas: 0 }; });
  const junio = ba('2031-06-10T12:00:00');
  assert.equal((await E.ejecutar('vencimiento-dictamen', 'manual', junio)).estado, 'fallida');
  let f = await db.ejecucionTarea.findFirstOrThrow({ where: { tarea: 'vencimiento-dictamen', ventana: '2031-06-10' } });
  assert.equal(f.estado, 'FALLIDA'); assert.equal(f.error, 'Error: falla simulada');
  assert.equal((await E.ejecutar('vencimiento-dictamen', 'manual', junio)).estado, 'omitida', 'espera de 5 min');
  await db.ejecucionTarea.update({ where: { id: f.id }, data: { finalizadaEn: new Date(Date.now() - 6 * 60_000) } });
  assert.equal((await E.ejecutar('vencimiento-dictamen', 'manual', junio)).estado, 'fallida');
  await db.ejecucionTarea.update({ where: { id: f.id }, data: { finalizadaEn: new Date(Date.now() - 6 * 60_000) } });
  assert.equal((await E.ejecutar('vencimiento-dictamen', 'manual', junio)).estado, 'omitida', 'segunda espera: 10 min');
  await db.ejecucionTarea.update({ where: { id: f.id }, data: { finalizadaEn: new Date(Date.now() - 11 * 60_000) } });
  fallar = false;
  assert.equal((await E.ejecutar('vencimiento-dictamen', 'manual', junio)).estado, 'ejecutada');
  f = await db.ejecucionTarea.findFirstOrThrow({ where: { id: f.id } });
  assert.equal(f.intentos, 3); assert.equal(f.estado, 'EXITOSA'); assert.deepEqual(f.resultado, { marcadas: 0 }); assert.equal(f.error, null);
  await db.ejecucionTarea.create({ data: { tarea: 'vencimiento-dictamen', ventana: '2031-06-11', estado: 'FALLIDA', dueno: 'x', intentos: 3, leaseHasta: new Date(), finalizadaEn: new Date(Date.now() - 86_400_000) } });
  fallar = true;
  assert.equal((await E.ejecutar('vencimiento-dictamen', 'manual', ba('2031-06-11T12:00:00'))).estado, 'omitida', 'tope de 3 intentos');
  bien('reintentos: fallo registrado en una línea sin stack; espera 5 → 10 min; éxito al 3.er intento; con 3 fallos no reintenta sola');

  // Atrasos y catch-up controlado.
  const G = new TareasService(dbA);
  let recuperadas = 0;
  G.registrar('abandono-servicio', async () => { recuperadas++; return { avisos: 0 }; });
  const def = TAREAS['abandono-servicio'];
  const dentro = ba('2031-07-10T09:00:00'); // 1,5 h tras las 7:30, dentro del retraso máximo (6 h)
  const fuera = ba('2031-07-11T18:00:00'); // 10,5 h tras las 7:30
  assert.equal((await G.estado(dentro)).find((x) => x.tarea === 'abandono-servicio').atrasada, false);
  const rev = await G.revisar(dentro);
  assert.deepEqual(rev.map((x) => [x.tarea, x.ventana, x.estado]), [['abandono-servicio', '2031-07-10', 'ejecutada']]);
  assert.equal((await db.ejecucionTarea.findFirstOrThrow({ where: { tarea: 'abandono-servicio', ventana: '2031-07-10' } })).origen, 'revision');
  assert.deepEqual(await G.revisar(dentro), [], 'la ventana ya exitosa no se repite');
  const est = (await G.estado(fuera)).find((x) => x.tarea === 'abandono-servicio');
  assert.equal(est.atrasada, true); assert.equal(est.ventana, '2031-07-11');
  assert.deepEqual(await G.revisar(fuera), [], 'atrasada: no se ejecuta sola');
  assert.equal(await db.ejecucionTarea.count({ where: { tarea: 'abandono-servicio', ventana: '2031-07-11' } }), 0);
  assert.equal(recuperadas, 1);
  assert.equal(ventanaVigente(def, fuera).programada.toISOString(), '2031-07-11T10:30:00.000Z');
  bien('catch-up: ventana vencida dentro del retraso máximo se recupera una vez (origen revision); fuera del máximo queda «atrasada» y no corre sola');

  // Registro sin datos personales.
  const filas = JSON.stringify(await db.ejecucionTarea.findMany());
  assert.ok(!/@demo\.edu\.ar|dni|apellido/i.test(filas), 'ejecuciones sin PII');
  bien('ejecuciones_tarea: solo contadores, instancia (host-pid-aleatorio), duración y error acotado; sin correos ni datos de agentes');

  await dbA.$disconnect(); await dbB.$disconnect();
  console.log(`tareas007: ${n} verificaciones`);
} finally {
  for (const p of otros) if (p.exitCode === null) p.kill('SIGKILL');
  await db.$disconnect();
}
