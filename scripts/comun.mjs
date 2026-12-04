// Utilidades compartidas por scripts/preparar.mjs y scripts/dev.mjs (sin dependencias: solo Node).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Sistema y arquitectura actuales, p. ej. linux-x64 o win32-x64. */
export const PLATAFORMA = `${process.platform}-${process.arch}`;

/** Archivo dentro de node_modules que indica para qué sistema se instalaron las dependencias. */
export const MARCA_PLATAFORMA = '.plataforma-impulso';

/** Lee un archivo .env (KEY=valor, con o sin comillas; admite finales de línea CRLF). */
export function leerEnv(ruta) {
  const env = {};
  if (!existsSync(ruta)) return env;
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    if (linea.trimStart().startsWith('#')) continue;
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(linea);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

/**
 * ¿Están instalados los binarios nativos de este sistema? (esbuild, rollup, tailwind, prisma… traen uno por sistema).
 * Si node_modules se instaló en otro sistema operativo (carpeta compartida entre Windows y Linux), faltan.
 */
export function dependenciasDeEstaPlataforma(carpeta) {
  const lock = JSON.parse(readFileSync(join(carpeta, 'package-lock.json'), 'utf8'));
  const propios = Object.entries(lock.packages ?? {}).filter(
    ([ruta, p]) =>
      ruta.startsWith('node_modules/') &&
      !ruta.slice('node_modules/'.length).includes('node_modules/') &&
      p.os?.includes(process.platform) &&
      (!p.cpu || p.cpu.includes(process.arch)) &&
      // En Linux se asume glibc (Mint, Ubuntu, Debian); las variantes musl son para Alpine.
      (!p.libc || p.libc.includes('glibc')),
  );
  return propios.every(([ruta]) => existsSync(join(carpeta, ruta)));
}

/** ¿Las dependencias de la carpeta quedaron instaladas para este sistema? (lo que deja preparar.mjs). */
export function instaladoParaEstaPlataforma(carpeta) {
  const marca = join(carpeta, 'node_modules', MARCA_PLATAFORMA);
  if (existsSync(marca)) return readFileSync(marca, 'utf8').trim() === PLATAFORMA;
  return existsSync(join(carpeta, 'node_modules')) && dependenciasDeEstaPlataforma(carpeta);
}
