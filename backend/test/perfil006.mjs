// SPEC-006 · CAL-002 (H-013): perfil sintético de rendimiento. Solo laboratorio efímero (DB-008); datos rotulados PERFIL.
// Uso, sobre una base recién migrada y sembrada:  lab backend N node test/perfil006.mjs [chico|inicial|x5] [concurrencia=10]
// --solo-generar prepara la base. --reutilizar mide sobre una base ya preparada. --foco limita la carga a asistencia e importación.
// --lecturas compara ambas proyecciones y mide solo asistencia, sin volver a importar.
// --filas=N fija el tamaño de la planilla importada y --materias=N cuántas materias distintas usa. --pendientes mide el Excel mensual con 1, 3 y 5 clientes simultáneos y aplica la importación hasta el último bloque.
// El perfil chico también comprueba la confirmación del bloque final de la importación.
// Mide con la API real y el throttler real (cada cliente virtual con su propia IP detrás de un proxy de confianza local).
// No es un SLA: es una línea de base reproducible para comparar contra los objetivos propuestos en la SPEC.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { openSync, readFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import verificar from './destino.cjs';
import { fila, planilla } from './fixtures005b.mjs';

const ESCALAS = {
  chico: { docentes: 20, designaciones: 70, asistencias: 15_000, licencias: 300, filas: 500 },
  inicial: { docentes: 200, designaciones: 700, asistencias: 150_000, licencias: 3_000, filas: 5_000 },
  x5: { docentes: 1_000, designaciones: 3_500, asistencias: 750_000, licencias: 15_000, filas: 5_000 },
};
const escala = process.argv[2] ?? 'inicial';
const P = ESCALAS[escala] && { ...ESCALAS[escala] };
assert.ok(P, 'escala: chico | inicial | x5');
// --filas=N cambia solo el tamaño de la planilla importada.
const filas = process.argv.find(x => x.startsWith('--filas='));
if (filas) P.filas = Number(filas.slice(8));
// --materias=N reparte las filas entre N materias, como una planilla real. Sin la opción, cada fila crea una materia.
const materias = Number(process.argv.find(x => x.startsWith('--materias='))?.slice(11) ?? 0);
const CONC = Number(process.argv[3] ?? 10);
const db = new PrismaClient();
await verificar(db);
const API = process.env.API_URL;
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : NaN; };
const ms = (x) => Math.round(x);
const informe = { escala, parametros: P, concurrencia: CONC, entorno: {}, generacion: {}, escenarios: [], explain: {} };

