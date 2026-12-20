// Sobre la actualización sintética de migracion-001.sh, sin catálogos reales.
const assert=require('node:assert/strict');
const {PrismaClient}=require('@prisma/client');
const {AuditoriaService}=require('../dist/modules/auditoria/auditoria.service');
const {ConciliacionService}=require('../dist/modules/cargos/conciliacion.service');
const {segmentar}=require('../dist/modules/cargos/tramos');
const db=new PrismaClient();
async function comprobar(){
  await require('./destino.cjs')(db);
  const casos=new ConciliacionService(db,new AuditoriaService(db));
  const a={institucionId:'i',usuarioId:'u',permisos:['docentes.gestionar','cargos.gestionar','historia.acreditar']};
  const original=await db.periodoDesignacion.findFirstOrThrow({where:{designacionId:'d'}});
  const id=original.id;
  assert.equal(segmentar(original.alta,original.alta,[original])[0].pendiente,'SIN_ACREDITAR');
  const sobrescribir=()=>db.periodoDesignacion.update({where:{id},data:{contexto:{cargo:'Sin prueba'},actorId:'u',motivoCambio:'Prueba'}});
  await assert.rejects(sobrescribir());
  await casos.diagnostico(a,true);
  const caso=await db.incidencia.findFirstOrThrow({where:{periodoId:id,clase:'LEGADO'}});
  const propuesta={alta:'2020-01-01',revista:'TITULAR',horas:20,dispAlta:'F-01'};
  const revisar={accion:'REVISAR',motivo:'Verificación',propuesta};
  const resolver={accion:'RESOLVER',motivo:'Datos confirmados',evidencia:'Libro sintético'};
  await casos.decidir(a,caso.id,{...revisar,version:1});
  await assert.rejects(casos.decidir(a,caso.id,{...resolver,version:2}),e=>e.status===400);
  await casos.decidir(a,caso.id,{...revisar,version:2,propuesta:{...propuesta,cargoAcreditado:'Cargo documentado'}});
  await casos.decidir(a,caso.id,{...resolver,version:3});
  const actual=await db.periodoDesignacion.findUniqueOrThrow({where:{id}});
  assert.equal(actual.revision,2);
  assert.equal(segmentar(actual.alta,actual.alta,[actual])[0].cargo,'Cargo documentado');
  assert.deepEqual((await db.revisionPeriodo.findFirstOrThrow({where:{periodoId:id}})).anterior.contexto,original.contexto);
  await assert.rejects(sobrescribir());
  assert.equal((await db.constanciaEmitida.findUniqueOrThrow({where:{id:'doc'}})).sha256,'a'.repeat(64));
  console.log('Acreditación de legado, revisión anterior y constancia OK');
}
comprobar().catch(e=>{
  console.error(e.name,e.code,e.status,e.stack?.match(/legado001b.cjs:\d+/)?.[0]);
  process.exitCode=1;
}).finally(()=>db.$disconnect());
