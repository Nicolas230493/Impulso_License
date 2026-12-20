/**
 * Adecuación a la documentación de Secretaría, de punta a punta contra la API: estructura del IES, importación de
 * la planilla mensual (con conflicto y corrección), IL-01/IL-02, planilla mensual, constancia, planilla personal,
 * informe a RR.HH., actas de inasistencia y permisos. Requisitos: los de smoke.e2e.mjs (base recién sembrada).
 * Los datos de la planilla son ficticios: nunca se usan archivos reales de Secretaría en los tests.
 */
import ExcelJS from 'exceljs';
import { loginCompleto } from './primer-ingreso.mjs';
try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* sin .env */ }
const API = process.env.API_URL ?? 'http://127.0.0.1:3000/api';
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) { console.error('Defina SEED_ADMIN_PASSWORD (la misma usada al sembrar la base).'); process.exit(2); }
const ipAzar = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
let fallos = 0;
const ok = (cond, msg, extra) => { console.log(`${cond ? '✔' : '✘'} ${msg}`); if (!cond) { fallos++; if (extra !== undefined) console.log('   ', JSON.stringify(extra).slice(0, 800)); } };
async function req(token, method, path, body, isForm) {
  const headers = { 'X-Requested-With': 'EduLicencias', 'X-Forwarded-For': ipAzar() };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers, body: isForm ? body : body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
}
const login = async (email) => (await loginCompleto(req, email, PASSWORD)).data.accessToken;
const esPdf = (r) => r.status === 200 && Buffer.isBuffer(r.data) && r.data.subarray(0, 4).toString() === '%PDF';
const esXlsx = (r) => r.status === 200 && Buffer.isBuffer(r.data) && r.data.subarray(0, 2).toString() === 'PK';

const secretaria = await login('secretaria@demo.edu.ar');
const admin = await login('admin@demo.edu.ar');
const laura = await login('laura.garcia@demo.edu.ar');
const anio = new Date().getFullYear(), mes = new Date().getMonth() + 1;

// ── Estructura ──
const carreras = await req(secretaria, 'GET', '/secretaria/carreras');
ok(carreras.status === 200 && carreras.data.some((c) => c.sigla === 'PEP'), 'carreras del seed con sus siglas', carreras.data);
const nueva = await req(admin, 'POST', '/secretaria/carreras', { sigla: 'tsga', nombre: 'Tecnicatura Superior en Gestión Agropecuaria' });
ok(nueva.status === 201 && nueva.data.sigla === 'TSGA', 'alta de carrera (sigla en mayúsculas)', nueva);
const cal = await req(admin, 'PUT', '/secretaria/calendario', { anio, meses: [{ mes: 3, diasClase: 20, diasOtrasObligaciones: 1 }] });
ok(cal.status === 200 && cal.data.meses.find((m) => m.mes === 3)?.diasClase === 20, 'calendario escolar: guarda días de clase', cal.data);
const feriado = await req(admin, 'POST', '/secretaria/no-laborables', { fecha: `${anio}-09-17`, descripcion: 'Día del Profesor', tipo: 'ASUETO' });
ok(feriado.status === 201, 'asueto con motivo', feriado.data);
ok((await req(laura, 'POST', '/secretaria/carreras', { sigla: 'X', nombre: 'X' })).status === 403, 'un docente no da de alta carreras');

// ── Siglas y tablero ──
const siglas = await req(secretaria, 'GET', '/secretaria/siglas');
ok(siglas.status === 200 && siglas.data.some((s) => s.sigla === 'EC' && s.motivoId), 'siglas de Secretaría vinculadas al nomenclador', siglas.data);
const tablero = await req(secretaria, 'GET', '/secretaria/tablero');
ok(tablero.status === 200 && Array.isArray(tablero.data.FALTA_RM) && typeof tablero.data.actasSinEnviar === 'number', 'tablero de trámites', tablero.data);
ok((await req(laura, 'GET', '/secretaria/tablero')).status === 403, 'un docente no ve el tablero de Secretaría');

