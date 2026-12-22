// SPEC-006 · H-013: desglose del costo de la grilla diaria por obligación. Solo laboratorio efímero (DB-008).
// Uso, sobre una base preparada con perfil006.mjs:  lab backend N node --cpu-prof test/perfil-grilla.mjs [repeticiones=30]
// Mide en un solo hilo, sin HTTP. Con la agenda ya en memoria, separa consultas, proyección, resumen y serialización.
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';

const db = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
// Tiempo de cada consulta SQL según Prisma, agrupado por texto. Se imprime al final.
const consultas = new Map();
db.$on('query', e => {
  const k = e.query.replace(/\$\d+/g, '?').replace(/\s+/g, ' ').slice(0, 230);
  const c = consultas.get(k) ?? { n: 0, ms: 0 };
  c.n++; c.ms += e.duration; consultas.set(k, c);
});
await verificar(db);
const { proyectarObligaciones, totales } = await import('../dist/modules/asistencias/obligaciones.js');
const { eventos } = await import('../dist/modules/asistencias/calendario.js');
const { AgendaDiaria } = await import('../dist/modules/asistencias/agenda-diaria.js');
const N = Number(process.argv[2] ?? 30);
const [{ institucion_id: inst }] = await db.$queryRaw`SELECT institucion_id FROM usuarios WHERE email = 'admin@demo.edu.ar'`;
const agenda = new AgendaDiaria();
const medir = {};
const anotar = (k, t) => (medir[k] ??= []).push(performance.now() - t);
const fechas = Array.from({ length: N }, (_, i) => new Date(`2026-0${3 + (i % 6)}-1${i % 10}`));

try {
  for (const [i, dia] of fechas.entries()) {
    await db.$transaction(async tx => {
      let t = performance.now();
      await agenda.leer(tx, inst, dia);
      anotar(i ? 'agenda (memoria)' : 'agenda (primera)', t);
      t = performance.now();
      await eventos(tx, inst, dia, dia);
      anotar('calendario', t);
      t = performance.now();
      const filas = await proyectarObligaciones(tx, inst, dia, dia, {}, agenda);
      anotar('proyección completa', t);
      t = performance.now();
      const visibles = filas.filter(x => x.horario || x.registro);
      const r = totales(filas);
      anotar('filtro y resumen', t);
      t = performance.now();
      const cuerpo = JSON.stringify({ pagina: 1, total: visibles.length, resumen: r, filas: visibles.slice(0, 100) });
      anotar('serialización', t);
      (medir.filas ??= []).push(filas.length);
      (medir.bytes ??= []).push(cuerpo.length);
    }, { isolationLevel: 'RepeatableRead', timeout: 60000 });
  }
  const p = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; };
  for (const [k, xs] of Object.entries(medir)) {
    console.log(k.padEnd(22), 'n', String(xs.length).padStart(3), 'p50', p(xs, 0.5).toFixed(1).padStart(8), 'p95', p(xs, 0.95).toFixed(1).padStart(8));
  }
  for (const [k, c] of [...consultas].sort((a, b) => b[1].ms - a[1].ms).slice(0, 15)) {
    console.log(String(c.ms).padStart(7), 'ms', String(c.n).padStart(4), 'x', k);
  }
} finally {
  await db.$disconnect();
}
