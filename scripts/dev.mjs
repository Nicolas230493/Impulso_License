#!/usr/bin/env node
// Levanta la API (NestJS, modo watch) y la web (Vite) juntas, igual en Linux y Windows.
//   node scripts/dev.mjs     (o, desde la raíz: npm run dev)
// Ctrl+C detiene las dos. Si una termina con error, se detiene la otra.
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { instaladoParaEstaPlataforma, PLATAFORMA } from './comun.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ES_WINDOWS = process.platform === 'win32';

for (const dir of ['backend', 'frontend'])
  if (!instaladoParaEstaPlataforma(join(RAIZ, dir))) {
    console.error(
      `✘ Las dependencias de ${dir} no están instaladas para este sistema (${PLATAFORMA}).\n` +
        '  Corra primero, desde la raíz:  npm run preparar',
    );
    process.exit(1);
  }

const SERVICIOS = [
  { nombre: 'api', color: 36, dir: 'backend', args: ['run', 'start:dev'] },
  { nombre: 'web', color: 35, dir: 'frontend', args: ['run', 'dev'] },
];

const hijos = [];
let cerrando = false;

function detener(codigo = 0) {
  if (cerrando) return;
  cerrando = true;
  for (const h of hijos) {
    if (h.exitCode !== null || !h.pid) continue;
    // npm lanza otros procesos (nest, node, vite): hay que terminar el árbol completo.
    if (ES_WINDOWS) spawnSync('taskkill', ['/pid', String(h.pid), '/T', '/F'], { stdio: 'ignore' });
    else
      try {
        process.kill(-h.pid, 'SIGTERM');
      } catch {
        /* ya terminó */
      }
  }
  setTimeout(() => process.exit(codigo), 500);
}

for (const s of SERVICIOS) {
  const prefijo = process.stdout.isTTY ? `\x1b[${s.color}m[${s.nombre}]\x1b[0m ` : `[${s.nombre}] `;
  // npm es npm.cmd en Windows: necesita shell (y el comando en una sola línea). En Linux, grupo de procesos propio
  // para poder terminarlo entero.
  const hijo = spawn(ES_WINDOWS ? `npm ${s.args.join(' ')}` : 'npm', ES_WINDOWS ? [] : s.args, {
    cwd: join(RAIZ, s.dir),
    shell: ES_WINDOWS,
    detached: !ES_WINDOWS,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: process.stdout.isTTY ? '1' : '0' },
  });
  for (const flujo of [hijo.stdout, hijo.stderr]) {
    let resto = '';
    flujo.setEncoding('utf8');
    flujo.on('data', (d) => {
      const lineas = (resto + d).split(/\r?\n/);
      resto = lineas.pop();
      for (const l of lineas) process.stdout.write(prefijo + l + '\n');
    });
  }
  hijo.on('exit', (codigo) => {
    if (cerrando) return;
    console.log(`${prefijo}terminó (código ${codigo ?? 'señal'}); detengo el resto.`);
    detener(codigo ?? 1);
  });
  hijos.push(hijo);
}

process.on('SIGINT', () => detener(0));
process.on('SIGTERM', () => detener(0));