// ── Importación de la planilla mensual ──
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('MARZO');
[
  ['Instituto Demo'], ['CUE: 000000', null, 'CUOF: 0000'], ['Mes: marzo', null, 'Días hábiles: 20'],
  ['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA'],
  ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Unidad Curricular', 'Año', 'Carrera', 'Días'],
  ['PRUEBA, Ana', '40.111.222', 6, 'I', '0100/26 (02/03/26 - Cont)', 'Didáctica General', '1°1', 'PEP', 24],
  ['PRUEBA, Ana', '40111222', 4, 'I', '0101/26', 'Taller de Prueba', '2', 'TSGA', 16],
  ['ENSAYO, Juan', '401.112.223', 3, 'S', '0102/26', 'Inglés I', '1', 'PEP', 12],
  ['GARCÍA, Laura', '23456789', 4, 'T', '', 'Matemática', '1', 'PEP', 16],
].forEach((f) => ws.addRow(f));
const fd = new FormData();
fd.append('archivo', new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'planilla-prueba.xlsx');
const lote = await req(secretaria, 'POST', '/secretaria/importaciones/planilla-mensual', fd, true);
ok(lote.status === 200 && lote.data.items?.length === 3, 'analiza la planilla: agrupa por DNI (3 docentes)', lote.data);
const items = lote.data.items ?? [];
const ana = items.find((i) => i.dni === '40111222'), juan = items.find((i) => i.problemas.some(p=>/DNI/.test(p))), lauraItem = items.find((i) => i.dni === '23456789');
ok(ana?.estado === 'CONFLICTO' && ana.problemas.some(p=>p.includes('alta')), 'alta sin fecha pendiente de conciliación', ana);
ok(!!juan && juan.problemas.some((p) => /DNI/.test(p)), 'DNI con dígitos de más → conflicto en la cola de revisión', juan);
ok(!!lauraItem?.datos.docenteId, 'docente existente reconocido por DNI', lauraItem);
const repetido=await req(secretaria,'POST','/secretaria/importaciones/planilla-mensual',fd,true);
ok(repetido.data.id===lote.data.id,'el mismo contenido conserva su lote y sus incidencias');
ok((await req(laura,'GET','/conciliacion')).status===403,'la bandeja exige permiso específico de gestión');
const casos=await req(secretaria,'GET','/conciliacion?estado=PENDIENTE');
ok(casos.data.some(c=>c.itemId===juan.id && c.clase==='IDENTIDAD'),'la identidad dudosa aparece en conciliación');
const antes = await req(secretaria, 'GET', '/docentes?buscar=40111222');
ok(antes.status === 200 && JSON.stringify(antes.data).indexOf('40111222') === -1, 'analizar no crea docentes', antes.data);
const sinFuente=await req(secretaria,'PATCH',`/secretaria/importaciones/${lote.data.id}/items/${juan.id}`,{dni:'40111223'});
ok(sinFuente.status===400,'requiere evidencia para cambiar identidad');
const identidad=await req(secretaria,'PATCH',`/secretaria/importaciones/${lote.data.id}/items/${juan.id}`,
  {evidencia:'Acta sintética',filaAlta:juan.datos.designaciones[0].fila,altaConfirmada:'2026-03-02'});
