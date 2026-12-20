// SPEC-005B · Contrato HTTP de importación (Nest real + Prisma + PostgreSQL efímero, rate limiter real).
// Ejecutar con ejecutar-e2e.mjs sobre una base recién sembrada. Datos sintéticos (fixtures005b.mjs).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { loginCompleto } from './primer-ingreso.mjs';
import { fila, planilla, dniNuevo } from './fixtures005b.mjs';

const db = new PrismaClient();
await verificar(db);
const api = process.env.API_URL;
assert.equal(api, 'http://127.0.0.1:' + process.env.PORT + '/api');
let ok = 0;
const bien = (m) => { ok++; console.log('✔ ' + m); };

async function req(token, method, path, body) {
  const r = await fetch(api + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EduLicencias', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, data };
}
async function subir(token, buffer, nombre = 'planilla-005b.xlsx', tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const fd = new FormData();
  fd.append('archivo', new Blob([buffer], { type: tipo }), nombre);
  const r = await fetch(api + '/secretaria/importaciones/planilla-mensual', { method: 'POST', headers: { 'X-Requested-With': 'EduLicencias', Authorization: 'Bearer ' + token }, body: fd });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const pw = process.env.SEED_ADMIN_PASSWORD;
const S = (await loginCompleto(req, 'secretaria@demo.edu.ar', pw)).data.accessToken;
const R = (await loginCompleto(req, 'rrhh@demo.edu.ar', pw)).data.accessToken;
const D = (await loginCompleto(req, 'direccion@demo.edu.ar', pw)).data.accessToken;

const docentes = (dnis) => db.docente.count({ where: { dni: { in: dnis } } });
const aplicacionesDe = (loteId, extra = {}) => db.importacionAplicacion.count({ where: { loteId, ...extra } });
const clave = () => randomUUID();
async function loteCon(filas) {
  const r = await subir(S, await planilla(filas));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const plan = async (id, tk = S) => req(tk, 'GET', `/secretaria/importaciones/${id}/plan`);
const aplicar = (id, body, tk = S) => req(tk, 'POST', `/secretaria/importaciones/${id}/aplicar`, body);

try {
  // ── I5B-03: faltan clave o huella → 400 de DTO, sin efectos ──
  const dA = [dniNuevo(), dniNuevo()];
  const A = await loteCon(dA.map((dni) => fila({ dni })));
  assert.ok(A.items.every((i) => i.estado === 'NUEVO'), JSON.stringify(A.items.map((i) => i.problemas)));
  const pA = await plan(A.id);
  assert.equal(pA.status, 200); assert.match(pA.data.huella, /^[a-f0-9]{64}$/);
  for (const [nombre, body] of [['sin cuerpo', undefined], ['vacío', {}], ['solo clave', { clave: clave() }], ['solo huella', { planHuella: pA.data.huella }],
    ['clave corta', { clave: 'abc', planHuella: pA.data.huella }], ['huella no hex', { clave: clave(), planHuella: 'Z'.repeat(64) }],
    ['campo extra', { clave: clave(), planHuella: pA.data.huella, loteId: A.id }]]) {
    const r = await aplicar(A.id, body);
    assert.equal(r.status, 400, nombre + ' ' + JSON.stringify(r.data));
  }
  assert.equal(await aplicacionesDe(A.id), 0); assert.equal(await docentes(dA), 0);
  bien('I5B-03 sin clave/huella o con formato inválido: 400 y cero efectos (7 variantes)');

  // ── I5B-13: huella manipulada (formato válido) → 409, sin aplicación registrada ──
  const falsa = pA.data.huella.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
  const rFalsa = await aplicar(A.id, { clave: clave(), planHuella: falsa });
  assert.equal(rFalsa.status, 409); assert.match(JSON.stringify(rFalsa.data), /plan cambió/);
  assert.equal(await aplicacionesDe(A.id), 0); assert.equal(await docentes(dA), 0);
  bien('I5B-13 huella manipulada: 409 y cero efectos');

  // ── I5B-21/22: sin sesión 401; sin permiso 403 (plan, aplicar, compensar) ──
  assert.equal((await aplicar(A.id, { clave: clave(), planHuella: pA.data.huella }, null)).status, 401);
  assert.equal((await plan(A.id, D)).status, 403);
  assert.equal((await aplicar(A.id, { clave: clave(), planHuella: pA.data.huella }, D)).status, 403);
  assert.equal((await req(S, 'GET', `/secretaria/importaciones/${randomUUID()}/plan`)).status, 404);
  assert.equal(await aplicacionesDe(A.id), 0); assert.equal(await docentes(dA), 0);
  bien('I5B-21/22 401 sin sesión, 403 sin permiso, 404 lote inexistente; cero efectos');

  // ── I5B-02 (control API) + I5B-06/07/08 ──
  const kA = clave();
  const rA = await aplicar(A.id, { clave: kA, planHuella: pA.data.huella });
  assert.equal(rA.status, 200, JSON.stringify(rA.data));
  assert.equal(rA.data.aplicacion.estado, 'APLICADO'); assert.equal(rA.data.aplicados, 2);
  assert.equal(rA.data.aplicacion.clave, undefined, 'la clave no se expone');
  assert.equal(rA.data.aplicacion.planHuella, pA.data.huella);
  assert.equal(await docentes(dA), 2);
  const designacionesA = await db.designacion.count({ where: { docente: { dni: { in: dA } } } });
  const cambiosA = await db.importacionCambio.count({ where: { aplicacionId: rA.data.aplicacion.id } });
  bien('I5B-02 control API: clave + planHuella del servidor → 200, recibo APLICADO, 2 agentes');
  const rep = await aplicar(A.id, { clave: kA, planHuella: pA.data.huella });
  assert.equal(rep.status, 200); assert.equal(rep.data.aplicacion.id, rA.data.aplicacion.id);
  assert.equal(await docentes(dA), 2); assert.equal(await aplicacionesDe(A.id), 1);
  assert.equal(await db.designacion.count({ where: { docente: { dni: { in: dA } } } }), designacionesA);
  assert.equal(await db.importacionCambio.count({ where: { aplicacionId: rA.data.aplicacion.id } }), cambiosA);
  bien('I5B-06 repetición exacta: mismo recibo, sin filas nuevas');
  const otraHuella = await aplicar(A.id, { clave: kA, planHuella: 'f'.repeat(64) });
  assert.equal(otraHuella.status, 409); assert.match(JSON.stringify(otraHuella.data), /clave ya se usó/);
  bien('I5B-07 misma clave con otra huella: 409 sin efectos');
  const otraClave = await aplicar(A.id, { clave: clave(), planHuella: pA.data.huella });
  assert.equal(otraClave.status, 409);
  assert.equal(await aplicacionesDe(A.id), 1); assert.equal(await docentes(dA), 2);
  bien('I5B-08 otra clave para el mismo plan ya aplicado: 409, deduplicación de negocio');
  const historial = await req(S, 'GET', `/secretaria/importaciones/${A.id}/aplicaciones`);
  assert.equal(historial.data.length, 1); assert.equal(historial.data[0]._count.cambios, cambiosA);
  assert.ok(historial.data.every((x) => x.clave === undefined));
  bien('I5B-26 historial: contadores = recibo = filas en BD; sin clave expuesta');

  // ── Reintento concurrente con la MISMA clave (doble envío / reintento tras corte): mismo recibo ──
  const dB = [dniNuevo()];
  const B = await loteCon(dB.map((dni) => fila({ dni })));
  const pB = (await plan(B.id)).data;
  const kB = clave();
  const tres = await Promise.all([0, 1, 2].map(() => aplicar(B.id, { clave: kB, planHuella: pB.huella })));
  assert.deepEqual(tres.map((r) => r.status), [200, 200, 200], JSON.stringify(tres.map((r) => r.data?.message)));
  assert.equal(new Set(tres.map((r) => r.data.aplicacion.id)).size, 1);
  assert.equal(await aplicacionesDe(B.id), 1); assert.equal(await docentes(dB), 1);
  bien('I5B-05/09 tres envíos simultáneos con la misma clave: un solo efecto y el mismo recibo');

  // ── I5B-16: dos operadores aplican el mismo plan a la vez ──
  const dC = [dniNuevo(), dniNuevo()];
  const C = await loteCon(dC.map((dni) => fila({ dni })));
  const pC = (await plan(C.id)).data;
  const dos = await Promise.all([aplicar(C.id, { clave: clave(), planHuella: pC.huella }, S), aplicar(C.id, { clave: clave(), planHuella: pC.huella }, R)]);
  assert.deepEqual(dos.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await aplicacionesDe(C.id, { estado: 'APLICADO' }), 1); assert.equal(await aplicacionesDe(C.id), 1);
  assert.equal(await docentes(dC), 2);
  bien('I5B-16 dos operadores simultáneos: una aplicación efectiva, el otro 409');

  // ── I5B-19: fallo intermedio en modo atómico → rollback total ──
  const dE = dniNuevo(), dup = dC[0];
  const prev = await db.designacion.findFirstOrThrow({ where: { docente: { dni: dup } } });
  const ucPrev = (await db.espacioCurricular.findUniqueOrThrow({ where: { id: prev.espacioCurricularId } })).nombre;
  const E = await loteCon([fila({ dni: dE }), fila({ dni: dup, apellido: (await db.docente.findFirstOrThrow({ where: { dni: dup } })).apellido, revista: 'S', uc: ucPrev })]);
  const pE = (await plan(E.id)).data;
  if (pE.totales.errores > 0) {
    const rE = await aplicar(E.id, { clave: clave(), planHuella: pE.huella });
    assert.equal(rE.status, 409); assert.match(JSON.stringify(rE.data), /No se aplicó ningún cambio/);
    assert.ok(Array.isArray(rE.data.errores) && rE.data.errores.length >= 1);
    assert.equal(await docentes([dE]), 0, 'la fila válida tampoco se aplicó');
    const fallida = await db.importacionAplicacion.findFirstOrThrow({ where: { loteId: E.id } });
    assert.equal(fallida.estado, 'ERROR'); assert.equal(await db.importacionCambio.count({ where: { aplicacionId: fallida.id } }), 0);
    bien('I5B-19 fila con error en modo atómico: 409 con filas, rollback total, intento ERROR sin recibos');
  } else {
    // La fila duplicada quedó como conflicto en el análisis: igualmente nada se aplica sin plan válido.
    assert.ok(E.items.some((i) => i.estado === 'CONFLICTO'));
    bien('I5B-19 (variante) la fila duplicada quedó en conciliación antes del plan');
  }

  // ── Modo parcial exige motivo ──
  const dF = [dniNuevo()];
  const F = await loteCon(dF.map((dni) => fila({ dni })));
  const pF = (await plan(F.id)).data;
  const sinMotivo = await aplicar(F.id, { clave: clave(), planHuella: pF.huella, modo: 'PARCIAL' });
  assert.equal(sinMotivo.status, 400); assert.equal(await aplicacionesDe(F.id), 0);
  const modoRaro = await aplicar(F.id, { clave: clave(), planHuella: pF.huella, modo: 'TOTAL' });
  assert.equal(modoRaro.status, 400);
  bien('I5B-20 modo parcial sin motivo o modo desconocido: 400 sin efectos');

  // ── I5B-15: cierre concurrente con la aplicación (mes sin actividad: 2011-08, fuente de año anterior con autorización) ──
  const dG = [dniNuevo(), dniNuevo()];
  const rG = await subir(S, await planilla(dG.map((dni) => fila({ dni, alta: '01/08/11' })), { mes: 'agosto 2011', hoja: 'AGOSTO 2011' }), 'i5b15.xlsx');
  assert.equal(rG.status, 200, JSON.stringify(rG.data));
  const G = rG.data;
  const pG = (await plan(G.id)).data;
  assert.equal(pG.requiereAutorizacion, true); assert.equal(pG.totales.errores, 0);
  assert.equal((await aplicar(G.id, { clave: clave(), planHuella: pG.huella })).status, 409, 'fuente anterior sin autorización');
  const ago = (await req(S, 'GET', '/cierres?anio=2011')).data.find((c) => c.mes === 8);
  assert.equal(ago.estado, 'ABIERTO');
  const [rap, rci] = await Promise.all([
    aplicar(G.id, { clave: clave(), planHuella: pG.huella, autorizacion: 'Acta sintética de autorización 005B' }),
    req(S, 'POST', '/cierres/cerrar', { anio: 2011, mes: 8, version: ago.version ?? 0, motivo: 'Cierre sintético concurrente SPEC-005B', confirmarAdvertencias: true }),
  ]);
  console.log(`  cierre concurrente: aplicar ${rap.status}, cerrar ${rci.status}${rci.status >= 400 ? ' ' + JSON.stringify(rci.data?.message).slice(0, 120) : ''}`);
  assert.equal(rci.status, 201, 'el mes sin actividad se puede cerrar');
  const nG = await docentes(dG);
  if (rap.status === 200) {
    // La aplicación ganó el lock: todo aplicado antes del cierre; el cierre posterior ya incluye los períodos.
    assert.equal(nG, 2); assert.equal(rap.data.aplicacion.estado, 'APLICADO');
  } else {
    // El cierre ganó: la aplicación ve otro estado de cierres (plan obsoleto) y no deja nada.
    assert.equal(rap.status, 409); assert.equal(nG, 0); assert.equal(await aplicacionesDe(G.id, { estado: 'APLICADO' }), 0);
    const pG2 = (await plan(G.id)).data;
    assert.ok(pG2.totales.errores >= 1 && pG2.filas.every((f) => /cerrado/.test(f.error ?? '')), 'el guard de cierre bloquea las filas');
    assert.equal((await aplicar(G.id, { clave: clave(), planHuella: pG2.huella, autorizacion: 'Acta sintética de autorización 005B' })).status, 409);
    assert.equal(await docentes(dG), 0, 'sin bypass del cierre');
  }
  const pp = await db.periodoDesignacion.findMany({ where: { designacion: { docente: { dni: { in: dG } } } } });
  assert.equal(pp.length, nG, 'todo o nada');
  bien('I5B-15 cierre concurrente (2011-08): ' + (rap.status === 200 ? 'aplicación primero, cierre después' : 'cierre primero, aplicación rechazada') + '; sin parcial ni bypass');

  // ── I5B-24/25: compensación ──
  const apB = tres[0].data.aplicacion.id;
  const sinPermiso = await req(S, 'GET', `/secretaria/importaciones/aplicaciones/${apB}/compensacion`);
  assert.equal(sinPermiso.status, 403, 'Secretaría no compensa');
  const vB = await req(R, 'GET', `/secretaria/importaciones/aplicaciones/${apB}/compensacion`);
  assert.equal(vB.status, 200); assert.equal(vB.data.conflictos, 0); assert.match(vB.data.huella, /^[a-f0-9]{64}$/);
  for (const body of [{}, { clave: clave(), motivo: 'Sin huella' }, { huella: vB.data.huella, motivo: 'Sin clave' }, { clave: clave(), huella: vB.data.huella }]) {
    assert.equal((await req(R, 'POST', `/secretaria/importaciones/aplicaciones/${apB}/compensar`, body)).status, 400);
  }
  assert.equal(await db.importacionAplicacion.count({ where: { compensaId: apB } }), 0);
  const kc = clave();
  const comp2 = await Promise.all([0, 1].map(() => req(R, 'POST', `/secretaria/importaciones/aplicaciones/${apB}/compensar`, { clave: kc, huella: vB.data.huella, motivo: 'Carga sintética errónea' })));
  assert.deepEqual(comp2.map((r) => r.status), [200, 200], JSON.stringify(comp2.map((r) => r.data?.message)));
  assert.equal(comp2[0].data.compensacion.id, comp2[1].data.compensacion.id);
  assert.equal(await db.importacionAplicacion.count({ where: { compensaId: apB } }), 1); assert.equal(await docentes(dB), 0);
  const otraComp = await req(R, 'POST', `/secretaria/importaciones/aplicaciones/${apB}/compensar`, { clave: clave(), huella: vB.data.huella, motivo: 'Otra vez' });
  assert.equal(otraComp.status, 409);
  assert.equal((await req(R, 'POST', `/secretaria/importaciones/aplicaciones/${apB}/compensar`, { clave: kc, huella: vB.data.huella, motivo: 'Carga sintética errónea' })).data.compensacion.id, comp2[0].data.compensacion.id);
  bien('I5B-24 compensación: 400 sin campos, 403 sin permiso, doble envío = una compensación, repetición = mismo recibo');
  const apA = rA.data.aplicacion.id;
  const alfa = await db.docente.findFirstOrThrow({ where: { dni: dA[0] } });
  await db.docente.update({ where: { id: alfa.id }, data: { cuil: `20-${dA[0]}-3` } });
  const vA = await req(R, 'GET', `/secretaria/importaciones/aplicaciones/${apA}/compensacion`);
  assert.ok(vA.data.conflictos >= 1 && vA.data.entidades.some((e) => e.entidadId === alfa.id && /Modificado/.test(e.conflicto)));
  const cA = await req(R, 'POST', `/secretaria/importaciones/aplicaciones/${apA}/compensar`, { clave: clave(), huella: vA.data.huella, motivo: 'Intento con cambios posteriores' });
  assert.equal(cA.status, 409); assert.match(JSON.stringify(cA.data), /no se sobrescribe/);
  assert.equal(await docentes(dA), 2); assert.equal(await db.importacionAplicacion.count({ where: { compensaId: apA } }), 0);
  bien('I5B-25 compensación con modificación posterior: 409 documentado, originales intactos');

  // ── I5B-27: formato no soportado o tamaño excedido ──
  const csv = await subir(S, Buffer.from('a;b\n1;2\n'), 'planilla.csv', 'text/csv');
  assert.equal(csv.status, 400); assert.match(JSON.stringify(csv.data), /CSV no soportado/);
  const pdf = await subir(S, Buffer.from('%PDF-1.7\n'), 'planilla.pdf', 'application/pdf');
  assert.equal(pdf.status, 400); assert.match(JSON.stringify(pdf.data), /PDF no soportado/);
  const grande = await subir(S, Buffer.alloc(11 * 1024 * 1024, 1), 'grande.xlsx');
  assert.equal(grande.status, 413);
  bien('I5B-27 CSV/PDF 400 con mensaje claro; archivo de 11 MB 413');
  console.log(`importacion005b: ${ok} verificaciones`);
} finally {
  await db.$disconnect();
}
