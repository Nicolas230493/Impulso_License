#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Deja el proyecto listo para trabajar, igual en Linux (Mint, Ubuntu, Debian), macOS y Windows 10/11.
// Se puede correr las veces que haga falta: no pisa archivos .env existentes ni datos de la base.
//
//   node scripts/preparar.mjs                (o, desde la raíz: npm run preparar)
//   node scripts/preparar.mjs --sin-docker   solo .env y dependencias (no levanta contenedores ni toca la base)
//   node scripts/preparar.mjs --reinstalar   fuerza la reinstalación de dependencias (npm ci)
//
// Pasos: verifica Node y Docker → crea .env y backend/.env con secretos generados (si faltan) → instala dependencias
// de backend y frontend (las reinstala si node_modules quedó de otro sistema operativo) → genera el cliente de Prisma
// → levanta PostgreSQL y Redis → aplica migraciones → carga los datos de demostración solo si la base estaba vacía.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARCA_PLATAFORMA, PLATAFORMA, dependenciasDeEstaPlataforma, leerEnv } from './comun.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ES_WINDOWS = process.platform === 'win32';
const ARGS = process.argv.slice(2);
const SIN_DOCKER = ARGS.includes('--sin-docker');
const REINSTALAR = ARGS.includes('--reinstalar');

const paso = (t) => console.log(`\n▶ ${t}`);
const aviso = (t) => console.log(`  ! ${t}`);
const fallar = (t) => {
  console.error(`\n✘ ${t}`);
  process.exit(1);
};

/**
 * Ejecuta un comando. npm y npx son .cmd en Windows: desde Node 20.12 solo se pueden lanzar con shell, y se pasan
 * como una sola línea (los argumentos de este script son fijos, sin espacios ni caracteres especiales).
 */
function correr(cmd, argv, { cwd = RAIZ, capturar = false, permitirFallo = false } = {}) {
  const conShell = ES_WINDOWS && (cmd === 'npm' || cmd === 'npx');
  const opciones = { cwd, encoding: 'utf8', stdio: capturar ? ['ignore', 'pipe', 'pipe'] : 'inherit' };
  const r = conShell ? spawnSync([cmd, ...argv].join(' '), { ...opciones, shell: true }) : spawnSync(cmd, argv, opciones);
  if (r.error && r.error.code === 'ENOENT') return { ok: false, falta: true, salida: '', error: '' };
  if (r.error) fallar(r.error.message);
  const res = { ok: r.status === 0, falta: false, salida: (r.stdout ?? '').trim(), error: (r.stderr ?? '').trim() };
  if (!res.ok && !permitirFallo) fallar(`Falló: ${cmd} ${argv.join(' ')}${res.error ? `\n${res.error}` : ''}`);
  return res;
}

const secreto = () => randomBytes(32).toString('hex');

// ── 1. Node ──────────────────────────────────────────────────────────────────────────────────────────────────────
paso(`Node ${process.versions.node} (${PLATAFORMA})`);
{
  const [may, men] = process.versions.node.split('.').map(Number);
  // SPEC-006 (H-015): una sola línea soportada, Node 22 LTS (≥ 22.12, exigido por Vite 7). CI, laboratorio y .nvmrc usan 22.24.0.
  const compatible = may === 22 && men >= 12;
  if (!compatible)
    fallar(
      `Se necesita Node 22 LTS (22.12 o superior dentro de la línea 22; versión de referencia en .nvmrc). Instalado: ${process.versions.node}.\n` +
        (ES_WINDOWS
          ? '  Windows: descargue el instalador LTS de https://nodejs.org (o: winget install OpenJS.NodeJS.LTS).'
          : '  Linux Mint / Ubuntu: el Node de apt es viejo. Use nvm:\n' +
            '    curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash\n' +
            '    (cierre y abra la terminal)  nvm install 22   — el archivo .nvmrc del proyecto ya indica la versión.'),
    );
}

// ── 2. Docker ────────────────────────────────────────────────────────────────────────────────────────────────────
if (!SIN_DOCKER) {
  paso('Docker');
  const ayudaInstalar = ES_WINDOWS
    ? 'Instale Docker Desktop: https://www.docker.com/products/docker-desktop/ (requiere WSL 2).'
    : 'Linux Mint / Ubuntu:  sudo apt install docker.io docker-compose-v2\n' +
      '    sudo usermod -aG docker $USER   y cierre la sesión (o reinicie) para que tome el grupo.';
  if (correr('docker', ['--version'], { capturar: true, permitirFallo: true }).falta)
    fallar(`Docker no está instalado.\n  ${ayudaInstalar}\n  Para seguir sin base de datos: node scripts/preparar.mjs --sin-docker`);
  if (!correr('docker', ['compose', 'version'], { capturar: true, permitirFallo: true }).ok)
    fallar(
      'Falta "docker compose" (plugin v2).\n' +
        (ES_WINDOWS
          ? '  Actualice Docker Desktop.'
          : '  Linux Mint / Ubuntu: sudo apt install docker-compose-v2   (el viejo "docker-compose" v1 no sirve)'),
    );
  const info = correr('docker', ['info', '--format', '{{.ServerVersion}}'], { capturar: true, permitirFallo: true });
  if (!info.ok) {
    if (/permission denied/i.test(info.error))
      fallar(
        'Su usuario no tiene permiso para usar Docker.\n' +
          '  sudo usermod -aG docker $USER   y cierre la sesión (o reinicie). Mientras tanto: newgrp docker',
      );
    fallar(
      'Docker está instalado pero el servicio no responde.\n' +
        (ES_WINDOWS ? '  Abra Docker Desktop y espere a que diga "Engine running".' : '  sudo systemctl enable --now docker'),
    );
  }
  console.log(`  Docker ${info.salida}`);
}

