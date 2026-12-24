// H-009-007 y H-009-008 · Disposiciones: norma acreditada antes de numerar y original conservado. Datos sintéticos.
// Ejecutar con ejecutar-e2e.mjs. Los casos de producción cambian NODE_ENV solo dentro de este proceso, después del guard.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import verificar from './destino.cjs';

const require = createRequire(import.meta.url);
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/prisma/prisma.service');
const { SolicitudesService } = require('../dist/modules/licencias/solicitudes.service');
const { CircuitoService } = require('../dist/modules/licencias/circuito.service');
const { DisposicionesService } = require('../dist/modules/licencias/disposiciones.service');
const { CargosService } = require('../dist/modules/cargos/cargos.service');
const { AcreditacionService, contrato } = require('../dist/modules/secretaria/documentos/acreditacion.service');
const { P } = require('../dist/common/permisos');

const bien = (m) => console.log('✔ ' + m);
const dia = (x) => new Date(x + 'T00:00:00Z');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const protegida = (p) => assert.rejects(p, (e) => /Historia protegida|23514/.test(e.message));
/** Texto de un PDF de pdfkit: descomprime cada flujo y junta las cadenas hexadecimales. */
function texto(pdf) {
  const s = pdf.toString('latin1');
  let t = '';
  for (const m of s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      for (const linea of inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1').matchAll(/\[(.*?)\] TJ/g))
        t += [...linea[1].matchAll(/<([0-9a-f]+)>/g)].map((x) => Buffer.from(x[1], 'hex').toString('latin1')).join('') + ' ';
    } catch { /* flujo sin comprimir */ }
  }
  return t.replace(/\s+/g, ' ');
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
const db = app.get(PrismaService);
const entorno = process.env.NODE_ENV;
/** Corre `f` como si el proceso fuera de producción. */
async function enProduccion(f) { process.env.NODE_ENV = 'production'; try { return await f(); } finally { process.env.NODE_ENV = entorno; } }

try {
  await verificar(db);
  const sol = app.get(SolicitudesService), circuito = app.get(CircuitoService), disp = app.get(DisposicionesService);
  const acreditacion = app.get(AcreditacionService), cargos = app.get(CargosService);
  const id = randomUUID().slice(0, 6).toUpperCase();
  const inst = await db.institucion.create({ data: { nombre: 'Instituto Sintético ' + id, codigo: 'D' + id, tipoGestion: 'PUBLICA', cuof: '9999', tituloAutoridad: 'Rector/a', nombreAutoridad: 'Autoridad Original' } });
  const usuario = (n) => db.usuario.create({ data: { institucionId: inst.id, email: `${n}-${id.toLowerCase()}@prueba.invalid`, passwordHash: 'x', nombre: n, apellido: 'Sintética' } });
  const [u1, u2] = [await usuario('uno'), await usuario('dos')];
  const a = { institucionId: inst.id, usuarioId: u1.id, docenteId: null, email: u1.email, permisos: Object.values(P), roles: [] };
  const revisor = { ...a, usuarioId: u2.id, email: u2.email };
  const sede = await db.sede.create({ data: { institucionId: inst.id, nombre: 'Sede', principal: true } });
  const cargo = await db.cargo.create({ data: { institucionId: inst.id, codigo: 'C1', nombre: 'Cargo sintético', tipo: 'CARGO', escalafon: 'DOCENTE' } });
  const docente = await db.docente.create({ data: { institucionId: inst.id, legajo: 'L1', dni: '70' + String(Date.now()).slice(-6), apellido: 'Apellidoriginal', nombre: 'Sintético', fechaIngreso: dia('2015-03-01') } });
  const g = await cargos.crearDesignacion(a, { docenteId: docente.id, cargoId: cargo.id, sedeId: sede.id, situacionRevista: 'TITULAR', fechaDesde: '2020-03-01' });
  const regimen = await db.regimenLicencia.create({ data: { institucionId: inst.id, codigo: 'SINT10', nombre: 'Régimen sintético', tipoGestion: 'PUBLICA', vigenteDesde: dia('2020-01-01') } });
  const motivo = async (codigo, agrupacion) => {
    const m = await db.motivoLicencia.create({ data: { regimenId: regimen.id, agrupacion, numero: +codigo.split('.')[1], codigo, nombre: 'Motivo sintético ' + codigo } });
    const v = await db.varianteLicencia.create({ data: { motivoId: m.id, numero: 1, codigo: codigo + '.1', autoridad: 'DIRECTOR', encuadreLegal: 'ficticio', revistas: ['TITULAR'] } });
    const r = await db.reglaVariante.create({ data: { varianteId: v.id, version: 1, vigenciaDesde: dia('2020-01-01'), definicion: {
      nota: 'Regla sintética', tope: 60, origen: 'SOLICITUD', unidad: 'CORRIDOS', revista: ['TITULAR'], sensible: false, autoridad: 'DIRECTOR', reservada: false, dictamenRM: false, excluyeCon: [],
      planillaIL: 'NINGUNA', requisitos: { antiguedad: [], informativos: [] }, periodoTope: 'ANIO_CALENDARIO', ampliaciones: [], alExcederTope: 'NINGUNA', alcanceCargos: 'TODOS', documentacion: [],
      subsisteAlCese: false, acumulaDiscontinuos: false, computaInasistencia: true } } });
    await db.tipoLicencia.create({ data: { regimenId: regimen.id, codigo: 'M' + codigo, nombre: m.nombre, categoria: 'ADMINISTRATIVA', formaComputo: 'DIAS_CORRIDOS', motivoId: m.id, vigenteDesde: dia('2020-01-01'), documentacionRequerida: [] } });
    return { id: m.id, codigo: v.codigo, reglaId: r.id };
  };
  const [M1, M2] = [await motivo('2.8', 2), await motivo('3.9', 3)];
  const enRevision = async (m, desde, hasta) => {
    const s = await sol.crear(a, { docenteId: docente.id, motivoId: m.id, designacionIds: [g.id], fechaDesde: desde, fechaHasta: hasta });
    await sol.presentar(a, s.id);
    await db.$transaction(async (tx) => sol.cambiarEstado(tx, a, await tx.solicitudLicencia.findUniqueOrThrow({ where: { id: s.id } }), 'EN_REVISION'));
    return s.id;
  };
  // El último paso real del circuito: revalida, autoriza y emite en una sola transacción.
  const autorizar = (sid) => db.$transaction(async (tx) => circuito.finalizarCircuito(tx, a, await sol.cargarParaModificar(tx, a, sid), 'Aprobado.'), { timeout: 20000 });
  const estado = async (sid) => (await db.solicitudLicencia.findUniqueOrThrow({ where: { id: sid } })).estado;
  const instrumentos = (sid) => db.instrumentoLegal.findMany({ where: { solicitudId: sid, tipo: 'DISPOSICION' }, include: { emision: true } });
  const secuencias = async () => Object.fromEntries((await db.secuenciaDocumento.findMany({ where: { institucionId: inst.id, tipo: { startsWith: 'DISPOSICION' } } })).map((x) => [x.tipo, x.ultimo]));

  // ── Fuera de producción: solo muestras ──
  const s1 = await enRevision(M1, '2026-03-02', '2026-03-04');
  await autorizar(s1);
  const [d1] = await instrumentos(s1);
  assert.match(d1.numero, /^MUESTRA-1\/\d{2}$/);
  assert.deepEqual([d1.serie, d1.correlativo, d1.anio, d1.emision.muestra], [null, null, null, true]);
  assert.ok(Object.keys(await secuencias()).every((t) => t.startsWith('DISPOSICION_MUESTRA_')), 'la serie oficial no avanza');
  const original = (await disp.pdf(a, s1)).buffer;
  assert.match(texto(original), /MUESTRA . DATOS FICTICIOS . NO OFICIAL/);
  assert.match(texto(original), /Apellidoriginal.*Autoridad Original/);
  assert.ok(d1.emision.snapshot.acreditacion.bloqueos.length, 'el snapshot conserva qué faltaba acreditar');
  bien('fuera de producción sale una muestra marcada, sin ocupar la serie oficial');

  // ── El original no cambia ──
  await db.institucion.update({ where: { id: inst.id }, data: { nombreAutoridad: 'Autoridad Posterior' } });
  await db.docente.update({ where: { id: docente.id }, data: { apellido: 'Apellidonuevo' } });
  await db.cargo.update({ where: { id: cargo.id }, data: { nombre: 'Cargo renombrado' } });
  const despues = (await disp.pdf(a, s1)).buffer;
  assert.equal(sha(despues), sha(original));
  assert.equal(sha(despues), d1.emision.sha256);
  bien('mismos bytes después de cambiar la autoridad, el apellido y el cargo');

  await protegida(db.disposicionEmitida.update({ where: { instrumentoId: d1.id }, data: { muestra: false } }));
  await protegida(db.disposicionEmitida.delete({ where: { instrumentoId: d1.id } }));
  await protegida(db.instrumentoLegal.update({ where: { id: d1.id }, data: { numero: '999/99' } }));
  await assert.rejects(db.instrumentoLegal.delete({ where: { id: d1.id } }));
  const suelto = await db.instrumentoLegal.create({ data: { institucionId: inst.id, tipo: 'DISPOSICION', numero: 'X', fecha: dia('2026-01-01'), emisor: 'Prueba', registradoPorId: u1.id } });
  await assert.rejects(db.disposicionEmitida.create({ data: { instrumentoId: suelto.id, plantilla: 'x', muestra: true, snapshot: {}, pdf: new Uint8Array([1]), sha256: '0'.repeat(64) } }), /disposicion_integra|23514/);
  await db.instrumentoLegal.delete({ where: { id: suelto.id } });
  bien('la base rechaza modificar, borrar o renumerar una disposición emitida, y un original con otra huella');

  // ── Producción sin acreditar ──
  const s2 = await enRevision(M1, '2026-04-06', '2026-04-08');
  const bloqueada = (patron) => (e) => e.status === 409 && e.response.codigo === 'DISPOSICION_BLOQUEADA' && patron.test(e.response.errores.join(' '));
  const antes = await secuencias();
  await enProduccion(() => assert.rejects(autorizar(s2), bloqueada(/plantilla.*código 2\.8\.1/)));
  assert.equal(await estado(s2), 'EN_REVISION');
  assert.equal((await instrumentos(s2)).length, 0);
  assert.equal(await db.coberturaAprobada.count({ where: { solicitudId: s2 } }), 0);
  assert.equal(await db.movimientoSaldoLicencia.count({ where: { solicitudId: s2 } }), 0);
  assert.deepEqual(await secuencias(), antes);
  bien('producción sin acreditar: no autoriza, no numera y no deja efectos');

  const acreditar = async (extra = {}) => {
    const r = await acreditacion.preparar(a, { tipo: 'DISPOSICION', ...contrato('DISPOSICION'), titulo: 'Fuente ficticia', autoridad: 'Autoridad ficticia', referencia: 'Acta 1', version: '1', seccion: 'A', ambito: 'Prueba',
      procedencia: 'Archivo de ensayo', fundamento: 'Validación sintética', desde: '2026-01-01', ...extra });
    let x = r;
    for (const [quien, e] of [[revisor, 'REVISADA'], [a, 'ACREDITADA'], [a, 'ACTIVA']]) x = await acreditacion.decidir(quien, x.id, { estado: e, fundamento: 'Evidencia ficticia' });
    return x;
  };
  const deRegla = (m) => ({ reglaId: m.reglaId, codigo: m.codigo, articulo: 'ficticio', escalafon: 'DOCENTE' });
  await acreditar(); await acreditar(deRegla(M1)); // sintéticas: se crean fuera de producción
  await enProduccion(async () => {
    await assert.rejects(autorizar(s2), bloqueada(/plantilla.*código 2\.8\.1/));
    bien('una acreditación sintética no habilita producción');
    // La plantilla sintética y la real conviven; la regla sintética debe cerrarse para acreditar la real.
    await acreditar(); await acreditar(deRegla(M2));
    await assert.rejects(autorizar(s2), (e) => bloqueada(/código 2\.8\.1/)(e) && !/plantilla/.test(e.response.errores.join(' ')));
    bien('acreditar otra regla no habilita esta licencia');

    // ── Producción acreditada ── (motivo sin planilla IL: también se puede acreditar)
    const s3 = await enRevision(M2, '2026-05-04', '2026-05-05');
    await autorizar(s3);
    const [d3] = await instrumentos(s3);
    assert.match(d3.numero, /^1\/\d{2}$/);
    assert.equal(d3.correlativo, 1); assert.ok(d3.serie); assert.equal(d3.emision.muestra, false);
    const t = texto((await disp.pdf(a, s3)).buffer);
    assert.ok(!/MUESTRA|NO OFICIAL/.test(t)); assert.match(t, /Apellidonuevo.*Autoridad Posterior/);
    assert.ok(d3.emision.snapshot.acreditacion.reglas.every((r) => r.revisionId));
    bien('con plantilla y regla acreditadas emite la 1 de la serie oficial, sin marca y con su evidencia');

    const [s4, s5] = [await enRevision(M2, '2026-06-01', '2026-06-02'), await enRevision(M2, '2026-06-08', '2026-06-09')];
    await Promise.all([autorizar(s4), autorizar(s5)]);
    assert.deepEqual([...(await instrumentos(s4)), ...(await instrumentos(s5))].map((d) => d.correlativo).sort(), [2, 3]);
    bien('dos autorizaciones simultáneas reciben números distintos y consecutivos');

    await db.institucion.update({ where: { id: inst.id }, data: { nombreAutoridad: 'Otra Autoridad' } });
    const s6 = await enRevision(M2, '2026-07-06', '2026-07-07');
    await assert.rejects(autorizar(s6), bloqueada(/plantilla/));
    bien('si cambia la autoridad hay que volver a acreditar');
  });

  // ── Interrupción: numera otra disposición y no toca la original ──
  const anual = await motivo('2.1', 2);
  const s8 = await enRevision(anual, '2026-09-01', '2026-09-20');
  await autorizar(s8);
  const concesion = sha((await disp.pdf(a, s8)).buffer);
  await circuito.interrumpir(a, s8, { fecha: '2026-09-10', causa: 'ENFERMEDAD', version: (await db.solicitudLicencia.findUniqueOrThrow({ where: { id: s8 } })).version });
  assert.equal(sha((await disp.pdf(a, s8)).buffer), concesion);
  const otra = (await instrumentos(s8)).find((d) => d.observaciones);
  assert.match(texto(Buffer.from(otra.emision.pdf)), /Interrupci.n de la licencia desde el 2026-09-10 por enfermedad/);
  bien('la interrupción emite su propia disposición y la original conserva las fechas concedidas');

  // ── Anteriores a este cambio ──
  const s7 = await enRevision(M1, '2026-08-03', '2026-08-04');
  await db.$transaction(async (tx) => sol.cambiarEstado(tx, a, await tx.solicitudLicencia.findUniqueOrThrow({ where: { id: s7 } }), 'AUTORIZADA'));
  await db.instrumentoLegal.create({ data: { institucionId: inst.id, solicitudId: s7, tipo: 'DISPOSICION', numero: '7/25', fecha: dia('2026-08-03'), emisor: 'Dirección', favorable: true, registradoPorId: u1.id } });
  const vieja = await disp.pdf(a, s7);
  assert.match(vieja.nombre, /^reconstruida-/);
  assert.match(texto(vieja.buffer), /RECONSTRUCCI.N CON DATOS ACTUALES/);
  bien('una disposición sin original conservado se entrega marcada como reconstrucción');
} finally {
  process.env.NODE_ENV = entorno;
  await app.close();
}
