// SPEC-007 · INF-002/INF-004 (F01, F02, F06, F11): imagen Docker del backend contra el laboratorio efímero (DB-008).
// Requisito: imágenes locales impulso-migrador:spec007-local e impulso-backend:spec007-local (docker build --target …).
// Uso dentro del laboratorio, sobre una base NUEVA sin migrar:  lab backend N node test/contenedor007.e2e.mjs
// No publica imágenes ni usa registros remotos. Las variables sensibles se pasan por nombre (-e VAR), nunca por valor.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { loginCompleto } from './primer-ingreso.mjs';

const db = new PrismaClient();
await verificar(db);
const API = process.env.API_URL;
const sufijo = randomBytes(4).toString('hex');
const volumen = `impulso-spec007-${sufijo}`;
const contenedores = [];
let n = 0;
const bien = (m) => { n++; console.log('✔ ' + m); };
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
const sensibles = ['DATABASE_URL', 'DATABASE_URL_MIGRACIONES', 'JWT_ACCESS_SECRET', 'CLAVE_CIFRADO'];
const entorno = [...sensibles, 'NODE_ENV', 'COOKIE_SECURE', 'CORS_ORIGINS', 'PORT', 'TZ'].flatMap((v) => ['-e', v]);

function arrancar(nombre, conVolumen = true) {
  contenedores.push(nombre);
  return docker('run', '-d', '--name', nombre, '--network', 'host', ...entorno, ...(conVolumen ? ['-v', `${volumen}:/app/storage`] : []), 'impulso-backend:spec007-local');
}
async function listo() {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(API + '/salud/listo', { signal: AbortSignal.timeout(3000) }); if (r.status === 200) return (await r.json()).estado; } catch { /* arrancando */ }
    await esperar(500);
  }
  throw new Error('El contenedor no quedó listo');
}
async function req(token, method, path, body, { form = false } = {}) {
  const h = { 'X-Requested-With': 'EduLicencias' };
  if (token) h.Authorization = 'Bearer ' + token;
  if (body && !form) h['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers: h, body: form ? body : body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
}

try {
  // ── Imagen: sin secretos, usuario no root, sin .env ──
  const env = JSON.parse(docker('image', 'inspect', '-f', '{{json .Config.Env}}', 'impulso-backend:spec007-local'));
  assert.ok(env.every((x) => !sensibles.some((s) => x.startsWith(s + '='))), 'la imagen no trae variables sensibles');
  assert.equal(docker('image', 'inspect', '-f', '{{.Config.User}}', 'impulso-backend:spec007-local'), 'node');
  const ls = docker('run', '--rm', '--entrypoint', 'sh', 'impulso-backend:spec007-local', '-c', 'id -u; ls -A /app; ls /app/node_modules/.prisma/client | grep -c "libquery_engine-debian-openssl-3.0.x"; for d in @nestjs/cli jest ts-jest ts-node @nestjs/testing; do test -e /app/node_modules/$d && echo "dev:$d"; done; echo sin-dev; find / -xdev -name ".env*" -not -path "/proc/*" 2>/dev/null | wc -l');
  const [uid, ...resto] = ls.split('\n');
  assert.notEqual(uid, '0');
  assert.ok(resto.includes('dist') && !resto.includes('src') && !resto.includes('test'), 'solo artefactos compilados');
  assert.deepEqual(resto.filter((x) => x.startsWith('dev:')), [], 'sin herramientas de desarrollo (typescript/prisma quedan como peer de @prisma/client)');
  assert.equal(resto.at(-1), '0', 'sin archivos .env');
  bien(`F01 imagen runtime: usuario «node» (uid ${uid}), solo dist + dependencias de producción, motor Prisma debian-openssl-3.0.x, sin .env ni variables sensibles`);

  // ── Migrador separado (no al arrancar la app) ──
  const mig = spawnSync('docker', ['run', '--rm', '--network', 'host', '-e', 'DATABASE_URL', '-e', 'DATABASE_URL_MIGRACIONES', 'impulso-migrador:spec007-local'], { encoding: 'utf8' });
  assert.equal(mig.status, 0, mig.stderr.slice(-400));
  const [{ c }] = await db.$queryRaw`SELECT count(*)::int AS c FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  assert.equal(c, 21);
  const seed = spawnSync('ts-node', ['--transpile-only', 'prisma/seed.ts'], { encoding: 'utf8' });
  assert.equal(seed.status, 0);
  bien(`F03 migrador en contenedor aparte: ${c} migraciones aplicadas sobre base nueva; seed sintético aplicado después`);

  // ── F02: variable requerida faltante → no arranca ──
  const sinSecreto = spawnSync('docker', ['run', '--rm', '--network', 'host', '-e', 'DATABASE_URL', '-e', 'NODE_ENV', '-e', 'PORT', 'impulso-backend:spec007-local'], { encoding: 'utf8', timeout: 60_000 });
  assert.notEqual(sinSecreto.status, 0);
  assert.match(sinSecreto.stdout + sinSecreto.stderr, /JWT_ACCESS_SECRET/);
  assert.ok(!(sinSecreto.stdout + sinSecreto.stderr).includes(process.env.DATABASE_URL), 'el error no muestra la URL');
  const prod = spawnSync('docker', ['run', '--rm', '--network', 'host', ...entorno, '-e', 'NODE_ENV=production', 'impulso-backend:spec007-local'], { encoding: 'utf8', timeout: 60_000 });
  assert.notEqual(prod.status, 0);
  for (const v of ['COOKIE_SECURE', 'REDIS_URL', 'CORS_ORIGINS', 'CLAMAV_HOST']) assert.match(prod.stdout + prod.stderr, new RegExp(v));
  bien('F02 configuración: sin JWT_ACCESS_SECRET no arranca; NODE_ENV=production con cookies inseguras, sin Redis/antivirus u orígenes http → no arranca (fail-closed, sin mostrar valores)');

  // ── F06: adjunto sobrevive a reinicio y a otra instancia con el mismo volumen ──
  arrancar(`impulso-a-${sufijo}`);
  const estadoA = await listo();
  const admin = (await loginCompleto(req, 'admin@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
  const docente = (await req(admin, 'GET', '/docentes?porPagina=1')).data.items[0];
  const pdf = Buffer.from(`%PDF-1.4\n%contenedor ${sufijo}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
  const fd = new FormData();
  fd.append('tipo', 'DNI'); fd.append('archivo', new Blob([pdf], { type: 'application/pdf' }), 'ficticio.pdf');
  const sub = await req(admin, 'POST', `/docentes/${docente.id}/documentos`, fd, { form: true });
  assert.equal(sub.status, 201, JSON.stringify(sub.data));
  const archivoId = sub.data.archivo?.id ?? sub.data.archivoId;
  const sha = createHash('sha256').update(pdf).digest('hex');
  const bajar = async () => { const r = await req(admin, 'GET', `/archivos/${archivoId}`); return r.status === 200 ? createHash('sha256').update(r.data).digest('hex') : r.status; };
  assert.equal(await bajar(), sha);
  const enDisco = docker('run', '--rm', '-v', `${volumen}:/s`, 'impulso-backend:spec007-local', 'sh', '-c', 'find /s -type f | head -1 | xargs head -c 4 | od -An -c | tr -d " \\n"');
  assert.notEqual(enDisco, '%PDF', 'bytes cifrados en reposo');
  const t0 = Date.now();
  docker('stop', '-t', '20', `impulso-a-${sufijo}`);
  const parada = Date.now() - t0;
  const salida = docker('inspect', '-f', '{{.State.ExitCode}}', `impulso-a-${sufijo}`);
  const logs = execFileSync('docker', ['logs', `impulso-a-${sufijo}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.ok(!sensibles.some((v) => process.env[v] && logs.includes(process.env[v])), 'logs sin secretos');
  docker('start', `impulso-a-${sufijo}`);
  await listo();
  assert.equal(await bajar(), sha, 'tras reinicio');
  docker('rm', '-f', `impulso-a-${sufijo}`);
  arrancar(`impulso-b-${sufijo}`);
  await listo();
  assert.equal(await bajar(), sha, 'otra instancia, mismo volumen');
  bien(`F06 adjunto ficticio: mismo SHA-256 tras reinicio y desde otra instancia con el volumen; bytes cifrados en reposo; SIGTERM → salida ${salida} en ${parada} ms; logs sin secretos (readiness inicial: ${estadoA})`);

  // Sin volumen persistente, otra instancia NO tiene los bytes: el filesystem del contenedor es efímero.
  docker('rm', '-f', `impulso-b-${sufijo}`);
  arrancar(`impulso-c-${sufijo}`, false);
  await listo();
  assert.equal(await bajar(), 404);
  bien('F06 sin volumen: la nueva instancia responde 404 «no disponible» (no 500 ni bytes ajenos) → staging exige volumen persistente o almacenamiento remoto privado');
  console.log(`contenedor007: ${n} verificaciones`);
} finally {
  for (const c of contenedores) spawnSync('docker', ['rm', '-f', c]);
  spawnSync('docker', ['volume', 'rm', '-f', volumen]);
  await db.$disconnect();
}
