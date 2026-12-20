const assert=require('node:assert/strict');
const {PrismaClient}=require('@prisma/client');
const {AuditoriaService}=require('../dist/modules/auditoria/auditoria.service');
const {ConciliacionService}=require('../dist/modules/cargos/conciliacion.service');
const {CargosService}=require('../dist/modules/cargos/cargos.service');
const {DocumentosService}=require('../dist/modules/secretaria/documentos/documentos.service');
const {SolicitudesService}=require('../dist/modules/licencias/solicitudes.service');
const {proyectar}=require('../dist/modules/cargos/tramos');
const {dependencias}=require('../dist/modules/cargos/incidencias');
const {guardarPeriodo,bloquearDocente}=require('../dist/modules/cargos/vigencia');
const db=new PrismaClient(),otra=new PrismaClient();
const rechaza=(promesa,status)=>assert.rejects(promesa,e=>e.status===status);
const fecha=x=>new Date(x+'T00:00:00Z');
async function ejecutar(){
  await require('./destino.cjs')(db);
  const docente=await db.docente.findFirstOrThrow();
  const docenteId=docente.id,institucionId=docente.institucionId;
  const actores=(await db.usuario.findMany({where:{institucionId},take:3})).map(u=>({
    usuarioId:u.id,institucionId,permisos:['docentes.gestionar','docentes.ver','cargos.gestionar','historia.acreditar','reportes.ver'],roles:[]
  }));
  const [a,b,c]=actores;
  const audit=new AuditoriaService(db);
  const cargos=new CargosService(db,audit);
  const doc=new DocumentosService(db);
  const cargo=await db.cargo.findFirstOrThrow({where:{institucionId,tipo:'HORAS_CATEDRA'}});
  const crear=(desde,hasta,horas=12)=>cargos.crearDesignacion(a,{cargoId:cargo.id,docenteId,fechaDesde:desde,fechaHasta:hasta,
    situacionRevista:'INTERINO',horasCatedra:horas});
  const tipo=await db.tipoLicencia.findFirstOrThrow({where:{documentacionRequerida:{isEmpty:true}}}); // SPEC-003 L08: aprobar exige la documentación obligatoria
  const solicitud=(numero,ids)=>db.solicitudLicencia.create({data:{numero,docenteId,institucionId,solicitanteId:a.usuarioId,
    tipoLicenciaId:tipo.id,fechaDesde:fecha('1995-03-10'),fechaHasta:fecha('1995-03-20'),diasComputados:11,
    estado:'EN_REVISION',ampliaciones:[],designaciones:{create:ids.map(designacionId=>({designacionId}))}}});
  const aprobar=(cx,s)=>cx.$transaction(tx=>new SolicitudesService(cx,new AuditoriaService(cx)).cambiarEstado(tx,b,s,'AUTORIZADA'));
  const d=await crear('1995-03-01','1995-03-15');
  const otro=await crear('1995-03-01','1995-03-31',2);
  const s=await solicitud('B01',[d.id,otro.id]);
  await rechaza(aprobar(db,s),409);
  assert.equal(await db.coberturaAprobada.count(),0);
  await cargos.agregarPeriodo(a,d.id,{alta:'1995-03-16',baja:'1995-03-31',revista:'TITULAR',horas:18});
  const filas=await proyectar(db,s);
  assert.equal(filas.length,2);
  assert.deepEqual(filas.find(f=>f.designacionId===d.id).tramos.map(t=>t.dias),[6,5]);
  assert(filas.every(f=>f.completa && f.tramos.reduce((n,t)=>n+t.dias,0)===11));
  assert.equal((await db.solicitudLicencia.findUniqueOrThrow({where:{id:s.id}})).diasComputados,11);
  await rechaza(doc.planillaMensual(a,1995,3),409);
  const mes=await doc.tramosMensuales(a,1995,3,1);
  assert(mes.find(f=>f.designacionId===d.id).advertencia);
  await rechaza(aprobar(db,s),409);
  const licencias=new SolicitudesService(db,audit);
  const revisor={...a,permisos:[...a.permisos,'licencias.revisar']};
  await licencias.anular(revisor,s.id,'Revisión del intervalo',s.version);
  await rechaza(licencias.anular(revisor,s.id,'Repetida',s.version),403);
  assert.equal(await db.historialEstado.count({where:{solicitudId:s.id,estadoNuevo:'ANULADA'}}),1);
  assert.equal(await db.notificacion.count({where:{entidadId:s.id}}),0);
  console.log('B01 B06 B07 B11 OK');
  const p=await db.periodoDesignacion.findFirstOrThrow({where:{designacionId:otro.id}});
  const s2=await solicitud('B08',[otro.id]);
  // Forzar que la autorización espere detrás del escritor de vigencia.
  let avisar;
  const tomado=new Promise(resolve=>{avisar=resolve});
  const escritor=db.$transaction(async tx=>{
    await bloquearDocente(tx,a,docenteId);
    avisar();
    await tx.$executeRaw`SELECT pg_sleep(0.2)`;
    return guardarPeriodo(tx,audit,a,otro,{alta:p.alta,baja:p.baja,revista:p.revista,horas:3},p,'Cambio concurrente');
  });
  await tomado;
  const [,aprobada]=await Promise.all([escritor,aprobar(otra,s2)]);
  const decision=()=>db.coberturaAprobada.findUniqueOrThrow({where:{solicitudId:s2.id}});
  const original=await decision();
  assert.equal(original.datos[0].tramos[0].horas,3);
  await assert.rejects(db.coberturaAprobada.delete({where:{solicitudId:s2.id}}));
  const dto={alta:'1995-03-01',baja:'1995-03-18',revista:'INTERINO',horas:3,motivoCambio:'Recorte retroactivo'};
  await cargos.agregarPeriodo(a,otro.id,dto,p.id);
  await rechaza(cargos.agregarPeriodo(a,otro.id,dto,p.id),409);
  await db.$transaction(tx=>dependencias(tx,a,p.id));
  assert.equal(await db.incidencia.count({where:{solicitudId:s2.id}}),1);
  assert.equal(await db.notificacion.count({where:{entidadId:s2.id}}),1);
  assert.deepEqual(await decision(),original);
  assert.deepEqual(await db.solicitudLicencia.findUnique({where:{id:s2.id}}),aprobada);
  assert.equal((await proyectar(db,s2))[0].completa,false);
  console.log('B08 B09 B28 OK');

  const casos=new ConciliacionService(db,audit);
  const n=await db.incidencia.count();
  const vista=await casos.diagnostico(a);
  assert.equal(await db.incidencia.count(),n);
  await casos.diagnostico(a,true);
  await casos.diagnostico(a,true);
  assert.equal(await db.incidencia.count(),n+vista.pendientes.length);
  const caso=await db.incidencia.findFirstOrThrow({where:{periodoId:p.id,clase:'INSTRUMENTO'}});
  const sinPermiso={...b,permisos:['docentes.gestionar']};
  const propuesta={...dto,dispAlta:'ACTO-01'};
  const revisar={version:1,accion:'REVISAR',motivo:'Revisión',propuesta};
  await rechaza(casos.decidir({...a,institucionId:'otra'},caso.id,revisar),404);
  await rechaza(casos.decidir({...a,permisos:[]},caso.id,revisar),403);
  await casos.decidir(a,caso.id,revisar);
  const resolver={version:2,accion:'RESOLVER',motivo:'Acreditada',evidencia:'Libro de prueba'};
  await rechaza(casos.decidir(sinPermiso,caso.id,resolver),403);
  await rechaza(casos.decidir(b,caso.id,{...resolver,evidencia:''}),400);
  await db.institucion.update({where:{id:institucionId},data:{dobleRevision:true}});
  await rechaza(casos.decidir(a,caso.id,resolver),403);
  const falla=new ConciliacionService(db,{registrar:async()=>{throw new Error('falla sintética')}});
  await assert.rejects(falla.decidir(b,caso.id,resolver),/falla sintética/);
  const actual=()=>db.incidencia.findUniqueOrThrow({where:{id:caso.id}});
  assert.equal((await actual()).version,2);
  assert.equal((await db.periodoDesignacion.findUniqueOrThrow({where:{id:p.id}})).dispAlta,null);
  const concurrente=new ConciliacionService(otra,new AuditoriaService(otra));
  const resultados=await Promise.allSettled([casos.decidir(b,caso.id,resolver),concurrente.decidir(c,caso.id,resolver)]);
  assert.equal(resultados.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(resultados.find(r=>r.status==='rejected').reason.status,409);
  assert.equal((await actual()).estado,'RESUELTA');
  await rechaza(casos.decidir(b,caso.id,resolver),409);
  const reabrir={accion:'REABRIR',version:3,motivo:'Nueva evidencia'};
  await rechaza(casos.decidir(sinPermiso,caso.id,reabrir),403);
  await casos.decidir(b,caso.id,reabrir);
  assert.equal((await actual()).estado,'PENDIENTE');
  assert.equal(await db.cambioIncidencia.count({where:{incidenciaId:caso.id}}),4);
  await assert.rejects(db.cambioIncidencia.deleteMany({where:{incidenciaId:caso.id}}));
  console.log('B14 B15 B16 B17 OK');
}
ejecutar().catch(e=>{
  console.error(e.name,e.code,e.status,e.stack?.match(/integridad001b.cjs:\d+/)?.[0]);
  process.exitCode=1;
}).finally(()=>Promise.all([db.$disconnect(),otra.$disconnect()]));
