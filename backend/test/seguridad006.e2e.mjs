// SPEC-006 · Seguridad verificable por HTTP sobre la API real (Nest + Prisma + PostgreSQL efímero, throttler real).
// Ejecutar con ejecutar-e2e.mjs sobre una base recién sembrada. Usuarios y datos sintéticos del seed.
// Cubre S01–S05, S08 (matriz automática de las 185 rutas), S06/S08 objeto ajeno, S09–S12.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { loginCompleto, ventanaNueva } from './primer-ingreso.mjs';

const require = createRequire(import.meta.url);
const rutas = require('./rutas006.cjs');
const { codigoParaPaso, desdeBase32 } = require('../dist/common/totp.js');
const { LIMITES } = require('../dist/common/throttling.js');
const db = new PrismaClient();
await verificar(db);
const API = process.env.API_URL, PW = process.env.SEED_ADMIN_PASSWORD;
assert.equal(API, 'http://127.0.0.1:' + process.env.PORT + '/api');
let n = 0;
const bien = (m) => { n++; console.log('✔ ' + m); };

// Ritmo bajo el límite general real (no se desactiva ni se elude: se espera la ventana).
let enVentana = 0;
async function ritmo() { if (++enVentana >= LIMITES.general.limit - 20) { await ventanaNueva(); enVentana = 0; } }
async function req(token, method, path, body, { form = false, headers = {}, cookie } = {}) {
  await ritmo();
  const h = { 'X-Requested-With': 'EduLicencias', ...headers };
  if (token) h.Authorization = 'Bearer ' + token;
  if (cookie) h.Cookie = cookie;
  if (body !== undefined && !form) h['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers: h, body: form ? body : body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : await r.arrayBuffer(), headers: r.headers };
}
const login = async (email) => { const r = await loginCompleto(req, email, PW); enVentana += 3; return { token: r.data.accessToken, usuario: r.data.usuario }; };
const cookieDe = (r) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('edu_rt=')) ?? null;
const conParams = (ruta) => ruta.replace('/api', '').replace(/:([A-Za-z]+)/g, () => randomUUID());