async function ejecutarPerfil() {
  // ── 1. Datos sintéticos ──
  const [{ institucion_id: inst, id: adminId }] = await db.$queryRaw`SELECT institucion_id, id FROM usuarios WHERE email = 'admin@demo.edu.ar'`;
  // Cargo de horas cátedra sin curso/sede/espacio: el período queda válido para los triggers de integridad (no se relajan).
  const [plantilla] = await db.$queryRaw`SELECT c.id AS cargo_id, 'INTERINO' AS revista FROM cargos c
    WHERE c.institucion_id = ${inst} AND c.tipo = 'HORAS_CATEDRA' ORDER BY c.nombre LIMIT 1`;
  assert.ok(plantilla, 'cargo de horas cátedra en el seed');
  const [tipo] = await db.$queryRaw`SELECT id FROM tipos_licencias WHERE codigo = 'RAZ-PART' LIMIT 1`;
  const t0 = performance.now();
  // Separar la generación y las mediciones permite repetir la lectura sobre el mismo conjunto sintético.
  async function generar() {
    await db.$executeRaw`INSERT INTO docentes (id, institucion_id, legajo, dni, apellido, nombre, fecha_ingreso, updated_at)
      SELECT gen_random_uuid()::text, ${inst}, 'PERFIL-' || g, (80000000 + g)::text, 'PERFIL' || lpad(g::text, 5, '0'), 'Agente Sintético', date '2010-03-01', now()
      FROM generate_series(1, ${P.docentes}::int) g`;
    // Designación y período inicial en la misma transacción (constraint trigger diferido periodo_inicial).
    await db.$transaction([
      db.$executeRaw`INSERT INTO designaciones (id, docente_id, cargo_id, situacion_revista, horas_catedra, fecha_desde, activa)
        SELECT gen_random_uuid()::text, d.id, ${plantilla.cargo_id}, ${plantilla.revista}::"SituacionRevista", 4, date '2025-03-01', true
        FROM (SELECT id, row_number() OVER (ORDER BY legajo) AS r FROM docentes WHERE legajo LIKE 'PERFIL-%') d
        CROSS JOIN generate_series(1, 10) k
        WHERE k <= ${Math.floor(P.designaciones / P.docentes)}::int + CASE WHEN d.r <= ${P.designaciones % P.docentes}::int THEN 1 ELSE 0 END`,
      db.$executeRaw`INSERT INTO periodos_designacion (id, designacion_id, alta, revista, horas, origen)
        SELECT gen_random_uuid()::text, d.id, date '2025-03-01', ${plantilla.revista}::"SituacionRevista", 4, 'perfil006 sintético'
        FROM designaciones d JOIN docentes o ON o.id = d.docente_id WHERE o.legajo LIKE 'PERFIL-%'`,
    ]);
    const porDesig = Math.ceil(P.asistencias / P.designaciones);
    // Obligaciones completas, como las exige validar_hecho: edición de horario + franjas (misma transacción, validar_horario)
    // y asistencias ligadas a franja del día, período vigente y fuente con la revisión del período. Nada se desactiva.
    await db.$transaction([
      db.$executeRaw`INSERT INTO "EdicionHorario" (id, "designacionId", revision, desde, excepcion, "actorId", motivo)
        SELECT gen_random_uuid()::text, d.id, 1, date '2025-03-01', false, ${adminId}, 'Perfil sintético SPEC-006'
        FROM designaciones d JOIN docentes o ON o.id = d.docente_id WHERE o.legajo LIKE 'PERFIL-%'`,
      db.$executeRaw`INSERT INTO horarios (id, designacion_id, "edicionId", dia_semana, hora_desde, hora_hasta)
        SELECT gen_random_uuid()::text, e."designacionId", e.id, dia, '08:00', '08:40'
        FROM "EdicionHorario" e JOIN designaciones d ON d.id = e."designacionId" JOIN docentes o ON o.id = d.docente_id
        CROSS JOIN generate_series(1, 5) dia WHERE o.legajo LIKE 'PERFIL-%'`,
    ]);
    await db.$executeRaw`INSERT INTO asistencias (id, institucion_id, docente_id, designacion_id, fecha, estado, justificada, registrada_por_id, updated_at,
        "horarioId", "periodoId", fuente)
      SELECT gen_random_uuid()::text, ${inst}, x.docente_id, x.id, x.dia,
        (CASE WHEN random() < 0.05 THEN 'AUSENTE' ELSE 'PRESENTE' END)::"EstadoAsistencia", false, ${adminId}, now(),
        h.id, p.id, jsonb_build_object('revision', p.revision::text, 'origen', 'perfil006')
      FROM (SELECT d.id, d.docente_id, f::date AS dia, row_number() OVER (PARTITION BY d.id ORDER BY f) AS n
            FROM designaciones d JOIN docentes o ON o.id = d.docente_id AND o.legajo LIKE 'PERFIL-%'
            CROSS JOIN generate_series(date '2025-03-03', date '2026-11-30', interval '1 day') f
            WHERE extract(isodow FROM f) < 6) x
      JOIN horarios h ON h.designacion_id = x.id AND h.dia_semana = extract(isodow FROM x.dia)
      JOIN periodos_designacion p ON p.designacion_id = x.id
      WHERE x.n <= ${porDesig}::int`;
    await db.$executeRaw`INSERT INTO solicitudes_licencias (id, institucion_id, numero, docente_id, tipo_licencia_id, fecha_desde, fecha_hasta, dias_computados,
        estado, solicitante_id, updated_at)
      SELECT gen_random_uuid()::text, ${inst}, 'PERFIL-' || lpad(g::text, 6, '0'), d.id, ${tipo.id}, f, f + 1, 2,
        (ARRAY['AUTORIZADA','FINALIZADA','PENDIENTE','RECHAZADA','ANULADA'])[1 + g % 5]::"EstadoSolicitud", ${adminId}, now()
      FROM generate_series(1, ${P.licencias}::int) g
      CROSS JOIN LATERAL (SELECT id FROM docentes WHERE legajo = 'PERFIL-' || (1 + g % ${P.docentes}::int)) d
      CROSS JOIN LATERAL (SELECT date '2025-03-03' + (g * 7919 % 630) AS f) fe`;
    await db.$executeRaw`INSERT INTO solicitudes_designaciones (solicitud_id, designacion_id)
      SELECT s.id, (SELECT id FROM designaciones WHERE docente_id = s.docente_id LIMIT 1) FROM solicitudes_licencias s WHERE s.numero LIKE 'PERFIL-%'`;
    await db.$executeRawUnsafe('ANALYZE');
  }
  if (!process.argv.includes('--reutilizar')) await generar();
  informe.generacion = {
    segundos: process.argv.includes('--reutilizar') ? null : +((performance.now() - t0) / 1000).toFixed(1),
    docentes: await db.docente.count({ where: { legajo: { startsWith: 'PERFIL-' } } }),
    designaciones: await db.designacion.count({ where: { docente: { legajo: { startsWith: 'PERFIL-' } } } }),
    asistencias: await db.asistencia.count({ where: { docente: { legajo: { startsWith: 'PERFIL-' } } } }),
    licencias: await db.solicitudLicencia.count({ where: { numero: { startsWith: 'PERFIL-' } } }),
    tamanoBase: (await db.$queryRaw`SELECT pg_size_pretty(pg_database_size(current_database())) AS t`)[0].t,
  };
  assert.equal(informe.generacion.docentes, P.docentes);
  assert.equal(informe.generacion.designaciones, P.designaciones);
  assert.ok(informe.generacion.asistencias >= P.asistencias * 0.98, JSON.stringify(informe.generacion));
  assert.equal(informe.generacion.licencias, P.licencias);
  console.log('✔ perfil generado', JSON.stringify(informe.generacion));

  if (process.argv.includes('--solo-generar')) return;
  const lecturas = process.argv.includes('--lecturas');
  if (lecturas) {
    const { proyectarObligaciones } = await import('../dist/modules/asistencias/obligaciones.js');
    const { AgendaDiaria } = await import('../dist/modules/asistencias/agenda-diaria.js');
    const agenda = new AgendaDiaria();
    for (const fecha of ['2025-03-10', '2026-03-10', '2026-03-15']) {
      const dia = new Date(fecha);
      await db.$transaction(async tx => {
        const original = await proyectarObligaciones(tx, inst, dia, dia);
        const grilla = await proyectarObligaciones(tx, inst, dia, dia, {}, agenda);
        assert.equal(grilla.length, original.length);
        for (let i = 0; i < original.length; i++) assert.deepEqual(grilla[i], original[i], 'Diferencia en la fila ' + i);
        console.log('✔ Misma proyección en ambas consultas', fecha, original.length);
      }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
    }
  }
  const { loginCompleto } = await import('./primer-ingreso.mjs');

  // ── 2. API real con throttler real ──
  // --log-api=archivo guarda la salida de la API para revisar errores bajo carga.
  const logApi = process.argv.find(x => x.startsWith('--log-api='))?.slice(10);
  const salida = logApi ? openSync(logApi, 'w') : 'ignore';
  const api = spawn(process.execPath, ['dist/main.js'], { stdio: ['ignore', salida, salida], env: { ...process.env, TRUSTED_PROXIES: '127.0.0.1' } });
  try {
    for (let i = 0; i < 90; i++) { try { if ((await fetch(API + '/salud/listo')).status === 200) break; } catch { /* arrancando */ } await esperar(500); }
    const ipDe = (c) => `10.60.${Math.floor(c / 250)}.${1 + (c % 250)}`;
    const req = async (token, method, path, body, { ip = ipDe(999), form = false } = {}) => {
      const h = { 'X-Requested-With': 'EduLicencias', 'X-Forwarded-For': ip };
      if (token) h.Authorization = 'Bearer ' + token;
      if (body && !form) h['Content-Type'] = 'application/json';
      const r = await fetch(API + path, { method, headers: h, body: form ? body : body ? JSON.stringify(body) : undefined });
      const buf = Buffer.from(await r.arrayBuffer());
      let data = buf; if ((r.headers.get('content-type') ?? '').includes('json')) data = JSON.parse(buf.toString() || 'null');
      return { status: r.status, data, bytes: buf.length };
    };
    let S = (await loginCompleto(req, 'secretaria@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
    const A = (await loginCompleto(req, 'admin@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
    const pid = api.pid;
    const memoria = () => { const s = readFileSync(`/proc/${pid}/status`, 'utf8'); return { rssMB: +(/VmRSS:\s+(\d+)/.exec(s)[1] / 1024).toFixed(0), picoMB: +(/VmHWM:\s+(\d+)/.exec(s)[1] / 1024).toFixed(0) }; };
    const cpuSeg = () => { const c = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); return (+c[11] + +c[12]) / 100; };

    async function escenario(nombre, tipoOp, token, ruta, { porCliente = 20, conc = CONC, metodo = 'GET', cuerpo } = {}) {
      const tiempos = [], estados = {};
      let bytes = 0;
      const c0 = cpuSeg(), w0 = performance.now();
      await Promise.all(Array.from({ length: conc }, async (_, c) => {
        for (let i = 0; i < porCliente; i++) {
          const t = performance.now();
          const r = await req(token, metodo, typeof ruta === 'function' ? ruta(c, i) : ruta, typeof cuerpo === 'function' ? cuerpo(c, i) : cuerpo, { ip: ipDe(c) });
          tiempos.push(performance.now() - t);
          estados[r.status] = (estados[r.status] ?? 0) + 1;
          bytes = Math.max(bytes, r.bytes);
        }
      }));
      const pared = (performance.now() - w0) / 1000;
      const errores = Object.entries(estados).filter(([s]) => +s >= 400).reduce((a, [, n]) => a + n, 0);
      const e = { nombre, tipo: tipoOp, n: tiempos.length, conc, p50: ms(pct(tiempos, 50)), p95: ms(pct(tiempos, 95)), max: ms(Math.max(...tiempos)),
        rps: +(tiempos.length / pared).toFixed(1), errores, estados, maxBytes: bytes, cpuSeg: +(cpuSeg() - c0).toFixed(1), ...memoria() };
      informe.escenarios.push(e);
      console.log(`  ${nombre}: n=${e.n} p50=${e.p50} p95=${e.p95} max=${e.max} ms, ${e.rps} req/s, errores=${errores} ${JSON.stringify(estados)}, ${e.maxBytes} B, RSS ${e.rssMB} MB`);
      return e;
    }
    const foco = process.argv.includes('--foco');
    const pendientes = process.argv.includes('--pendientes');
    const fechaDia = (c, i) => `2026-0${3 + (i % 6)}-1${c % 10}`;
    const paginas = Math.max(1, Math.floor(P.designaciones / 50));
    if (pendientes) {
      for (const conc of [1, 3, 5]) {
        await escenario(`planilla mensual XLSX, ${conc} simultáneos`, 'informe', S, '/secretaria/documentos/planilla-mensual?anio=2026&mes=3', { porCliente: 2, conc });
      }
    } else {
    await escenario('planilla diaria (50/página)', 'lectura', S, (c, i) =>
      `/asistencias?fecha=${fechaDia(c,i)}&pagina=${1 + (c + i) % paginas}`, { porCliente: foco ? 5 : 20 });
    await escenario('grilla por obligación (100/página)', 'lectura', S, (c, i) =>
      `/asistencias/obligaciones?desde=${fechaDia(c,i)}&hasta=${fechaDia(c,i)}&pagina=1&soloConFranjaORegistro=true`, { porCliente: foco ? 3 : 10 });
    await escenario('planilla mensual XLSX', 'informe', S, '/secretaria/documentos/planilla-mensual?anio=2026&mes=3', { porCliente: 3, conc: 1 });
    }
    if (lecturas) {
      assert.ok(informe.escenarios.every(e => !e.errores), 'Errores HTTP durante las lecturas de asistencia');
      return;
    }
    if (!foco && !pendientes) {
      const pags = Math.max(1, Math.floor(P.docentes / 50));
      await escenario('listado docentes (50/página)', 'lectura', S, (c, i) => `/docentes?pagina=${1 + ((c + i) % pags)}&porPagina=50`);
      await escenario('búsqueda docentes', 'lectura', S, (c, i) => `/docentes?buscar=PERFIL00${(c + i) % 10}`);
      await escenario('listado histórico licencias', 'lectura', S, (c, i) => `/solicitudes?pagina=${1 + ((c * 7 + i) % Math.max(1, Math.floor(P.licencias / 25)))}&porPagina=25`);
      await escenario('asistencias de un día', 'lectura', S, (c, i) => `/asistencias?fecha=2026-0${3 + (i % 6)}-1${c % 10}`);
      await escenario('calendario 30 días', 'lectura', S, (c, i) => `/reportes/calendario?desde=2026-0${3 + (i % 6)}-01&hasta=2026-0${3 + (i % 6)}-30`, { porCliente: 10 });
      await escenario('panel', 'lectura', S, '/reportes/panel', { porCliente: 10 });
      await escenario('auditoría', 'lectura', A, (c, i) => `/auditoria?pagina=${1 + i}&porPagina=50`, { porCliente: 10 });
      const martin = (await db.docente.findFirstOrThrow({ where: { dni: { not: { startsWith: '8' } }, usuario: { email: 'martin.fernandez@demo.edu.ar' } }, include: { designaciones: true } }));
      const tipoId = tipo.id;
      await escenario('alta de borrador (escritura simple)', 'escritura', S, '/solicitudes', {
        metodo: 'POST', porCliente: 5,
        cuerpo: (c, i) => { const d = new Date(Date.UTC(2028, 0, 3 + c * 30 + i * 2)); const f = d.toISOString().slice(0, 10); return { docenteId: martin.id, tipoLicenciaId: tipoId, designacionIds: [martin.designaciones[0].id], fechaDesde: f, fechaHasta: f }; },
      });
      // Informes mensuales e IL (un cliente, como los genera Secretaría).
      await escenario('IL-02 PDF', 'informe', S, '/secretaria/documentos/il/il2/pdf?anio=2026&mes=3', { porCliente: 3, conc: 1 });
      await escenario('informe licencias por período XLSX', 'informe', S, '/reportes/informes/licencias-por-periodo?formato=xlsx&desde=2025-03-01&hasta=2026-11-30', { porCliente: 3, conc: 1 });

    }
    // Importación (staging + plan) de N filas sintéticas.
    const xlsx = await planilla(Array.from({ length: P.filas }, (_, i) => fila({
      apellido: 'SINTETICO' + [676, 26, 1].map(n => String.fromCharCode(65 + Math.floor(i / n) % 26)).join(''),
      dni: String(94000000 + i), uc: 'Unidad sintética ' + (materias ? i % materias : i),
    })));
    const fd = new FormData();
    fd.append('archivo', new Blob([xlsx], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'perfil.xlsx');
    let t = performance.now();
    const sub = await req(S, 'POST', '/secretaria/importaciones/planilla-mensual', fd, { form: true });
    const msSubida = ms(performance.now() - t);
    assert.equal(sub.status, 200, 'analizar el archivo completo');
    assert.equal(sub.data.items.length, P.filas);
    const ruta = '/secretaria/importaciones/' + sub.data.id;
    t = performance.now();
    const plan = await req(S, 'GET', ruta + '/plan');
    const msPlan = ms(performance.now() - t);
    assert.equal(plan.status, 200, 'validar el primer bloque');
    const { huella, totales, restantes, limiteAtomico } = plan.data;
    assert.equal(totales.filas, Math.min(P.filas, limiteAtomico));
    assert.equal(totales.errores, 0);
    assert.equal(restantes, P.filas - totales.filas);
    console.log('✔ vista previa', { msSubida, msPlan, filas: totales.filas, restantes });
    const body = { clave: randomUUID(), planHuella: huella, modo: 'PARCIAL', motivo: 'Ensayo autorizado de laboratorio', autorizacion: 'Fuente sintética' };
    if (restantes) {
      const todo = await req(S, 'POST', ruta + '/aplicar', { ...body, clave: randomUUID(), modo: 'ATOMICO' });
      assert.equal(todo.status, 409, 'un plan parcial no permite aplicar todo el lote');
    }
    t = performance.now();
    const ap = await req(S, 'POST', ruta + '/aplicar', body);
    const msAplicar = ms(performance.now() - t);
    assert.equal(ap.status, 200, 'aplicar el primer bloque');
    assert.equal(ap.data.aplicados, totales.filas);
    assert.equal(ap.data.pendientes, restantes);
    assert.equal(ap.data.lote.estado, restantes ? 'PARCIAL' : 'APLICADO');
    const repetida = await req(S, 'POST', ruta + '/aplicar', body);
    assert.equal(repetida.data.aplicacion.id, ap.data.aplicacion.id);
    assert.equal(repetida.data.lote.items.filter(i => i.estado === 'APLICADO').length, totales.filas);
    informe.importacion = { filas: P.filas, bytes: xlsx.length, msSubida, msPlan, msAplicar, aplicadas: ap.data.aplicados, restantes, ...memoria() };
    console.log('  importación', JSON.stringify(informe.importacion));
    if (pendientes && restantes) {
      // Cada bloque se vuelve a validar y confirmar. El último admite el modo atómico.
      const bloques = [{ bloque: 1, msPlan, msAplicar, filas: totales.filas, ...memoria() }];
      let quedan = restantes;
      let sesion = performance.now();
      const renovar = async () => {
        S = (await loginCompleto(req, 'secretaria@demo.edu.ar', process.env.SEED_ADMIN_PASSWORD)).data.accessToken;
        sesion = performance.now();
      };
      while (quedan) {
        // El token de acceso dura 15 minutos y el lote completo tarda más. El login tiene su propio límite.
        if (performance.now() - sesion > 480_000) await renovar();
        t = performance.now();
        const sig = await req(S, 'GET', ruta + '/plan');
        const msP = ms(performance.now() - t);
        assert.equal(sig.status, 200, 'validar el bloque ' + (bloques.length + 1));
        assert.equal(sig.data.totales.errores, 0);
        const final = sig.data.restantes === 0;
        t = performance.now();
        const r = await req(S, 'POST', ruta + '/aplicar', {
          ...body, clave: randomUUID(), planHuella: sig.data.huella, modo: final ? 'ATOMICO' : 'PARCIAL',
        });
        const msA = ms(performance.now() - t);
        assert.equal(r.status, 200, 'aplicar el bloque ' + (bloques.length + 1));
        assert.equal(r.data.aplicados, sig.data.totales.filas);
        assert.equal(r.data.pendientes, quedan - sig.data.totales.filas);
        quedan = r.data.pendientes;
        const b = { bloque: bloques.length + 1, msPlan: msP, msAplicar: msA, filas: r.data.aplicados, ...memoria() };
        bloques.push(b);
        console.log('  bloque', JSON.stringify(b));
      }
      if (performance.now() - sesion > 480_000) await renovar();
      const lote = await req(S, 'GET', ruta);
      assert.equal(lote.data.estado, 'APLICADO');
      assert.equal(lote.data.items.filter(i => i.estado === 'APLICADO').length, P.filas);
      informe.importacion.bloques = bloques;
      informe.importacion.totalSeg = +(bloques.reduce((n, b) => n + b.msPlan + b.msAplicar, 0) / 1000).toFixed(1);
      console.log('✔ Lote completo en', bloques.length, 'bloques', informe.importacion.totalSeg, 's', JSON.stringify(memoria()));
    }
    if (escala === 'chico' && restantes && !pendientes) {
      const ultimo = await req(S, 'GET', ruta + '/plan');
      assert.equal(ultimo.status, 200);
      assert.notEqual(ultimo.data.huella, huella);
      assert.equal(ultimo.data.totales.filas, restantes);
      assert.equal(ultimo.data.restantes, 0);
      const previas = new Set(plan.data.filas.map(f => f.id));
      assert.ok(ultimo.data.filas.every(f => !previas.has(f.id)));
      const fin = await req(S, 'POST', ruta + '/aplicar', {
        ...body, modo: 'ATOMICO', clave: randomUUID(), planHuella: ultimo.data.huella,
      });
      assert.equal(fin.status, 200, 'confirmar el último bloque');
      assert.equal(fin.data.aplicados, restantes);
      assert.equal(fin.data.pendientes, 0);
      assert.equal(fin.data.lote.estado, 'APLICADO');
      assert.equal(fin.data.lote.items.filter(i => i.estado === 'APLICADO').length, P.filas);
      console.log('✔ Lote completo en dos confirmaciones', P.filas);
    }
  } finally {
    api.kill('SIGTERM');
  }

  // ── 3. Planes de consulta ──
  const explicar = async (nombre, sql) => {
    const filas = await db.$queryRawUnsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`);
    const plan = filas[0]['QUERY PLAN'][0];
    const nodos = [];
    (function rec(n) { nodos.push(`${n['Node Type']}${n['Index Name'] ? ' ' + n['Index Name'] : ''}${n['Relation Name'] && !n['Index Name'] ? ' ' + n['Relation Name'] : ''}`); for (const h of n.Plans ?? []) rec(h); })(plan.Plan);
    informe.explain[nombre] = { ms: +plan['Execution Time'].toFixed(2), nodos: [...new Set(nodos)].slice(0, 8) };
    console.log(`  EXPLAIN ${nombre}: ${informe.explain[nombre].ms} ms · ${informe.explain[nombre].nodos.join(' > ')}`);
  };
  const i = String(inst).replace(/'/g, '');
  await explicar('docentes página por apellido', `SELECT id, apellido FROM docentes WHERE institucion_id = '${i}' ORDER BY apellido, nombre, id LIMIT 50 OFFSET 100`);
  await explicar('docentes ILIKE', `SELECT id FROM docentes WHERE institucion_id = '${i}' AND (apellido ILIKE '%perfil001%' OR nombre ILIKE '%perfil001%' OR dni LIKE '%perfil001%' OR legajo ILIKE '%perfil001%') LIMIT 25`);
  await explicar('licencias por institución y estado', `SELECT id FROM solicitudes_licencias WHERE institucion_id = '${i}' AND estado = 'AUTORIZADA' ORDER BY fecha_solicitud DESC, id LIMIT 25`);
  await explicar('licencias por período', `SELECT id FROM solicitudes_licencias WHERE institucion_id = '${i}' AND fecha_desde <= date '2026-03-31' AND fecha_hasta >= date '2026-03-01'`);
  await explicar('asistencias de un día', `SELECT id FROM asistencias WHERE institucion_id = '${i}' AND fecha = date '2026-03-10'`);
  await explicar('asistencias de un mes por designación', `SELECT a.id FROM asistencias a JOIN designaciones d ON d.id = a.designacion_id WHERE d.docente_id = (SELECT id FROM docentes WHERE legajo = 'PERFIL-7' AND institucion_id = '${i}') AND a.fecha BETWEEN date '2026-03-01' AND date '2026-03-31'`);

  informe.entorno = { node: process.versions.node, cpus: cpus().length, modeloCpu: cpus()[0]?.model, memoriaGB: +(totalmem() / 2 ** 30).toFixed(1), postgres: (await db.$queryRaw`SHOW server_version`)[0].server_version };
  console.log('INFORME ' + JSON.stringify(informe));
  const inesperados = informe.escenarios.filter((e) => e.errores > 0);
  assert.deepEqual(inesperados.map((e) => e.nombre), [], 'errores HTTP bajo carga');
  console.log(`✔ perfil ${escala}: ${informe.escenarios.length} escenarios sin errores HTTP`);
}
try { await ejecutarPerfil(); } finally {
  await db.$disconnect();
}
