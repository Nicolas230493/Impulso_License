// SPEC-006 · H-016: espera la readiness real de la API con tiempo límite. Sale con 1 si no queda lista (CI debe fallar).
// Uso: node test/esperar-listo.mjs http://127.0.0.1:3000/api/salud/listo [segundos=60]
import { setTimeout as esperar } from 'node:timers/promises';

const url = process.argv[2];
const limite = Date.now() + Number(process.argv[3] ?? 60) * 1000;
if (!url) { console.error('Indique la URL de readiness'); process.exit(2); }
let ultimo = 'sin respuesta';
while (Date.now() < limite) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (r.status === 200) {
      const { estado } = await r.json();
      console.log(`API lista (${estado})`);
      process.exit(0);
    }
    ultimo = `HTTP ${r.status}`;
  } catch {
    ultimo = 'sin respuesta';
  }
  await esperar(1000);
}
console.error(`La API no quedó lista a tiempo (${ultimo})`);
process.exit(1);