try {
  const laura = await login('laura.garcia@demo.edu.ar');
  const martin = await login('martin.fernandez@demo.edu.ar');
  const dire = await login('direccion@demo.edu.ar');
  const admin = await login('admin@demo.edu.ar');

  // ── S08 (a): matriz automática — toda ruta no pública exige sesión ──
  const protegidas = rutas.filter((r) => !r.publico);
  const sinSesion = [];
  for (const r of protegidas) {
    const x = await req(null, r.metodo, conParams(r.ruta), ['POST', 'PUT', 'PATCH'].includes(r.metodo) ? {} : undefined);
    if (x.status !== 401) sinSesion.push(`${r.metodo} ${r.ruta} → ${x.status}`);
  }
  assert.deepEqual(sinSesion, [], 'rutas no públicas accesibles sin sesión');
  assert.deepEqual(rutas.filter((r) => r.publico).map((r) => r.ruta).sort(),
    ['/api/auth/login', '/api/auth/login/2fa', '/api/auth/logout', '/api/auth/refresh', '/api/salud/listo', '/api/salud/vivo', '/api/tareas/:nombre/ejecutar']);
  // Públicas sin sesión de usuario: la de tareas exige credencial de servicio (sin ella 401; ver tareas007).
  assert.equal((await req(null, 'POST', '/tareas/purgar-sesiones/ejecutar')).status, 401);
  bien(`S08 matriz: ${protegidas.length}/${protegidas.length} rutas no públicas → 401 sin sesión; 7 públicas: login, 2FA, logout, refresh, sondas de salud y tareas (credencial de servicio)`);

  // ── S08 (b)/S07: cada ruta con permiso rechaza (403) a quien no lo tiene, para docente y directivo ──
  for (const [nombre, u] of [['docente', laura], ['directivo', dire]]) {
    const permisos = (await req(u.token, 'GET', '/auth/me')).data.permisos;
    const ajenas = rutas.filter((r) => r.permisos.length && !r.permisos.some((p) => permisos.includes(p)));
    const fugas = [];
    for (const r of ajenas) {
      const x = await req(u.token, r.metodo, conParams(r.ruta), ['POST', 'PUT', 'PATCH'].includes(r.metodo) ? {} : undefined);
      if (x.status !== 403) fugas.push(`${r.metodo} ${r.ruta} → ${x.status}`);
    }
    assert.deepEqual(fugas, [], `rutas con permiso accesibles para ${nombre}`);
    bien(`S07/S08 ${nombre}: ${ajenas.length} rutas que exigen permisos que no tiene → 403 (deny por permiso, antes de validar parámetros)`);
  }
  const dPerm = (await req(dire.token, 'GET', '/auth/me')).data.permisos;
  assert.ok(dPerm.includes('cierres.reabrir') && !dPerm.includes('cierres.cerrar'), 'Dirección reabre pero no cierra');
  const sPerm = (await db.rolPermiso.findMany({ where: { rol: { codigo: 'SECRETARIA' } }, include: { permiso: true } })).map((x) => x.permiso.codigo);
  assert.ok(sPerm.includes('cierres.cerrar') && !sPerm.includes('cierres.reabrir'), 'Secretaría cierra pero no reabre');
  assert.ok(!sPerm.includes('importacion.compensar'), 'aplicar y compensar separados');
  bien('S07 separación de funciones: cierre (Secretaría) ≠ reapertura (Dirección); aplicar ≠ compensar importaciones');

  // ── Fixtures de Martín (objetos ajenos para Laura) ──
  const yoM = (await req(martin.token, 'GET', '/docentes/yo')).data;
  const yoL = (await req(laura.token, 'GET', '/docentes/yo')).data;
  const tipos = (await req(martin.token, 'GET', '/tipos-licencia?vigentes=true')).data;
  const raz = tipos.find((t) => t.codigo === 'RAZ-PART');
  const iso = (d) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
  const solM = await req(martin.token, 'POST', '/solicitudes', { tipoLicenciaId: raz.id, designacionIds: [yoM.designaciones[0].id], fechaDesde: iso(40), fechaHasta: iso(40) });
  assert.equal(solM.status, 201, JSON.stringify(solM.data));
  const fd = new FormData();
  fd.append('tipoDocumento', 'NOTA'); fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n%sintetico\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')], { type: 'application/pdf' }), 'nota.pdf');
  const adj = await req(martin.token, 'POST', `/solicitudes/${solM.data.id}/documentos`, fd, { form: true });
  assert.equal(adj.status, 201, JSON.stringify(adj.data));
  const solMartin = (await req(martin.token, 'GET', `/solicitudes/${solM.data.id}`)).data;
  const docM = solMartin.documentos?.[0];
  assert.ok(docM?.archivoId || docM?.archivo?.id, 'documento con archivo');
  const archivoM = docM.archivoId ?? docM.archivo.id;
  const antes = await db.solicitudLicencia.findUniqueOrThrow({ where: { id: solM.data.id }, include: { documentos: true } });

  // ── S06/S08: docente contra objetos de otro docente (rutas sin permiso declarado, control en el servicio) ──
  const vacio = (campo = 'tipoDocumento') => { const f = new FormData(); f.append(campo, 'NOTA'); f.append('archivo', new Blob([Buffer.from('%PDF-1.4\n%%EOF')], { type: 'application/pdf' }), 'x.pdf'); return f; };
  const intentos = [
    ['GET', `/docentes/${yoM.id}`], ['GET', `/docentes/${yoM.id}/licencias`], ['POST', `/docentes/${yoM.id}/documentos`, vacio('tipo'), true],
    ['GET', `/nomenclador/saldos/${yoM.id}`], ['GET', `/nomenclador/saldos/${yoM.id}/movimientos`],
    ['GET', `/secretaria/documentos/docentes/${yoM.id}/planilla-personal`], ['GET', `/secretaria/documentos/docentes/${yoM.id}/constancias?corte=2026-12-01`],
    ['POST', `/secretaria/documentos/docentes/${yoM.id}/constancia`, {}],
    ['GET', `/solicitudes/${solM.data.id}`], ['GET', `/solicitudes/${solM.data.id}/conflictos`], ['GET', `/solicitudes/${solM.data.id}/simulacion`],
    ['GET', `/solicitudes/${solM.data.id}/disposicion.pdf`], ['PATCH', `/solicitudes/${solM.data.id}`, { motivo: 'intento ajeno' }],
    ['POST', `/solicitudes/${solM.data.id}/presentar`, {}], ['POST', `/solicitudes/${solM.data.id}/anular`, { comentario: 'intento ajeno' }],
    ['POST', `/solicitudes/${solM.data.id}/partir`, {}], ['POST', `/solicitudes/${solM.data.id}/documentos`, vacio(), true],
    ['DELETE', `/solicitudes/${solM.data.id}/documentos/${docM.id}`], ['GET', `/archivos/${archivoM}`],
  ];
  const abiertas = [], estados = {};
  for (const [m, p, b, form] of intentos) {
    const x = await req(laura.token, m, p, b, { form });
    estados[`${m} ${p.replace(/[0-9a-f-]{36}/g, ':id')}`] = x.status;
    if (![403, 404].includes(x.status)) abiertas.push(`${m} ${p} → ${x.status}`);
  }
  assert.deepEqual(abiertas, [], 'objeto ajeno accesible');
  const despues = await db.solicitudLicencia.findUniqueOrThrow({ where: { id: solM.data.id }, include: { documentos: true } });
  assert.equal(despues.version, antes.version); assert.equal(despues.estado, antes.estado); assert.equal(despues.documentos.length, antes.documentos.length);
  console.log('  objeto ajeno: ' + Object.entries(estados).map(([k, v]) => `${k}=${v}`).join(' · '));
  bien(`S06/S08 docente contra ${intentos.length} rutas con objeto de otro docente: 403/404 y el objeto queda intacto`);
  const lista = (await req(laura.token, 'GET', '/solicitudes')).data;
  const filas = Array.isArray(lista) ? lista : lista.items ?? lista.datos ?? [];
  assert.ok(!JSON.stringify(filas).includes(solM.data.id) && !JSON.stringify(filas).includes(yoM.id), 'el listado no incluye solicitudes ajenas');
  const emis = await req(laura.token, 'GET', `/secretaria/emisiones?docenteId=${yoM.id}`);
  assert.ok([403, 404].includes(emis.status) || !JSON.stringify(emis.data).includes(yoM.id), 'emisiones ajenas');
  bien('S06 listados de docente: sin solicitudes ni emisiones de otros agentes (filtro por ámbito en servidor, aunque se pida docenteId ajeno)');
  // Existencia: objeto ajeno real vs. UUID inexistente
  const real = await req(laura.token, 'GET', `/solicitudes/${solM.data.id}`), inexistente = await req(laura.token, 'GET', `/solicitudes/${randomUUID()}`);
  const realA = await req(laura.token, 'GET', `/archivos/${archivoM}`), inexA = await req(laura.token, 'GET', `/archivos/${randomUUID()}`);
  console.log(`  existencia: solicitud ajena ${real.status} vs inexistente ${inexistente.status}; archivo ajeno ${realA.status} vs inexistente ${inexA.status}`);
  globalThis.__existencia = { sol: [real.status, inexistente.status], arch: [realA.status, inexA.status] };
  bien('S08 existencia de objetos ajenos medida (ver informe: códigos distintos revelan existencia de IDs, que son UUID v4 no enumerables)');

  // ── S05: escalamiento y asignación masiva ──
  assert.equal((await req(laura.token, 'POST', '/solicitudes', { docenteId: yoM.id, tipoLicenciaId: raz.id, designacionIds: [yoM.designaciones[0].id], fechaDesde: iso(41), fechaHasta: iso(41) })).status >= 400, true);
  assert.equal(await db.solicitudLicencia.count({ where: { docenteId: yoM.id, fechaDesde: new Date(iso(41) + 'T00:00:00Z') } }), 0);
  const uL = (await req(laura.token, 'GET', '/auth/me')).data;
  for (const [m, p, b] of [['PATCH', `/usuarios/${uL.id}`, { roles: ['ADMIN'] }], ['POST', '/usuarios', { email: 'x@prueba.invalid', roles: ['ADMIN'] }]]) {
    assert.equal((await req(laura.token, m, p, b)).status, 403, `${m} ${p}`);
  }
  assert.equal((await req(laura.token, 'PATCH', `/solicitudes/${(await req(laura.token, 'POST', '/solicitudes', { tipoLicenciaId: raz.id, designacionIds: [yoL.designaciones[0].id], fechaDesde: iso(42), fechaHasta: iso(42) })).data.id}`, { institucionId: randomUUID(), docenteId: yoM.id })).status, 400);
  assert.equal((await req(null, 'POST', '/auth/login', { email: 'laura.garcia@demo.edu.ar', password: PW, institucionId: randomUUID() })).status, 400);
  const yo2 = await db.usuario.findUniqueOrThrow({ where: { id: uL.id }, include: { roles: { include: { rol: true } } } });
  assert.deepEqual(yo2.roles.map((r) => r.rol.codigo), ['DOCENTE']);
  bien('S05 docente: no crea solicitudes para otro agente, no cambia roles ni usuarios (403); campos institucionId/docenteId extra → 400');

  // ── S09: entradas maliciosas en filtros y textos ──
  for (const q of ["' OR 1=1 --", '%_%', '\\', '"; DROP TABLE docentes; --', '<script>alert(1)</script>']) {
    const x = await req(admin.token, 'GET', '/docentes?buscar=' + encodeURIComponent(q));
    assert.equal(x.status, 200, `${q} → ${x.status}`);
    const filasQ = x.data.items ?? x.data.datos ?? x.data;
    assert.ok(Array.isArray(filasQ) && filasQ.length === 0, `«${q}» no debe devolver todos los registros`);
  }
  assert.ok((await db.docente.count()) > 0);
  const normal = (await req(admin.token, 'GET', '/docentes?buscar=garc')).data.items;
  assert.ok(normal.length > 0 && normal.every((d) => /garc/i.test(d.apellido + d.nombre)), 'búsqueda literal sigue funcionando');
  const audG = await req(admin.token, 'GET', '/auditoria?buscar=_');
  assert.ok(audG.data.items.every((x) => x.accion.includes('_')), '«_» literal en auditoría solo trae acciones con guion bajo');
  for (const ruta of ['/usuarios?buscar=%25', '/solicitudes?buscar=%25', '/auditoria?buscar=%25', '/reemplazos?buscar=%25']) {
    const x = await req(admin.token, 'GET', ruta);
    const filas = x.data.items ?? x.data;
    assert.ok(x.status === 200 && Array.isArray(filas) && filas.length === 0, `${ruta} → ${x.status} ${Array.isArray(filas) ? filas.length : ''}`);
  }
  assert.equal((await req(admin.token, 'GET', '/docentes?pagina=-1&porPagina=100000')).status, 400);
  const html = [];
  (function rec(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) rec(p); else if (/\.tsx?$/.test(f) && readFileSync(p, 'utf8').includes('dangerouslySetInnerHTML')) html.push(p); } })('../frontend/src');
  assert.deepEqual(html, [], 'el frontend no inyecta HTML');
  const raw = [];
  (function rec(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) rec(p); else if (/\.ts$/.test(f) && !f.endsWith('.spec.ts') && /\$(queryRaw|executeRaw)Unsafe\s*\((?!\s*`(SAVEPOINT|RELEASE|ROLLBACK)[^`$]*\$\{sp\})/.test(readFileSync(p, 'utf8'))) raw.push(p); } })('src');
  console.log('  SQL Unsafe fuera de savepoints: ' + (raw.length ? raw.join(', ') : 'ninguno'));
  globalThis.__rawUnsafe = raw;
  bien('S09 inyección SQL/LIKE/HTML en búsquedas (docentes, usuarios, solicitudes, auditoría, reemplazos): comodines literales, sin 500 ni efectos; paginación fuera de rango 400; frontend sin dangerouslySetInnerHTML');

  // ── S10: traversal, MIME falso, tamaño y descarga directa ──
  assert.equal((await req(admin.token, 'GET', '/archivos/..%2F..%2F..%2Fetc%2Fpasswd')).status, 400);
  assert.equal((await req(admin.token, 'GET', '/archivos/' + encodeURIComponent('../../package.json'))).status, 400);
  const falso = new FormData(); falso.append('tipoDocumento', 'NOTA'); falso.append('archivo', new Blob([Buffer.from('MZ\x90\x00 ejecutable')], { type: 'application/pdf' }), 'nota.pdf');
  assert.equal((await req(martin.token, 'POST', `/solicitudes/${solM.data.id}/documentos`, falso, { form: true })).status, 400);
  const grande = new FormData(); grande.append('tipoDocumento', 'NOTA'); grande.append('archivo', new Blob([Buffer.alloc(11 * 1024 * 1024, 0x25)], { type: 'application/pdf' }), 'g.pdf');
  assert.equal((await req(martin.token, 'POST', `/solicitudes/${solM.data.id}/documentos`, grande, { form: true })).status, 413);
  const st = await fetch(API.replace('/api', '') + '/storage/' + archivoM);
  assert.ok([404, 401].includes(st.status), 'storage no servido estáticamente');
  const arch = await db.archivo.findUniqueOrThrow({ where: { id: archivoM } });
  assert.ok(!arch.ruta.includes('..') && !arch.ruta.includes('nota.pdf'), 'ruta interna aleatoria, sin el nombre original');
  bien('S10 traversal → 400 (UUID), MIME falso → 400, 11 MB → 413, sin servidor estático de storage, ruta interna sin nombre original');

  // ── S11: auditoría protegida en la base y sin secretos ──
  await assert.rejects(db.$executeRawUnsafe('UPDATE auditoria SET accion = accion WHERE id IN (SELECT id FROM auditoria LIMIT 1)'));
  await assert.rejects(db.$executeRawUnsafe('DELETE FROM auditoria WHERE id IN (SELECT id FROM auditoria LIMIT 1)'));
  const aud = JSON.stringify(await db.auditoria.findMany({ take: 2000, orderBy: { fecha: 'desc' } }));
  assert.ok(!aud.includes(PW) && !/\$2[aby]\$\d\d\$/.test(aud) && !aud.includes('accessToken') && !/"totpSecreto":"/.test(aud), 'auditoría sin contraseñas, hashes, tokens ni semillas');
  bien('S11 auditoría: UPDATE/DELETE rechazados por la base; sin contraseñas, hashes bcrypt, tokens ni semillas TOTP');

  // ── S01: login sin enumeración y con límite ──
  const malUser = await req(null, 'POST', '/auth/login', { email: `noexiste-${randomUUID().slice(0, 8)}@prueba.invalid`, password: 'Incorrecta-123456' });
  const malPw = await req(null, 'POST', '/auth/login', { email: 'representante@demo.edu.ar', password: 'Incorrecta-123456' });
  assert.equal(malUser.status, 401); assert.equal(malPw.status, 401);
  assert.deepEqual(malUser.data.message, malPw.data.message, 'mismo mensaje para usuario inexistente y contraseña incorrecta');
  const t = async (email) => { const t0 = performance.now(); await req(null, 'POST', '/auth/login', { email, password: 'Incorrecta-123456' }); return performance.now() - t0; };
  const tInex = (await t(`noexiste2-${randomUUID().slice(0, 6)}@prueba.invalid`)), tExis = (await t('representante@demo.edu.ar'));
  console.log(`  tiempos de login fallido: inexistente ${tInex.toFixed(0)} ms, existente ${tExis.toFixed(0)} ms`);
  await ventanaNueva(); enVentana = 0;
  const victima = `fuerza-${randomUUID().slice(0, 8)}@prueba.invalid`;
  const cods = [];
  for (let i = 0; i < LIMITES.loginPorEmail.limit + 2; i++) cods.push((await req(null, 'POST', '/auth/login', { email: victima, password: 'Incorrecta-' + i })).status);
  assert.ok(cods.includes(429), 'límite de intentos: ' + cods.join(','));
  bien(`S01 login: 401 idéntico para usuario inexistente y clave errónea (hash ficticio); fuerza bruta → 429 tras ${cods.indexOf(429)} intentos`);
  await ventanaNueva(); enVentana = 0;

  // ── S02/S04: refresh, cookies, CSRF, CORS, revocación ──
  const rep = await loginCompleto(req, 'representante@demo.edu.ar', PW); enVentana += 3;
  const setCookie = rep.headers.getSetCookie().find((c) => c.startsWith('edu_rt='));
  assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /SameSite=Strict/i); assert.match(setCookie, /Path=\/api\/auth/i);
  assert.ok(!JSON.stringify(rep.data).includes(cookieDe(rep).split('=')[1]), 'el refresh token no viaja en el cuerpo');
  let ck = cookieDe(rep);
  const sinCabecera = await fetch(API + '/auth/refresh', { method: 'POST', headers: { Cookie: ck } });
  assert.equal(sinCabecera.status, 403, 'refresh sin X-Requested-With (CSRF)');
  const evil = await fetch(API + '/auth/refresh', { method: 'OPTIONS', headers: { Origin: 'https://evil.invalid', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-requested-with' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  const okO = await fetch(API + '/auth/refresh', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-requested-with' } });
  assert.equal(okO.headers.get('access-control-allow-origin'), 'http://localhost:5173'); assert.equal(okO.headers.get('access-control-allow-credentials'), 'true');
  bien('S04 cookie HttpOnly + SameSite=Strict + Path=/api/auth; refresh sin cabecera anti-CSRF → 403; CORS: origen ajeno sin ACAO, origen exacto con credenciales');
  // Refresh concurrente del mismo cliente (gracia) y reutilización desde otro equipo (robo).
  const dos = await Promise.all([0, 1].map(() => req(null, 'POST', '/auth/refresh', undefined, { cookie: ck })));
  assert.deepEqual(dos.map((x) => x.status), [200, 200], 'refresh concurrente del mismo cliente');
  const nuevo = cookieDe(dos[0]);
  const tokNuevo = dos[0].data.accessToken;
  assert.equal((await req(tokNuevo, 'GET', '/auth/me')).status, 200);
  await esperar(31_000); // fuera de la gracia de rotación
  const robo = await req(null, 'POST', '/auth/refresh', undefined, { cookie: ck, headers: { 'User-Agent': 'otro-equipo' } });
  assert.equal(robo.status, 401, 'token rotado reutilizado');
  assert.equal((await req(tokNuevo, 'GET', '/auth/me')).status, 401, 'la reutilización revoca la familia y los access tokens');
  assert.equal((await req(null, 'POST', '/auth/refresh', undefined, { cookie: nuevo })).status, 401);
  bien('S02 refresh: dos concurrentes del mismo cliente 200; token rotado reutilizado fuera de gracia → 401 y revoca sesiones y access tokens');
  // Logout global y cambio de contraseña invalidan access tokens previos.
  let s1 = (await loginCompleto(req, 'direccion@demo.edu.ar', PW)).data.accessToken; enVentana += 3;
  const s2 = (await loginCompleto(req, 'direccion@demo.edu.ar', PW)).data.accessToken; enVentana += 3;
  assert.equal((await req(s1, 'POST', '/auth/logout-global')).status < 300, true);
  assert.equal((await req(s2, 'GET', '/auth/me')).status, 401, 'logout global invalida otros tokens');
  await ventanaNueva(); enVentana = 0;
  s1 = (await loginCompleto(req, 'direccion@demo.edu.ar', PW)).data.accessToken; enVentana += 3;
  const tmp = 'Temporal-006-' + randomUUID().slice(0, 8) + 'aA1';
  assert.equal((await req(s1, 'POST', '/auth/cambiar-password', { actual: PW, nueva: tmp })).status, 204);
  assert.equal((await req(s1, 'GET', '/auth/me')).status, 401, 'cambio de contraseña invalida el token anterior');
  const s3 = (await req(null, 'POST', '/auth/login', { email: 'direccion@demo.edu.ar', password: tmp })).data.accessToken;
  assert.equal((await req(s3, 'POST', '/auth/cambiar-password', { actual: tmp, nueva: PW })).status, 204);
  // Desactivar un usuario invalida su acceso de inmediato.
  const s4 = (await req(null, 'POST', '/auth/login', { email: 'direccion@demo.edu.ar', password: PW })).data.accessToken;
  const uDir = await db.usuario.findFirstOrThrow({ where: { email: 'direccion@demo.edu.ar' } });
  await db.usuario.update({ where: { id: uDir.id }, data: { activo: false } });
  assert.equal((await req(s4, 'GET', '/auth/me')).status, 401, 'usuario desactivado');
  await db.usuario.update({ where: { id: uDir.id }, data: { activo: true } });
  bien('S02 logout global, cambio de contraseña y desactivación invalidan los access tokens vigentes');
  await ventanaNueva(); enVentana = 0;

  // ── S03: 2FA (enrolamiento, replay, código erróneo, desactivación) ──
  const uRep = await db.usuario.findFirstOrThrow({ where: { email: 'secretaria@demo.edu.ar' } });
  const s5 = (await loginCompleto(req, 'secretaria@demo.edu.ar', PW)).data.accessToken; enVentana += 3;
  assert.ok(s5, 'login secretaria');
  const ini = await req(s5, 'POST', '/auth/2fa/iniciar');
  assert.ok(ini.status < 300 && /^[A-Z2-7]+=*$/.test(ini.data.secreto), `2fa/iniciar → ${ini.status} ${JSON.stringify(ini.data?.message ?? Object.keys(ini.data ?? {}))}`);
  const sec = desdeBase32(ini.data.secreto);
  const paso = () => Math.floor(Date.now() / 30000);
  assert.equal((await req(s5, 'POST', '/auth/2fa/activar', { codigo: '000000' === codigoParaPaso(sec, paso()) ? '111111' : '000000' })).status, 400);
  let p0 = paso();
  assert.ok((await req(s5, 'POST', '/auth/2fa/activar', { codigo: codigoParaPaso(sec, p0) })).status < 300);
  const u2 = await db.usuario.findUniqueOrThrow({ where: { id: uRep.id } });
  assert.ok(u2.totpActivo && !u2.totpSecreto.includes(ini.data.secreto), 'semilla cifrada en reposo');
  const l1 = await req(null, 'POST', '/auth/login', { email: 'secretaria@demo.edu.ar', password: PW });
  assert.ok(l1.data.requiere2fa && l1.data.desafio && !l1.data.accessToken, 'login exige segundo factor');
  const replay = await req(null, 'POST', '/auth/login/2fa', { desafio: l1.data.desafio, codigo: codigoParaPaso(sec, p0) });
  assert.equal(replay.status, 401, 'replay del código ya usado');
  while (paso() === p0) await esperar(1000);
  p0 = paso();
  const l2 = await req(null, 'POST', '/auth/login/2fa', { desafio: l1.data.desafio, codigo: codigoParaPaso(sec, p0) });
  assert.equal(l2.status, 200); assert.ok(l2.data.accessToken);
  while (paso() === p0) await esperar(1000);
  assert.ok((await req(l2.data.accessToken, 'POST', '/auth/2fa/desactivar', { password: PW, codigo: codigoParaPaso(sec, paso()) })).status < 300);
  const evs = (await db.auditoria.findMany({ where: { entidadId: uRep.id, accion: { startsWith: 'TOTP' } } })).map((x) => x.accion);
  assert.ok(['TOTP_INICIADO', 'TOTP_ACTIVADO'].every((x) => evs.includes(x)));
  assert.ok(!JSON.stringify(await db.auditoria.findMany({ where: { entidadId: uRep.id } })).includes(ini.data.secreto));
  bien('S03 2FA: código erróneo 400, activación auditada, semilla cifrada, login exige desafío, replay del mismo paso → 401, desactivación con clave + código');

  // ── S12: secretos sintéticos fuera de respuestas y builds ──
  const us = await req(admin.token, 'GET', '/usuarios');
  assert.ok(!/passwordHash|totpSecreto|tokenVersion/.test(JSON.stringify(us.data)), 'usuarios sin hash ni semilla');
  const secretos = [PW, process.env.JWT_ACCESS_SECRET, process.env.CLAVE_CIFRADO, process.env.DATABASE_URL].filter(Boolean);
  const fugas = [];
  for (const raiz of ['../frontend/dist', 'dist']) (function rec(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) rec(p); else { const c = readFileSync(p, 'latin1'); if (secretos.some((s) => c.includes(s))) fugas.push(p); } } })(raiz);
  assert.deepEqual(fugas, []);
  const err = await req(admin.token, 'GET', '/docentes/' + 'x'.repeat(40));
  assert.ok(!/at .*\.js:\d+|node_modules|prisma/i.test(JSON.stringify(err.data)), 'errores sin stack');
  bien('S12 sin hash/semilla/versión de token en /usuarios; secretos del entorno ausentes de dist (frontend y backend); errores sin stack');
  console.log(`seguridad006: ${n} verificaciones`);
} finally {
  await db.$disconnect();
}
