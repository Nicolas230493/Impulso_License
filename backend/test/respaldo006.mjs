// SPEC-006 · CAL-003 / SPEC-007 F13: ensayo de backup y restauración de base + objetos con datos sintéticos (DB-008).
// Fases (cada una dentro de `lab backend N`):
//   node test/respaldo006.mjs preparar    → base origen: datos y adjuntos ficticios vía API; huellas a $HOME/respaldo006.json
//   (lab backup ORIGEN; copia del almacenamiento; lab restaurar DESTINO)
//   node test/respaldo006.mjs verificar   → base destino: conteos, md5 por tabla, FK, auditoría, bytes de objetos y API
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { loginCompleto } from './primer-ingreso.mjs';

const fase = process.argv[2];
assert.ok(['preparar', 'verificar'].includes(fase));
const db = new PrismaClient();
await verificar(db);
const API = process.env.API_URL, DIR = process.env.STORAGE_DIR, SALIDA = join(process.env.HOME, 'respaldo006.json');
let n = 0;
// Credencial sintética común a las dos fases (derivada del marcador del laboratorio efímero; nunca se imprime).
const CLAVE_ENSAYO = 'Aa1!' + createHash('sha256').update('respaldo006:' + process.env.LAB_MARCA).digest('hex').slice(0, 24);
const bien = (m) => { n++; console.log('✔ ' + m); };

async function huellas() {
  const tablas = (await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`).map((t) => t.tablename);
  const r = {};
  for (const t of tablas) {
    const [x] = await db.$queryRawUnsafe(`SELECT count(*)::int AS c, md5(coalesce(string_agg(z::text, '|' ORDER BY z::text), '')) AS h FROM "${t.replace(/"/g, '')}" z`);
    r[t] = x;
  }
  const fk = await db.$queryRaw`SELECT count(*)::int AS c FROM pg_constraint WHERE contype = 'f' AND NOT convalidated`;
  const trig = await db.$queryRaw`SELECT count(*)::int AS c FROM pg_trigger WHERE NOT tgisinternal`;
  const objetos = {};
  (function rec(d) { try { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) rec(p); else objetos[relative(DIR, p)] = createHash('sha256').update(readFileSync(p)).digest('hex'); } } catch { /* sin almacenamiento */ } })(DIR);
  const archivos = await db.archivo.findMany({ select: { id: true, ruta: true, sha256: true }, orderBy: { id: 'asc' } });
  return { tablas: r, fkSinValidar: fk[0].c, triggers: trig[0].c, objetos, archivos };
}

async function conApi(fn) {
  const api = spawn(process.execPath, ['dist/main.js'], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 90; i++) { try { if ((await fetch(API + '/salud/listo')).status === 200) break; } catch { /* arrancando */ } await esperar(500); }
    const req = async (token, method, path, body, form = false) => {
      const h = { 'X-Requested-With': 'EduLicencias' };
      if (token) h.Authorization = 'Bearer ' + token;
      if (body && !form) h['Content-Type'] = 'application/json';
      const r = await fetch(API + path, { method, headers: h, body: form ? body : body ? JSON.stringify(body) : undefined });
      const ct = r.headers.get('content-type') ?? '';
      return { status: r.status, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
    };
    return await fn(req);
  } finally {
    api.kill('SIGTERM');
    await esperar(500);
  }
}

try {
  if (fase === 'preparar') {
    const subidos = await conApi(async (req) => {
      const A = (await loginCompleto(req, 'admin@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
      const docentes = (await req(A, 'GET', '/docentes?porPagina=5')).data.items;
      const r = [];
      for (const [i, d] of docentes.entries()) {
        const pdf = Buffer.from(`%PDF-1.4\n%respaldo sintetico ${i}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
        const fd = new FormData(); fd.append('tipo', 'DNI'); fd.append('archivo', new Blob([pdf], { type: 'application/pdf' }), `ficticio-${i}.pdf`);
        const s = await req(A, 'POST', `/docentes/${d.id}/documentos`, fd, true);
        assert.equal(s.status, 201, JSON.stringify(s.data));
        r.push({ id: s.data.archivo.id, sha: createHash('sha256').update(pdf).digest('hex') });
        const b = await req(A, 'GET', `/archivos/${s.data.archivo.id}`);
        assert.equal(createHash('sha256').update(b.data).digest('hex'), r.at(-1).sha);
      }
      assert.equal((await req(A, 'POST', '/auth/cambiar-password', { actual: process.env.SEED_ADMIN_PASSWORD, nueva: CLAVE_ENSAYO })).status, 204);
      return r;
    });
    const h = await huellas();
    assert.equal(Object.keys(h.objetos).length, subidos.length);
    writeFileSync(SALIDA, JSON.stringify({ ...h, subidos }));
    bien(`origen: ${Object.keys(h.tablas).length} tablas, ${h.archivos.length} archivos (${subidos.length} adjuntos ficticios descargados con su SHA-256), ${h.triggers} triggers`);
  } else {
    const o = JSON.parse(readFileSync(SALIDA, 'utf8'));
    const d = await huellas();
    const distintas = Object.keys(o.tablas).filter((t) => JSON.stringify(o.tablas[t]) !== JSON.stringify(d.tablas[t]));
    assert.deepEqual(distintas, [], 'tablas con conteo o md5 distinto');
    assert.deepEqual(Object.keys(d.tablas).sort(), Object.keys(o.tablas).sort());
    assert.equal(d.fkSinValidar, 0); assert.equal(d.triggers, o.triggers);
    const filas = (t) => o.tablas[t]?.c;
    bien(`base restaurada: ${Object.keys(d.tablas).length} tablas idénticas en conteo y md5 (auditoría ${filas('auditoria')}, licencias ${filas('solicitudes_licencias')}, cierres ${filas('cierres_mensuales') ?? 0}, archivos ${filas('archivos')}); 0 FK sin validar; ${d.triggers} triggers`);
    assert.deepEqual(d.objetos, o.objetos, 'objetos de almacenamiento');
    assert.deepEqual(d.archivos, o.archivos);
    assert.ok(o.archivos.every((a) => d.objetos[a.ruta]), 'cada registro de archivo tiene su objeto');
    bien(`objetos: ${Object.keys(d.objetos).length} archivos con bytes idénticos (SHA-256 del cifrado) y cada fila de «archivos» con su objeto`);
    await db.$executeRawUnsafe('SELECT 1');
    await assert.rejects(db.$executeRawUnsafe('UPDATE auditoria SET accion = accion WHERE id IN (SELECT id FROM auditoria LIMIT 1)'));
    bien('auditoría restaurada sigue inalterable (trigger activo tras restore)');
    // Con otra CLAVE_CIFRADO (esta invocación del laboratorio genera una nueva), los adjuntos no se pueden leer.
    await conApi(async (req) => {
      const A = (await loginCompleto(req, 'admin@demo.edu.ar', CLAVE_ENSAYO)).data.accessToken;
      assert.equal((await req(A, 'GET', '/auth/me')).status, 200);
      assert.equal((await req(A, 'GET', '/docentes?porPagina=1')).status, 200);
      const r = await req(A, 'GET', `/archivos/${o.subidos[0].id}`);
      assert.equal(r.status, 500);
      assert.match(JSON.stringify(r.data), /verificación de integridad/);
    });
    bien('API sobre la base restaurada: login y consultas 200; con una CLAVE_CIFRADO distinta los adjuntos fallan cerrado (500 «verificación de integridad», sin bytes) → la clave se respalda aparte y es parte del RTO');
  }
  console.log(`respaldo006 ${fase}: ${n} verificaciones`);
} finally {
  await db.$disconnect();
}
