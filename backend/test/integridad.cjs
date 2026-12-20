// Solo en PostgreSQL 16 efímero con migraciones y seed de demostración.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {PrismaClient} = require('@prisma/client');
const {CargosService} = require('../dist/modules/cargos/cargos.service');
const {AuditoriaService} = require('../dist/modules/auditoria/auditoria.service');
const {AsistenciasService} = require('../dist/modules/asistencias/asistencias.service');
const {DocumentosService} = require('../dist/modules/secretaria/documentos/documentos.service');
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,'127.0.0.1');
assert.match(url.pathname,/^\/spec001_test_\d+$/);
assert.equal(process.env.NODE_ENV,'test');
const db=new PrismaClient(), otra=new PrismaClient();
const fecha=s=>new Date(s+'T00:00:00Z');
const servicio=prisma=>new CargosService(prisma,new AuditoriaService(prisma),{cancelarPorCese:async()=>[]});
const soloUna=async promesas=>{
  const resultados=await Promise.allSettled(promesas);
  assert.equal(resultados.filter(x=>x.status==='fulfilled').length,1);
};
async function ejecutar(){
 await require('./destino.cjs')(db);
 const svc=servicio(db);
 const docente=await db.docente.findFirstOrThrow();
 const docenteId=docente.id, institucionId=docente.institucionId;
 const usuario=await db.usuario.findFirstOrThrow({where:{institucionId}});
 const actor={usuarioId:usuario.id,institucionId,permisos:['cargos.gestionar','docentes.ver','historia.acreditar'],roles:[{codigo:'ADMIN'}]};
 const cargo=await db.cargo.findFirstOrThrow({where:{institucionId,tipo:'HORAS_CATEDRA'}});
 const alta=(horasCatedra,fechaDesde,fechaHasta)=>({cargoId:cargo.id,docenteId,horasCatedra,fechaDesde,fechaHasta,situacionRevista:'TITULAR'});
 const crear=(...args)=>svc.crearDesignacion(actor,alta(...args));
 const periodo=(alta,baja,horas=20)=>({alta,baja,horas,revista:'TITULAR'});
 const d=await crear(20,'1996-02-29');
 await svc.darDeBaja(actor,d.id,'1996-04-01','Cese de prueba');
 const asistencia=new AsistenciasService(db,new AuditoriaService(db));
 assert((await asistencia.planilla(actor,'1996-03-01')).filas.some(f=>f.id===d.id));
 assert(!(await asistencia.planilla(actor,'1996-04-02')).filas.some(f=>f.id===d.id));
 await assert.rejects(svc.agregarPeriodo(actor,d.id,periodo('1996-04-02','1996-04-01')),e=>e.status===400);
 const directo=(cx,a,b)=>cx.periodoDesignacion.create({data:{designacionId:d.id,alta:fecha(a),baja:fecha(b),revista:'TITULAR',horas:10,actorId:actor.usuarioId}});
 await assert.rejects(directo(db,'1996-04-02','1996-04-01'));
 await assert.rejects(directo(db,'1996-04-01','1996-04-02'));
 const p=await svc.agregarPeriodo(actor,d.id,periodo('1996-04-02','1996-05-01'));
 await soloUna([directo(db,'1996-06-01','1996-07-01'),directo(otra,'1996-06-02','1996-07-02')]);
 const doc=new DocumentosService(db);
 await doc.constancia(actor,docenteId,{corte:'1996-04-15',vistaPrevia:true});
 assert.equal(await db.constanciaEmitida.count(),0);
 const pdf=await doc.constancia(actor,docenteId,{corte:'1996-04-15'});
 const original=await db.constanciaEmitida.findFirstOrThrow();
 assert.equal(original.sha256,require('crypto').createHash('sha256').update(pdf.buffer).digest('hex'));
 await svc.agregarPeriodo(actor,d.id,{...periodo('1996-04-02','1996-04-30',11),motivoCambio:'Corrección probada',revista:'INTERINO'},p.id);
 const revision=await db.revisionPeriodo.findFirstOrThrow({where:{periodoId:p.id}});
 assert.equal(revision.anterior.horas,20);
 await assert.rejects(db.revisionPeriodo.delete({where:{id:revision.id}}));
 await assert.rejects(db.periodoDesignacion.delete({where:{id:p.id}}));
 await assert.rejects(db.constanciaEmitida.update({where:{id:original.id},data:{plantilla:'otro'}}));
 await doc.constancia(actor,docenteId,{corte:'1996-04-15'});
 assert.equal(await db.constanciaEmitida.count(),2);
 const versiones=await doc.compararConstancias(actor,docenteId,'1996-04-15',1);
 assert.equal(versiones.find(x=>x.id===original.id).modificados,1);
 assert.equal(versiones.find(x=>x.id!==original.id).modificados,0);
 assert.deepEqual(await db.constanciaEmitida.findUnique({where:{id:original.id}}),original);
 console.log('T01–05 T10 T12 OK');
 const total=async(desde,hasta)=> (await svc.cargaDocente(actor,docenteId,desde,hasta)).maximo;
 await crear(20,'1997-01-01','1997-12-31');
 await crear(12,'1997-02-01','1997-02-28');
 assert.equal(await total('1997-01-01','1997-12-31'),32);
 const exceso=await crear(13,'1997-03-01','1997-03-31');
 assert(exceso.avisos.length);
 assert.equal(await total('1997-03-01'),33);
 assert.equal(await total('1997-04-01'),20);
 const actual=await total('2026-12-19');
 await crear(7,'2099-01-01');
 assert.equal(await total('2026-12-19'),actual);
 await db.reglaCarga.create({data:{institucionId,desde:fecha('1998-01-01'),hasta:fecha('1998-12-31'),bloquear:true}});
 const n=await db.designacion.count();
 await soloUna([svc,servicio(otra)].map(s=>s.crearDesignacion(actor,alta(20,'1998-01-01','1998-12-31'))));
 assert.equal(await db.designacion.count(),n+1);
 assert.equal(await total('1998-01-01'),20);
 const ex={desde:'1998-03-01',hasta:'1998-03-31',motivo:'Excepción sintética'};
 await assert.rejects(svc.excepcion({...actor,roles:[{codigo:'DIRECTIVO'}]},docenteId,ex),e=>e.status===403);
 await assert.rejects(svc.excepcion(actor,docenteId,{...ex,motivo:' '}),e=>e.status===400);
 await svc.excepcion(actor,docenteId,ex);
 await svc.excepcion({...actor,roles:[{codigo:'DIRECTIVO'}],permisos:['carga.excepcion']},docenteId,
   {...ex,desde:'1998-06-01',hasta:'1998-06-30'});
 await assert.rejects(crear(13,ex.desde,'1998-04-01'));
 await crear(13,ex.desde,ex.hasta);
 assert.equal(await total(ex.desde),33);
 console.log('T06–09 OK');
 const externa=await db.institucion.create({data:{nombre:'Otra',codigo:randomUUID().slice(0,6),tipoGestion:'PUBLICA'}});
 const ajeno={...actor,institucionId:externa.id};
 await assert.rejects(svc.agregarPeriodo(ajeno,d.id,periodo('1999-01-01',null)),e=>e.status===404);
 await assert.rejects(doc.constancia(ajeno,docenteId,{}),e=>e.status===404);
 const sede=await db.sede.create({data:{institucionId,nombre:'Sede T11'}});
 const carrera=await db.carrera.create({data:{institucionId,sigla:'T11',nombre:'Carrera T11'}});
 const espacio=await db.espacioCurricular.findFirstOrThrow({where:{institucionId}});
 const cursos=await db.curso.findMany({where:{institucionId},take:2});
 const externaSede=await db.sede.create({data:{institucionId:externa.id,nombre:'Ajena'}});
 for (const version of ['v1','v2']){
   const plan=await db.planEstudio.create({data:{carreraId:carrera.id,version,desde:fecha('1996-01-01')}});
   const u=await db.planUnidadCurricular.create({data:{planId:plan.id,espacioId:espacio.id}});
   const oferta=(curso,sedeId)=>db.ofertaAcademica.create({data:{unidadId:u.id,sedeId,cursoId:curso.id}});
   for(const curso of cursos) {
     const ofertada=await oferta(curso,sede.id);
     if(version==='v1' && curso===cursos[0]){
       await svc.crearDesignacion(actor,{...alta(4,'1999-01-01','1999-11-30'),ofertaId:ofertada.id,
         cursoId:curso.id,sedeId:sede.id,espacioCurricularId:espacio.id});
     }
   }
   await assert.rejects(oferta(cursos[0],externaSede.id));
   await assert.rejects(db.planEstudio.update({where:{id:plan.id},data:{version:'otra'}}));
 }
 assert.equal(await db.ofertaAcademica.count(),4);
 const vinculo=await db.periodoDesignacion.findFirstOrThrow({where:{ofertaId:{not:null}},include:{oferta:{include:{unidad:{include:{plan:true}}}}}});
 assert.equal(vinculo.oferta.unidad.plan.version,'v1');
 console.log('T11 T13 OK');
}
ejecutar().catch(e=>{console.error(e.name,e.code,e.stack?.match(/integridad.cjs:\d+/)?.[0]);process.exitCode=1}).finally(()=>Promise.all([db.$disconnect(),otra.$disconnect()]));