// ── 3. Archivos .env ─────────────────────────────────────────────────────────────────────────────────────────────
paso('Configuración (.env)');
const envRaiz = join(RAIZ, '.env');
if (!existsSync(envRaiz)) {
  const ejemplo = readFileSync(join(RAIZ, '.env.example'), 'utf8');
  writeFileSync(envRaiz, ejemplo.replace(/^([A-Z_]*PASSWORD)=\s*$/gm, (_, k) => `${k}=${secreto()}`));
  console.log('  Creado .env con contraseñas generadas.');
} else console.log('  .env ya existe: no se modifica.');
const raiz = leerEnv(envRaiz);

const envBackend = join(RAIZ, 'backend', '.env');
if (!existsSync(envBackend)) {
  const url = (usuario, clave) =>
    `postgresql://${encodeURIComponent(usuario)}:${encodeURIComponent(clave)}@localhost:5433/${raiz.POSTGRES_DB}?schema=public`;
  // Cumple la regla de contraseñas del sistema (minúscula, mayúscula, número, 10 o más caracteres).
  const claveDemo = `Demo-${randomBytes(6).toString('hex')}-Ok1`;
  const texto = readFileSync(join(RAIZ, 'backend', '.env.example'), 'utf8')
    .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL="${url(raiz.APP_DB_USER, raiz.APP_DB_PASSWORD)}"`)
    .replace(/^DATABASE_URL_MIGRACIONES=.*$/m, `DATABASE_URL_MIGRACIONES="${url(raiz.MIGRACION_DB_USER, raiz.MIGRACION_DB_PASSWORD)}"`)
    .replace(/^JWT_ACCESS_SECRET=\s*$/m, `JWT_ACCESS_SECRET=${secreto()}`)
    .replace(/^CLAVE_CIFRADO=\s*$/m, `CLAVE_CIFRADO=${secreto()}`)
    .replace(/^# SEED_ADMIN_PASSWORD=\s*$/m, `SEED_ADMIN_PASSWORD=${claveDemo}`);
  writeFileSync(envBackend, texto);
  console.log('  Creado backend/.env (secretos generados; la contraseña de los usuarios de demo está en SEED_ADMIN_PASSWORD).');
} else {
  console.log('  backend/.env ya existe: no se modifica.');
  const b = leerEnv(envBackend);
  if (!b.JWT_ACCESS_SECRET) aviso('backend/.env no tiene JWT_ACCESS_SECRET: el servidor no va a arrancar.');
  if (/CAMBIAR/.test(b.DATABASE_URL ?? '')) aviso('backend/.env: DATABASE_URL todavía dice CAMBIAR.');
}

// ── 4. Dependencias ──────────────────────────────────────────────────────────────────────────────────────────────
for (const dir of ['backend', 'frontend']) {
  const carpeta = join(RAIZ, dir);
  const modulos = join(carpeta, 'node_modules');
  const marca = join(modulos, MARCA_PLATAFORMA);
  paso(`Dependencias de ${dir}`);
  let motivo = null;
  if (REINSTALAR) motivo = 'se pidió --reinstalar';
  else if (!existsSync(modulos)) motivo = 'no están instaladas';
  else if (existsSync(marca)) {
    const previa = readFileSync(marca, 'utf8').trim();
    if (previa !== PLATAFORMA) motivo = `se instalaron en ${previa} y este sistema es ${PLATAFORMA}`;
  } else if (!dependenciasDeEstaPlataforma(carpeta)) motivo = 'faltan los binarios nativos de este sistema (¿instaladas en otro?)';

  if (motivo) {
    console.log(`  Instalo (${motivo})…`);
    correr('npm', ['ci', '--no-audit', '--no-fund'], { cwd: carpeta });
  } else console.log('  Ya instaladas para este sistema.');
  writeFileSync(marca, `${PLATAFORMA}\n`);
}
paso('Cliente de Prisma');
correr('npx', ['prisma', 'generate'], { cwd: join(RAIZ, 'backend') });

// ── 5. Base de datos ─────────────────────────────────────────────────────────────────────────────────────────────
if (!SIN_DOCKER) {
  paso('PostgreSQL y Redis (docker compose)');
  correr('docker', ['compose', 'up', '-d', '--wait', 'postgres', 'redis']);

  const sql = (consulta) =>
    correr('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', raiz.POSTGRES_ADMIN_USER, '-d', raiz.POSTGRES_DB, '-tAc', consulta], {
      capturar: true,
    }).salida;
  const vacia = sql("SELECT to_regclass('public._prisma_migrations') IS NULL AND to_regclass('public.usuarios') IS NULL") === 't';

  paso('Migraciones');
  correr('npx', ['prisma', 'migrate', 'deploy'], { cwd: join(RAIZ, 'backend') });

  const entorno = leerEnv(envBackend).NODE_ENV ?? '';
  if (vacia && ['development', 'test'].includes(entorno)) {
    paso('Datos de demostración (la base estaba vacía)');
    correr('npx', ['prisma', 'db', 'seed'], { cwd: join(RAIZ, 'backend') });
  } else if (!vacia) console.log('\n  La base ya tenía datos: no se cargan los de demostración.');
}

console.log(`
✔ Listo en ${PLATAFORMA}.

Para trabajar (desde la raíz del proyecto):
  npm run dev          API en http://localhost:3000/api y web en http://localhost:5173 (Ctrl+C detiene las dos)
${SIN_DOCKER ? '\n  (Sin Docker: configure DATABASE_URL en backend/.env apuntando a un PostgreSQL propio y corra las migraciones.)\n' : ''}
Usuarios de demostración: admin@demo.edu.ar y los demás del README, con la contraseña SEED_ADMIN_PASSWORD de backend/.env.`);
