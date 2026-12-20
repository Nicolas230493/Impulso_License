// SPEC-005B · Flujo real navegador → Nest → Prisma → PostgreSQL de la importación (Chrome headless, build de producción).
// Ejecutar con ejecutar-e2e.mjs sobre una base recién sembrada y el frontend compilado. Datos sintéticos.
import assert from 'node:assert/strict';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { loginCompleto } from './primer-ingreso.mjs';
import { iniciarNavegador, redactar } from './cdp005b.mjs';
import { fila, planilla, dniNuevo, apellidoNuevo } from './fixtures005b.mjs';

const db = new PrismaClient();
await verificar(db);
const api = process.env.API_URL, pw = process.env.SEED_ADMIN_PASSWORD;
assert.equal(api, 'http://127.0.0.1:' + process.env.PORT + '/api');
const req = async (token, method, path, body) => {
  const r = await fetch(api + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EduLicencias', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: r.status === 204 ? null : await r.json() };
};
const S = (await loginCompleto(req, 'secretaria@demo.edu.ar', pw)).data.accessToken;
const R = (await loginCompleto(req, 'rrhh@demo.edu.ar', pw)).data.accessToken;
const bien = (m) => console.log('✔ ' + m);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const nav = await iniciarNavegador();
const { boton, texto, clic, esperarVista, evaluar, red, interceptar, cambiar } = nav;
const aplicarPost = () => red.filter((x) => x.metodo === 'POST' && /\/aplicar$/.test(x.ruta));
const loteDe = (nombre) => db.importacionLote.findFirstOrThrow({ where: { archivoNombre: nombre }, orderBy: { createdAt: 'desc' } });
const aplicacionesDe = (loteId) => db.importacionAplicacion.findMany({ where: { loteId, tipo: 'APLICACION' } });
const docentes = (dnis) => db.docente.count({ where: { dni: { in: dnis } } });
const planVigente = '!!document.querySelector("[data-plan-huella]")';
const huellaDom = () => evaluar('document.querySelector("[data-plan-huella]")?.dataset.planHuella');

async function subir(nombre, filas) {
  await esperarVista(boton('Planilla mensual'), 'listado de importación');
  await nav.subirArchivo('input[accept=".xlsx"]', nombre, await planilla(filas));
  await esperarVista(texto(nombre) + ' && !!' + boton('Validar plan'), 'lote ' + nombre);
  return loteDe(nombre);
}
async function volver() { await clic('Volver'); await esperarVista(texto('Importaciones') + ' && !' + boton('Validar plan'), 'listado'); }
async function abrirLote(nombre) {
  await esperarVista(`Array.from(document.querySelectorAll("button")).some(b=>b.innerText.trim()===${JSON.stringify(nombre)})`, 'fila ' + nombre);
  await evaluar(`Array.from(document.querySelectorAll("button")).find(b=>b.innerText.trim()===${JSON.stringify(nombre)}).click()`);
  await esperarVista(texto(nombre + ' ·'), 'detalle ' + nombre);
}
async function validar() {
  await clic('alidar plan');
  await esperarVista(planVigente + ` && !${boton('Aplicar importación')}.disabled`, 'plan vigente');
}
async function confirmar({ dobleClic = false } = {}) {
  await clic('Aplicar importación');
  await esperarVista('!!document.querySelector("dialog[open]") && !!' + boton('Confirmar aplicación'), 'confirmación');
  await evaluar(`(()=>{const b=${boton('Confirmar aplicación')};b.click();${dobleClic ? 'b.click();' : ''}})()`);
}
const estado = (e) => `!!document.querySelector('[data-estado="${e}"]')`;

try {
  await nav.ingresar('secretaria@demo.edu.ar', pw);

  // ── I5B-04: la vista previa sin huella deja el botón deshabilitado y muestra el error ──
  const d1 = [dniNuevo(), dniNuevo()];
  const L1 = await subir('n005b-l1.xlsx', d1.map((dni) => fila({ dni })));
  await interceptar([{ patron: '*/plan', accion: async (p) => { const c = await nav.cuerpoRespuesta(p.requestId); delete c.huella; return { tipo: 'responder', status: 200, cuerpo: c }; } }]);
  await clic('Validar plan');
  await esperarVista(texto('no devolvió la huella del plan'), 'error de huella');
  assert.equal(await evaluar(`${boton('Aplicar importación')}.disabled`), true);
  assert.equal(await evaluar(planVigente), false);
  await interceptar([]);
  bien('I5B-04 vista previa sin huella: error visible y «Aplicar importación» deshabilitado');

  // ── I5B-02 + I5B-05: validar, confirmar con doble clic, recibo y BD ──
  await validar();
  const h1 = await huellaDom();
  assert.equal(h1, (await req(S, 'GET', `/secretaria/importaciones/${L1.id}/plan`)).data.huella, 'la huella mostrada es la del servidor');
  await confirmar({ dobleClic: true });
  await esperarVista(estado('aplicado'), 'recibo');
  await esperar(500);
  const p1 = aplicarPost();
  assert.equal(p1.length, 1, 'doble clic: una sola petición');
  assert.deepEqual(p1[0].campos, ['clave', 'modo', 'planHuella']);
  assert.match(p1[0].cuerpo.clave, UUID); assert.equal(p1[0].cuerpo.planHuella, h1); assert.equal(p1[0].cuerpo.modo, 'ATOMICO');
  assert.equal(p1[0].status, 200);
  console.log('  petición: ' + redactar(p1[0]));
  const a1 = await aplicacionesDe(L1.id);
  assert.equal(a1.length, 1); assert.equal(a1[0].estado, 'APLICADO'); assert.equal(a1[0].clave, p1[0].cuerpo.clave); assert.equal(a1[0].planHuella, h1);
  assert.equal(await evaluar('document.querySelector("[data-estado=aplicado]").dataset.aplicacion'), a1[0].id);
  assert.equal(await docentes(d1), 2);
  bien('I5B-02 navegador: payload {clave, modo, planHuella} con huella del servidor, 200, recibo = BD, 2 agentes');
  bien('I5B-05 doble clic en confirmar: una intención, una petición, una aplicación');
  // I5B-26: historial y contadores
  await esperarVista(`!!document.querySelector('[data-historial="${a1[0].id}"]') && ${texto('2 aplicadas')}`, 'historial');
  const cambios1 = await db.importacionCambio.count({ where: { aplicacionId: a1[0].id } });
  assert.equal(await evaluar(`document.querySelector('[data-historial="${a1[0].id}"]').closest('tr').children[4].innerText.trim()`), String(cambios1));
  assert.equal((await db.importacionLote.findUniqueOrThrow({ where: { id: L1.id } })).estado, 'APLICADO');
  assert.equal(await evaluar(`!!${boton('Aplicar importación')}`), false, 'lote aplicado: sin botón de aplicar');
  bien('I5B-26 historial: contadores de pantalla = recibo = BD; el lote aplicado ya no ofrece aplicar');

  // ── I5B-09: corte tras el commit → resultado incierto → reintento con la MISMA clave ──
  await volver();
  const d2 = [dniNuevo()];
  const L2 = await subir('n005b-l2.xlsx', d2.map((dni) => fila({ dni })));
  await validar();
  let cortes = 0;
  await interceptar([{ patron: '*/aplicar', accion: async () => (cortes++ === 0 ? { tipo: 'fallar', razon: 'ConnectionReset' } : { tipo: 'seguir' }) }]);
  const antes2 = aplicarPost().length;
  await confirmar();
  await esperarVista(estado('incierto'), 'resultado incierto');
  assert.equal((await aplicacionesDe(L2.id)).length, 1, 'el servidor sí confirmó antes del corte');
  assert.equal(await evaluar(texto('Aplicación confirmada')), false, 'no se muestra «Aplicado» sin recibo');
  await clic('Reintentar la misma operación');
  await esperarVista(estado('aplicado'), 'recibo tras reintento');
  await interceptar([]);
  const p2 = aplicarPost().slice(antes2);
  assert.equal(p2.length, 2); assert.equal(p2[0].fallo !== null, true); assert.equal(p2[1].status, 200);
  assert.equal(p2[0].cuerpo.clave, p2[1].cuerpo.clave, 'misma clave'); assert.equal(p2[0].cuerpo.planHuella, p2[1].cuerpo.planHuella);
  const a2 = await aplicacionesDe(L2.id);
  assert.equal(a2.length, 1); assert.equal(await docentes(d2), 1);
  assert.equal(await evaluar('document.querySelector("[data-estado=aplicado]").dataset.aplicacion'), a2[0].id);
  bien('I5B-09 corte después del commit: «Resultado incierto», reintento con la misma clave → recibo original, sin duplicar');

  // ── I5B-10: corte + recarga → recuperación consultando al servidor, sin aplicación nueva ──
  await volver();
  const d3 = [dniNuevo()];
  const L3 = await subir('n005b-l3.xlsx', d3.map((dni) => fila({ dni })));
  await validar();
  await interceptar([{ patron: '*/aplicar', accion: async () => ({ tipo: 'fallar', razon: 'TimedOut' }) }]);
  await confirmar();
  await esperarVista(estado('incierto'), 'incierto L3');
  await interceptar([]);
  const antes3 = aplicarPost().length;
  await nav.s('Page.reload', {});
  await esperarVista(boton('Importación'), 'recarga');
  await clic('Importación');
  await abrirLote('n005b-l3.xlsx');
  await esperarVista(texto('cuyo resultado no se confirmó'), 'aviso de recuperación');
  await clic('Consultar resultado');
  await esperarVista(estado('aplicado'), 'recibo recuperado');
  assert.equal(aplicarPost().length, antes3, 'la recuperación no envía otra aplicación');
  const a3 = await aplicacionesDe(L3.id);
  assert.equal(a3.length, 1); assert.equal(await docentes(d3), 1);
  assert.equal(await evaluar('document.querySelector("[data-estado=aplicado]").dataset.aplicacion'), a3[0].id);
  const guardado = await evaluar('JSON.stringify(Object.keys(sessionStorage).filter(k=>k.startsWith("impulso.importacion")).map(k=>sessionStorage.getItem(k)))');
  assert.equal(guardado, '[]', 'la metadata de recuperación se borra al confirmar');
  bien('I5B-10 recarga tras timeout: estado recuperado del servidor, ninguna petición de aplicar nueva');

  // ── I5B-11/17/18: incidencia de alta sin resolver → se concilia, el plan se invalida, nueva validación ──
  await volver();
  const d4 = [dniNuevo(), dniNuevo(), dniNuevo()];
  const sinAlta = apellidoNuevo();
  const L4 = await subir('n005b-l4.xlsx', [fila({ dni: d4[0] }), fila({ dni: d4[1], apellido: sinAlta, disp: '' }), fila({ dni: d4[2] })]);
  const conflicto = L4.id && (await db.importacionItem.findFirstOrThrow({ where: { loteId: L4.id, dni: d4[1] } }));
  assert.equal(conflicto.estado, 'CONFLICTO'); assert.ok(conflicto.problemas.some((p) => /confirme el alta/.test(p)), 'no se inventa la fecha de alta');
  await validar();
  assert.equal(await evaluar(texto('Filas: 2')), true);
  // Resolver la incidencia en la UI (evidencia + alta acreditada).
  await evaluar(`Array.from(document.querySelectorAll("tr")).find(t=>t.innerText.includes(${JSON.stringify(d4[1])})).querySelector("button").click()`);
  await esperarVista('!!document.querySelector("dialog[open] input[type=date]")', 'modal de revisión');
  await cambiar('dialog[open] input[required]', 'Acta sintética 005B');
  await cambiar('dialog[open] input[type=date]', '2026-11-02');
  await clic('Guardar corrección');
  await esperarVista('!document.querySelector("dialog[open]")', 'corrección guardada');
  await esperarVista(`!${planVigente} && ${boton('Aplicar importación')}.disabled`, 'plan invalidado por la corrección');
  bien('I5B-11/17 incidencia de alta conciliada en la UI; el plan y la confirmación anteriores quedan invalidados');
  await validar();
  assert.equal(await evaluar(texto('Filas: 3')), true);
  // I5B-14: otro operador cambia la selección entre la vista previa y la aplicación.
  const it0 = await db.importacionItem.findFirstOrThrow({ where: { loteId: L4.id, dni: d4[2] } });
  const rDesc = await req(S, 'PATCH', `/secretaria/importaciones/${L4.id}/items/${it0.id}`, { descartar: true, version: it0.version, evidencia: 'Descarte sintético de otro operador' });
  assert.equal(rDesc.status, 200, JSON.stringify(rDesc.data));
  const antes4 = aplicarPost().length;
  await confirmar();
  await esperarVista(estado('aplicado') + ' || ' + texto('Revalide el plan'), 'resultado plan obsoleto');
  assert.equal(await evaluar(texto('Revalide el plan')), true);
  assert.equal(aplicarPost().slice(antes4)[0].status, 409);
  assert.equal((await aplicacionesDe(L4.id)).length, 0); assert.equal(await docentes(d4), 0);
  assert.equal(await evaluar(`${boton('Aplicar importación')}.disabled`), true, 'exige revalidar');
  bien('I5B-14 cambio entre vista previa y aplicación: 409, cero efectos, la UI exige revalidar');
  await validar();
  assert.equal(await evaluar(texto('Filas: 2')), true);
  await confirmar();
  await esperarVista(estado('aplicado'), 'recibo L4');
  assert.equal(await docentes([d4[0], d4[1]]), 2); assert.equal(await docentes([d4[2]]), 0);
  const per = await db.periodoDesignacion.findFirstOrThrow({ where: { designacion: { docente: { dni: d4[1] } } } });
  assert.equal(per.alta.toISOString().slice(0, 10), '2026-11-02', 'alta acreditada, no inventada');
  bien('I5B-18 tras resolver y revalidar: plan nuevo explícito y aplicación válida con el alta acreditada');

  // ── I5B-20: modo parcial autorizado con recibo por fila ──
  await volver();
  const dup = d4[0];
  const prev = await db.designacion.findFirstOrThrow({ where: { docente: { dni: dup } }, include: { docente: true } });
  prev.espacioCurricular = await db.espacioCurricular.findUniqueOrThrow({ where: { id: prev.espacioCurricularId } });
  const d5 = [dniNuevo()];
  const L5 = await subir('n005b-l5.xlsx', [fila({ dni: d5[0] }), fila({ dni: dup, apellido: prev.docente.apellido, nombre: prev.docente.nombre, revista: 'S', uc: prev.espacioCurricular.nombre })]);
  await validar();
  const conError = await evaluar(texto('Con error: 1'));
  if (conError) {
    await clic('Aplicar importación');
    await esperarVista('!!document.querySelector("dialog[open] select")', 'confirmación parcial');
    await cambiar('dialog[open] select', 'PARCIAL');
    await esperarVista(`${boton('Confirmar aplicación')}.disabled`, 'motivo obligatorio');
    await cambiar('dialog[open] textarea', 'Autorización sintética de modo parcial');
    await clic('Confirmar aplicación');
    await esperarVista(estado('parcial'), 'recibo parcial');
    assert.equal(await evaluar(texto('Aplicación PARCIAL confirmada')), true);
    assert.equal(await evaluar(`document.querySelector('[data-estado="parcial"]').innerText.includes('Fila ')`), true, 'detalle por fila');
    const a5 = await aplicacionesDe(L5.id);
    assert.equal(a5.length, 1); assert.equal(a5[0].estado, 'PARCIAL'); assert.equal(a5[0].modo, 'PARCIAL');
    assert.equal((await db.importacionLote.findUniqueOrThrow({ where: { id: L5.id } })).estado, 'PARCIAL');
    assert.equal(await db.importacionCambio.count({ where: { aplicacionId: a5[0].id, operacion: 'CONFLICT' } }), 1);
    assert.equal(await docentes(d5), 1);
    bien('I5B-20 modo parcial con motivo: estado PARCIAL visible, recibo CONFLICT por fila, nunca presentado como total');
  } else {
    console.log('  I5B-20 (navegador) sin fila con error en el plan: ' + (await evaluar('document.querySelector("[data-plan-huella]")?.innerText')));
    assert.fail('se esperaba una fila con error para el modo parcial');
  }

  // ── I5B-23: 429 con Retry-After y 5xx → misma clave conservada ──
  await volver();
  const d6 = [dniNuevo()];
  const L6 = await subir('n005b-l6.xlsx', d6.map((dni) => fila({ dni })));
  await validar();
  let n6 = 0;
  await interceptar([{ patron: '*/aplicar', etapa: 'Request', accion: async () => {
    n6++;
    if (n6 === 1) return { tipo: 'responder', status: 429, headers: [{ name: 'Retry-After', value: '2' }], cuerpo: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' } };
    if (n6 === 2) return { tipo: 'responder', status: 503, cuerpo: { statusCode: 503, message: 'Service Unavailable' } };
    return { tipo: 'seguir' };
  } }]);
  const antes6 = aplicarPost().length;
  await confirmar();
  await esperarVista(estado('reintentable') + ' && ' + texto('Reintentar en'), 'espera Retry-After');
  assert.equal(await evaluar(texto('Reintente en 2 s')), true);
  await clic('Reintentar la misma operación');
  await esperarVista(estado('incierto'), '503 incierto');
  await clic('Reintentar la misma operación');
  await esperarVista(estado('aplicado'), 'recibo L6');
  await interceptar([]);
  const p6 = aplicarPost().slice(antes6);
  assert.deepEqual(p6.map((x) => x.status), [429, 503, 200]);
  assert.equal(new Set(p6.map((x) => x.cuerpo.clave)).size, 1, 'la clave se conserva en todos los reintentos');
  assert.equal((await aplicacionesDe(L6.id)).length, 1); assert.equal(await docentes(d6), 1);
  bien('I5B-23 429 (Retry-After respetado) y 503: feedback, reintento manual con la misma clave, una aplicación');

  // ── I5B-21: sesión vencida durante la aplicación → login, sin aplicación automática ──
  await volver();
  const d7 = [dniNuevo()];
  const L7 = await subir('n005b-l7.xlsx', d7.map((dni) => fila({ dni })));
  await validar();
  await interceptar([
    { patron: '*/aplicar', etapa: 'Request', accion: async () => ({ tipo: 'responder', status: 401, cuerpo: { statusCode: 401, message: 'Unauthorized' } }) },
    { patron: '*/auth/refresh', etapa: 'Request', accion: async () => ({ tipo: 'responder', status: 401, cuerpo: { statusCode: 401, message: 'Unauthorized' } }) },
  ]);
  await confirmar();
  await esperarVista('!!document.querySelector("input[type=password]")', 'pantalla de ingreso');
  await interceptar([]);
  assert.equal((await aplicacionesDe(L7.id)).length, 0); assert.equal(await docentes(d7), 0);
  const antes7 = aplicarPost().length;
  await nav.ingresar('secretaria@demo.edu.ar', pw);
  await abrirLote('n005b-l7.xlsx');
  await esperarVista(texto('cuyo resultado no se confirmó'), 'aviso tras reingreso');
  await esperar(1000);
  assert.equal(aplicarPost().length, antes7, 'tras autenticar no se aplica automáticamente');
  await clic('Consultar resultado');
  await esperarVista(texto('no registra ninguna aplicación'), 'consulta sin aplicación');
  assert.equal(aplicarPost().length, antes7); assert.equal((await aplicacionesDe(L7.id)).length, 0);
  bien('I5B-21 sesión vencida: vuelve al ingreso, sin aplicación automática; la consulta confirma que no hubo efectos');

  // ── I5B-12: una respuesta de vista previa de otro lote no sobrescribe el plan actual ──
  await volver();
  const L8a = await subir('n005b-l8a.xlsx', [fila({ dni: dniNuevo() })]);
  let liberarA;
  await interceptar([{ patron: `*/${L8a.id}/plan`, accion: async () => ({ tipo: 'retener', liberar: (f) => { liberarA = f; } }) }]);
  await clic('Validar plan');
  await esperar(500);
  await volver();
  const L8b = await subir('n005b-l8b.xlsx', [fila({ dni: dniNuevo() })]);
  await validar();
  liberarA?.();
  await interceptar([]);
  await esperar(1500);
  assert.equal(await evaluar('document.querySelector("[data-plan-huella]").dataset.planLote'), L8b.id);
  assert.equal(await evaluar(texto('n005b-l8b.xlsx ·')), true);
  bien('I5B-12 respuesta retenida del lote anterior: ignorada, el plan mostrado sigue siendo el del lote actual');

  // ── I5B-30: teclado, foco y estados accesibles ──
  await evaluar(`${boton('Aplicar importación')}.focus()`);
  await nav.tecla('Enter', 'Enter', 13);
  await esperarVista('!!document.querySelector("dialog[open]")', 'modal por teclado');
  assert.equal(await evaluar('document.querySelector("dialog[open]").contains(document.activeElement)'), true, 'el foco entra al diálogo');
  await nav.tecla('Escape', 'Escape', 27);
  await esperarVista('!document.querySelector("dialog[open]")', 'Escape cierra');
  assert.equal((await aplicacionesDe(L8b.id)).length, 0, 'cancelar no aplica');
  assert.equal(await evaluar('!!document.querySelector("[aria-live=polite]")'), true);
  assert.equal(await evaluar(`${boton('Aplicar importación')}.getAttribute("aria-describedby")`), 'estado-plan');
  bien('I5B-30 teclado: Enter abre la confirmación con foco dentro, Escape cancela sin efectos; estados con aria-live');

  // ── I5B-24: compensación válida desde el navegador (RR.HH.) y repetición ──
  await nav.s('Network.clearBrowserCookies', {});
  await nav.s('Page.reload', {});
  await nav.ingresar('rrhh@demo.edu.ar', pw);
  await abrirLote('n005b-l2.xlsx');
  const ap2 = a2[0].id;
  await esperarVista(`!!document.querySelector('[data-historial="${ap2}"]')`, 'historial L2');
  await evaluar(`Array.from(document.querySelector('[data-historial="${ap2}"]').closest('tr').querySelectorAll('button')).find(b=>b.innerText.includes('Compensar')).click()`);
  await esperarVista('!!document.querySelector("dialog[open] textarea")', 'vista previa de compensación');
  assert.equal(await evaluar(texto('Se eliminarán')), true);
  await cambiar('dialog[open] textarea', 'Carga sintética errónea (prueba de navegador)');
  const compPost = () => red.filter((x) => x.metodo === 'POST' && /\/compensar$/.test(x.ruta));
  await evaluar(`(()=>{const b=${boton('Confirmar compensación')};b.click();b.click();})()`);
  await esperarVista(estado('compensado'), 'compensación confirmada');
  await esperar(500);
  assert.equal(compPost().length, 1, 'doble clic: una petición');
  assert.deepEqual(compPost()[0].campos, ['clave', 'huella', 'motivo']);
  const comp = await db.importacionAplicacion.findMany({ where: { compensaId: ap2 } });
  assert.equal(comp.length, 1); assert.equal(comp[0].clave, compPost()[0].cuerpo.clave);
  assert.equal(await docentes(d2), 0);
  // Repetición por API con la misma clave: mismo recibo; con otra clave: conflicto.
  const rep = await req(R, 'POST', `/secretaria/importaciones/aplicaciones/${ap2}/compensar`, compPost()[0].cuerpo);
  assert.equal(rep.status, 200); assert.equal(rep.data.compensacion.id, comp[0].id);
  assert.equal((await req(R, 'POST', `/secretaria/importaciones/aplicaciones/${ap2}/compensar`, { ...compPost()[0].cuerpo, clave: crypto.randomUUID() })).status, 409);
  assert.equal(await db.importacionAplicacion.count({ where: { compensaId: ap2 } }), 1);
  await nav.tecla('Escape', 'Escape', 27);
  await esperarVista(`!document.querySelector("dialog[open]") && ${texto('compensada')}`, 'historial compensado');
  assert.equal(await evaluar(`Array.from(document.querySelector('[data-historial="${ap2}"]').closest('tr').querySelectorAll('button')).some(b=>b.innerText.includes('Compensar'))`), false);
  assert.ok(await db.auditoria.findFirst({ where: { accion: 'COMPENSAR_IMPORTACION', entidadId: L2.id } }));
  bien('I5B-24 compensación desde el navegador: payload {clave, huella, motivo}, una compensación auditada, repetición = mismo recibo');
  console.log('navegador005b: flujo completo');
} finally {
  await interceptar([]).catch(() => {});
  await nav.cerrar();
  await db.$disconnect();
}
