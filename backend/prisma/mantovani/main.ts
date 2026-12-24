import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { PrismaService } from '../../src/prisma/prisma.service';
import { datos, destino, inventario, servicios, unidad, verificar, Tx } from './base';
import { estructura } from './estructura';
import { asistencia, importar, licencias, previas } from './operaciones';

const esperado = {
  Institucion:1, Sede:1, Carrera:5, PlanEstudio:5, EspacioCurricular:5, PlanUnidadCurricular:5,
  OfertaAcademica:10, Curso:6, Docente:12, Cargo:5, Designacion:14, PeriodoDesignacion:16,
  Horario:16, EdicionHorario:16, Feriado:2, Asistencia:85, CambioAsistencia:85,
  ReglaCarga:1, Usuario:4, Rol:4, SolicitudLicencia:2, MovimientoSaldoLicencia:0,
  SaldoLicencia:0, DocumentoEmitido:0, ConstanciaEmitida:0, Archivo:0, CierreMensual:0,
  ImportacionLote:1, ImportacionItem:3, ImportacionAplicacion:1, ArticuloIL:0, ReglaVariante:0,
};
const accion = 'DEMO_MANTOVANI_V1';
let paso = 'destino';

async function comprobar(tx:Tx) {
  const estado = await inventario(tx);
  for (const [k,n] of Object.entries(esperado)) {
    assert(estado.cantidades[k]===n,'Conteo inesperado de '+k+' ('+estado.cantidades[k]+')');
  }
  const inst = await tx.institucion.findFirstOrThrow();
  assert(inst.codigo==='MANTODEMO' && inst.cue===datos.instituciones[0].cue);
  const marca = await tx.auditoria.findFirstOrThrow({where:{accion,institucionId:inst.id}});
  assert(marca.entidadId===estado.huella,'La demo cambió. No se modifica ni se vuelve a sembrar.');
  return estado;
}

async function cargar(db:PrismaService) {
  const pdf = await db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(1449,220107700)`;
    paso = 'verificación inicial';
    if (await tx.institucion.count()) {
      await comprobar(tx);
      return;
    }
    const {prisma,iniciarEnsayos} = unidad(tx);
    const app = await servicios(prisma);
    try {
      paso = 'estructura y personal';
      const ref = await estructura(prisma,app);
      iniciarEnsayos();
      paso = 'asistencias';
      await asistencia(prisma,app,ref);
      paso = 'borradores';
      await licencias(prisma,app,ref);
      paso = 'preflight y vistas previas';
      const pdf = await previas(app,ref);
      paso = 'staging y plan';
      await importar(prisma,app,ref);
      paso = 'inventario';
      const {huella} = await inventario(tx);
      await tx.auditoria.create({data:{accion,entidad:'demo',entidadId:huella,
        institucionId:ref.admin.institucionId,usuarioId:ref.admin.usuarioId}});
      await comprobar(tx);
      return pdf;
    } finally {
      await app.close();
    }
  },{timeout:180000});
  if (pdf) for (const [nombre,buffer] of pdf) writeFileSync(nombre+'-NO-OFICIAL.pdf',buffer,{flag:'wx',mode:0o600});
  const {cantidades,huella} = await comprobar(db);
  console.log(pdf?'Carga confirmada':'Reintento sin escrituras',huella.slice(0,16),'Auditorías',cantidades.Auditoria);
  return {cantidades,huella};
}

async function main() {
  const prueba = process.argv[2]==='probar';
  const persistente = process.argv[2]==='persistente';
  assert(prueba || persistente || process.argv[2]==='cargar');
  const nombre = destino(prueba,persistente);
  const db = new PrismaService();
  try {
    await verificar(db,nombre);
    if (persistente && await db.auditoria.count({where:{accion:'DEMO_MANTOVANI_008'}})) {
      const inst = await db.institucion.findFirstOrThrow({where:{codigo:'MANTODEMO'}});
      assert(await db.regimenLicencia.count({where:{institucionId:inst.id,codigo:'DEMO-008'}})===1);
      console.log('Demo ya sembrada. Se conservan los cambios del operador.');
      return;
    }
    if (prueba) {
      paso = 'restauración';
      await comprobar(db);
      const { probar } = await import('./pruebas');
      await probar(db);
    } else {
      const primera = await cargar(db);
      const segunda = await cargar(db);
      assert.deepEqual(segunda,primera);
      if (persistente) {
        paso = 'circuito de práctica';
        const { jornada } = await import('./jornada');
        await db.$transaction(async tx=>{
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(1449,220107700)`;
          await comprobar(tx);
          const {prisma} = unidad(tx);
          const app = await servicios(prisma);
          try { await jornada(prisma,app); } finally { await app.close(); }
        },{timeout:60000});
      }
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch(e=>{
  const linea = String(e.stack).split('\n').find(s=>s.includes('/mantovani/') && s.includes('.ts:'));
  const motivo = String(e.message).split('\n').at(-1) ?? '';
  console.error('Error en',paso,e.code??e.name,linea?.trim(),
    /postgresql:|password|@|clave|token/i.test(motivo)?'':motivo.slice(0,180));
  process.exitCode=1;
});
