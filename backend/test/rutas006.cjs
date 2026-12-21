// SPEC-006 · SEG-002: matriz de rutas a partir de la metadata real de Nest (controladores compilados en dist).
// No arranca la aplicación ni toca la base. Uso: node test/rutas006.cjs [--md] [--json]
require('reflect-metadata');
const { readdirSync, statSync } = require('node:fs');
const { join, relative } = require('node:path');
const { PATH_METADATA, METHOD_METADATA } = require('@nestjs/common/constants');
const { RequestMethod } = require('@nestjs/common');
const { ES_PUBLICO, PERMISOS_REQUERIDOS, PERMITE_CAMBIO_PENDIENTE } = require('../dist/common/decoradores');

const dist = join(__dirname, '..', 'dist');
const archivos = [];
(function recorrer(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) recorrer(p); else if (f.endsWith('.controller.js')) archivos.push(p); } })(dist);

const unir = (...partes) => '/' + partes.flatMap((x) => (Array.isArray(x) ? x[0] : x) ?? '').join('/').split('/').filter(Boolean).join('/');
const rutas = [];
for (const archivo of archivos.sort()) {
  for (const Clase of Object.values(require(archivo))) {
    if (typeof Clase !== 'function' || Reflect.getMetadata(PATH_METADATA, Clase) === undefined) continue;
    const base = Reflect.getMetadata(PATH_METADATA, Clase);
    const deClase = (k) => Reflect.getMetadata(k, Clase);
    for (const nombre of Object.getOwnPropertyNames(Clase.prototype)) {
      const fn = Clase.prototype[nombre];
      if (nombre === 'constructor' || typeof fn !== 'function' || Reflect.getMetadata(PATH_METADATA, fn) === undefined) continue;
      const de = (k) => Reflect.getMetadata(k, fn) ?? deClase(k);
      rutas.push({
        metodo: RequestMethod[Reflect.getMetadata(METHOD_METADATA, fn)],
        ruta: '/api' + unir(base, Reflect.getMetadata(PATH_METADATA, fn)),
        controlador: `${Clase.name}.${nombre}`, archivo: relative(dist, archivo).replace(/\.js$/, '.ts'),
        publico: !!de(ES_PUBLICO), permisos: de(PERMISOS_REQUERIDOS) ?? [], cambioPendiente: !!de(PERMITE_CAMBIO_PENDIENTE),
      });
    }
  }
}
rutas.sort((a, b) => a.ruta.localeCompare(b.ruta) || a.metodo.localeCompare(b.metodo));
module.exports = rutas;
if (require.main === module) {
  if (process.argv.includes('--json')) console.log(JSON.stringify(rutas, null, 1));
  else if (process.argv.includes('--md')) {
    console.log('| Método | Ruta | Acceso | Handler |\n|---|---|---|---|');
    for (const r of rutas) console.log(`| ${r.metodo} | \`${r.ruta}\` | ${r.publico ? '**PÚBLICA**' : r.permisos.length ? r.permisos.join(' ∨ ') : 'autenticado (control en el servicio)'} | ${r.controlador} |`);
  } else {
    console.log(`rutas=${rutas.length} publicas=${rutas.filter((r) => r.publico).length} conPermiso=${rutas.filter((r) => r.permisos.length).length} soloAutenticado=${rutas.filter((r) => !r.publico && !r.permisos.length).length}`);
  }
}