ok(identidad.data.items.find(i=>i.id===juan.id)?.estado==='CONFLICTO','una fecha no resuelve la identidad pendiente');
const obsoleta=await req(secretaria,'PATCH',`/secretaria/importaciones/${lote.data.id}/items/${juan.id}`,{version:juan.version,dni:'40111223',evidencia:'Libro sintético'});
ok(obsoleta.status===409,'no aplica sobre una fila que cambió');
const corr = await req(secretaria, 'PATCH', `/secretaria/importaciones/${lote.data.id}/items/${juan?.id}`, { dni: '40111223', evidencia:'Acta sintética' });
ok(corr.status === 200, 'corrección manual del DNI', corr.data);
for (const item of [ana,corr.data.items.find(i=>i.id===juan.id),lauraItem]) {
  for (const d of item.datos.designaciones.filter(d=>!d.fechaDesde&&!d.existente)) {
    const respuesta=await req(secretaria,'PATCH',`/secretaria/importaciones/${lote.data.id}/items/${item.id}`,{evidencia:'Acta sintética',filaAlta:d.fila,altaConfirmada:'2026-03-02'});
    ok(respuesta.status===200,'confirma solo la fecha de la fila revisada',respuesta.data);
  }
}
const plan = await req(secretaria, 'GET', `/secretaria/importaciones/${lote.data.id}/plan`);
ok(plan.status === 200 && /^[a-f0-9]{64}$/.test(plan.data.huella) && plan.data.totales.errores === 0, 'vista previa con huella del plan', plan.data);
ok((await req(secretaria, 'POST', `/secretaria/importaciones/${lote.data.id}/aplicar`)).status === 400, 'aplicar exige clave y huella del plan');
const aplicado = await req(secretaria, 'POST', `/secretaria/importaciones/${lote.data.id}/aplicar`, { clave: 'e2e-secretaria-' + Date.now(), planHuella: plan.data.huella });
ok(aplicado.status === 200 && aplicado.data.aplicados >= 2 && !aplicado.data.errores.length, 'aplica lo que no tiene conflictos', aplicado.data);
const buscados = await req(secretaria, 'GET', '/docentes?buscar=PRUEBA');
const docAna = (buscados.data.items ?? buscados.data.datos ?? buscados.data.data ?? []).find?.((d) => d.dni === '40111222');
ok(!!docAna, 'la docente importada existe con su DNI', buscados.data);
const repetida = await req(secretaria, 'POST', `/secretaria/importaciones/${lote.data.id}/aplicar`, { clave: 'otra-clave-' + Date.now(), planHuella: plan.data.huella });
const reimport = repetida;
ok(reimport.status === 409 || reimport.data?.aplicados === 0, 'reaplicar el lote no duplica', reimport.data);
ok((await req(laura, 'GET', '/secretaria/importaciones')).status === 403, 'un docente no ve las importaciones');

// ── Documentos ──
for (const p of ['il1', 'il2']) {
  const j = await req(secretaria, 'GET', `/secretaria/documentos/il/${p}?anio=${anio}&mes=${mes}`);
  ok(j.status === 200 && Array.isArray(j.data.filas) && Array.isArray(j.data.observadas), `${p.toUpperCase()}: filas y observadas`, j.data);
  ok(esPdf(await req(secretaria, 'GET', `/secretaria/documentos/il/${p}/pdf?anio=${anio}&mes=${mes}`)), `${p.toUpperCase()}: PDF`);
}
ok((await req(secretaria, 'GET', '/secretaria/documentos/il/il3')).status === 400, 'planilla IL inexistente → 400');
const tramos=await req(secretaria,'GET',`/secretaria/documentos/planilla-mensual/tramos?anio=${anio}&mes=3`);
ok(tramos.status===200 && tramos.data.some(f=>f.tramos.some(t=>t.periodoId)),'vista temporal mensual');
ok(esXlsx(await req(secretaria, 'GET', `/secretaria/documentos/planilla-mensual?anio=${anio}&mes=3`)), 'planilla mensual en Excel');
if (docAna) {
  ok(esPdf(await req(secretaria, 'POST', `/secretaria/documentos/docentes/${docAna.id}/constancia`, {})), 'constancia de servicios en PDF');
  ok(esPdf(await req(secretaria, 'GET', `/secretaria/documentos/docentes/${docAna.id}/planilla-personal?anio=${anio}`)), 'planilla personal anual en PDF');
  ok((await req(laura, 'POST', `/secretaria/documentos/docentes/${docAna.id}/constancia`, {})).status === 403, 'un docente no pide la constancia de otro');
}
const rrhh = await login('rrhh@demo.edu.ar');
const lauraDoc = (await req(laura, 'GET', '/auth/me')).data;
if (lauraDoc?.docenteId) {
  ok(esPdf(await req(laura, 'POST', `/secretaria/documentos/docentes/${lauraDoc.docenteId}/constancia`, {})), 'el docente pide su propia constancia');
  ok(esPdf(await req(rrhh, 'POST', `/secretaria/documentos/docentes/${lauraDoc.docenteId}/informe-licencias`, { numeroNota: '12/26' })), 'informe de licencias por docente');
}

// ── Actas ──
const actas = await req(secretaria, 'POST', '/secretaria/actas/generar', {});
ok(actas.status === 200 && Array.isArray(actas.data), 'generación de actas vencidas', actas.data);
const lista = await req(secretaria, 'GET', '/secretaria/actas');
ok(lista.status === 200 && Array.isArray(lista.data), 'listado de actas', lista.data);

console.log(fallos ? `\n${fallos} verificación(es) fallaron` : '\nSecretaría: todo OK');
process.exit(fallos ? 1 : 0);
