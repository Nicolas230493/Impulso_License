// SPEC-003 · Licencias, saldos y cierres mensuales. Datos 100 % sintéticos en una institución propia de la prueba:
// las reglas son inventadas para la prueba (no son normativa) y los meses usados ya terminaron.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {PrismaClient}=require('@prisma/client');
const {AppModule}=require('../dist/app.module');
const {PrismaService}=require('../dist/prisma/prisma.service');
const {SolicitudesService}=require('../dist/modules/licencias/solicitudes.service');
const {CircuitoService}=require('../dist/modules/licencias/circuito.service');
const {CierresService,huella}=require('../dist/modules/cierres/cierres.service');
const {CargosService}=require('../dist/modules/cargos/cargos.service');
const {AsistenciasService}=require('../dist/modules/asistencias/asistencias.service');
const {NomencladorService}=require('../dist/modules/nomenclador/nomenclador.service');
const {ReglasLicenciaService}=require('../dist/modules/nomenclador/reglas-licencia.service');
const {AuditoriaService}=require('../dist/modules/auditoria/auditoria.service');
const {guardarEvento}=require('../dist/modules/asistencias/calendario');
const {libroDeSaldos}=require('../dist/modules/licencias/saldos');
const {parsearRegla}=require('../dist/modules/nomenclador/regla.schema');
const {P}=require('../dist/common/permisos');
const es409=e=>e?.status===409||/MES_CERRADO/.test(e?.message??'');
// Rechazo por una protección real de la base (nunca por un nombre de tabla inexistente).
const protegida=(p,patron=/protegida|versionada|Transición|MES_CERRADO|saldo|23514/i)=>assert.rejects(p,e=>!/does not exist/.test(e.message)&&patron.test(e.message));
const rechaza=(p,status)=>assert.rejects(p,e=>e.status===status||(status===409&&es409(e)));
const dia=x=>new Date(x+'T00:00:00Z');
const neto=async(db,solicitudId)=>(await db.movimientoSaldoLicencia.aggregate({where:{solicitudId},_sum:{dias:true}}))._sum.dias??0;
const regla=(extra={})=>({nota:'Regla sintética de prueba SPEC-003',tope:60,origen:'SOLICITUD',unidad:'CORRIDOS',revista:['TITULAR'],sensible:false,
  autoridad:'DIRECTOR',reservada:false,dictamenRM:false,excluyeCon:[],planillaIL:'IL1',requisitos:{antiguedad:[],informativos:[]},
  periodoTope:'ANIO_CALENDARIO',ampliaciones:[],alExcederTope:'NINGUNA',alcanceCargos:'TODOS',documentacion:[],subsisteAlCese:false,
  acumulaDiscontinuos:false,computaInasistencia:true,...extra});

async function prueba(){
  const app=await NestFactory.createApplicationContext(AppModule,{logger:false});
  const db=app.get(PrismaService);
  await require('./destino.cjs')(db);
  try{ await (process.argv.includes('--upgrade')?actualizacion(app,db):casos(app,db)); } finally { await app.close(); }
}

// C10: actualización desde SPEC-002 con licencias heredadas (legado003.sql). Sin cierres ficticios ni saldos inventados.
async function actualizacion(app,db){
  const sol=app.get(SolicitudesService),cierres=app.get(CierresService);
  const id=n=>'fe000000-0000-4000-8000-00000000000'+n;
  assert.equal(await db.cierreMensual.count(),0);
  const mov=await db.movimientoSaldoLicencia.findMany({where:{solicitudId:{in:[1,2,3,4].map(id)}}});
  assert.deepEqual(mov.map(m=>[m.solicitudId,m.tipo,m.dias,m.clave,m.actorId]),[[id(1),'MIGRACION',3,'migracion:'+id(1),'migracion-003']]);
  const casos=await db.incidencia.findMany({where:{clase:'SALDO_SIN_ACREDITAR'}});
  assert.deepEqual(casos.map(c=>[c.solicitudId,c.estado]),[[id(2),'PENDIENTE']]);
  assert.equal(await db.solicitudDesignacion.count({where:{solicitudId:{in:[1,2,3,4].map(id)},reglaId:{not:null}}}),0);
  // Un mes sin fila es ABIERTO: el período heredado puede cerrarse explícitamente, nunca quedó cerrado por la migración.
  const s=await db.solicitudLicencia.findUniqueOrThrow({where:{id:id(1)}});
  const u=await db.usuario.findFirstOrThrow({where:{institucionId:s.institucionId}});
  const a={institucionId:s.institucionId,usuarioId:u.id,docenteId:null,email:u.email,permisos:Object.values(P),roles:[]};
  assert.equal((await cierres.listar(a,2026))[3].estado,'ABIERTO');
  // El libro continúa desde el saldo migrado: anular revierte exactamente lo migrado.
  await db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:id(1)}}),'ANULADA','Anulación posterior a la actualización'));
  assert.equal(await neto(db,id(1)),0);
  assert.deepEqual((await libroDeSaldos(db,a,s.docenteId)).movimientos.map(m=>[m.tipo,m.dias]),[['MIGRACION',3],['REVERSION',-3]]);
  // El dato ambiguo bloquea decisiones definitivas hasta resolver el caso (no se inventa el saldo).
  const ambigua=()=>db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:id(2)}}),'ANULADA','Intento'));
  await assert.rejects(ambigua(),e=>e.status===409);
  assert.equal(await db.solicitudLicencia.count({where:{id:id(2),estado:'AUTORIZADA'}}),1);
  console.log('C10 actualización OK');
}

async function casos(app,db){
  const sol=app.get(SolicitudesService),circ=app.get(CircuitoService),cierres=app.get(CierresService);
  const cargos=app.get(CargosService),asis=app.get(AsistenciasService),nom=app.get(NomencladorService),reglas=app.get(ReglasLicenciaService);
  const audit=app.get(AuditoriaService);
  // ── Institución sintética: sin horarios heredados del seed, cada mes puede cerrarse.
  const sufijo=randomUUID().slice(0,6).toUpperCase();
  const inst=await db.institucion.create({data:{nombre:'Instituto sintético '+sufijo,codigo:'S3'+sufijo,tipoGestion:'PUBLICA'}});
  const usuario=await db.usuario.create({data:{institucionId:inst.id,email:`spec003-${sufijo.toLowerCase()}@prueba.invalid`,passwordHash:'x',nombre:'Prueba',apellido:'Sintética'}});
  const a={institucionId:inst.id,usuarioId:usuario.id,docenteId:null,email:usuario.email,permisos:Object.values(P),roles:[]};
  const sec={...a,permisos:[P.CIERRES_VER,P.CIERRES_CERRAR]},dir={...a,permisos:[P.CIERRES_VER,P.CIERRES_REABRIR]};
  const otro=await db.usuario.findFirstOrThrow({where:{institucionId:{not:inst.id}}});
  const ajeno={...a,institucionId:otro.institucionId,usuarioId:otro.id};
  const sede=await db.sede.create({data:{institucionId:inst.id,nombre:'Sede única',principal:true}});
  const cargo=await db.cargo.create({data:{institucionId:inst.id,codigo:'C1',nombre:'Cargo sintético',tipo:'CARGO'}});
  const docente=(legajo)=>db.docente.create({data:{institucionId:inst.id,legajo,dni:'9'+sufijo.replace(/\D/g,'1')+legajo,apellido:'Docente '+legajo,nombre:'Sintético',fechaIngreso:dia('2015-03-01')}});
  const [d1,d2]=[await docente('1'),await docente('2')];
  const regimen=await db.regimenLicencia.create({data:{institucionId:inst.id,codigo:'SINT',nombre:'Régimen sintético',tipoGestion:'PUBLICA',vigenteDesde:dia('2020-01-01')}});
  const motivo=async(codigo,def,docs=[])=>{
    parsearRegla(def);
    const m=await db.motivoLicencia.create({data:{regimenId:regimen.id,agrupacion:2,numero:+codigo.split('.')[1],codigo,nombre:'Motivo sintético '+codigo,planillaIL:'IL1'}});
    const v=await db.varianteLicencia.create({data:{motivoId:m.id,numero:1,codigo:codigo+'.1',autoridad:'DIRECTOR'}});
    const r=await db.reglaVariante.create({data:{varianteId:v.id,version:1,vigenciaDesde:dia('2020-01-01'),definicion:def}});
    const t=await db.tipoLicencia.create({data:{regimenId:regimen.id,codigo:'M'+codigo,nombre:'Motivo sintético '+codigo,categoria:'ADMINISTRATIVA',
      formaComputo:'DIAS_CORRIDOS',motivoId:m.id,vigenteDesde:dia('2020-01-01'),documentacionRequerida:docs}});
    return {m,v,r,t};
  };
  // "2.1" solo porque la interrupción del circuito se ofrece para ese código: la regla es sintética.
  const A=await motivo('2.1',regla()),B=await motivo('7.1',regla({tope:null,unidad:'SIN_TOPE'}),['Certificado sintético']);
  const crear=(docenteId)=>cargos.crearDesignacion(a,{docenteId,cargoId:cargo.id,sedeId:sede.id,situacionRevista:'TITULAR',fechaDesde:'2025-03-01'});
  const g1=await crear(d1.id),g1b=await crear(d1.id);
  // Sin franjas, pero acreditado: un horario ausente es conflicto (SPEC-002) y bloquearía todo cierre.
  const g3=await crear(d2.id);
  for(const g of [g1,g1b,g3])await cargos.horario(a,g.id,{desde:'2025-03-01',version:0,motivo:'Designación sintética sin franjas',horarios:[]});
  // Una sola franja semanal, solo en junio: es el único mes con obligaciones programadas.
  const g2=await cargos.crearDesignacion(a,{docenteId:d2.id,cargoId:cargo.id,sedeId:sede.id,situacionRevista:'TITULAR',fechaDesde:'2026-06-01',
    fechaHasta:'2026-06-30',horarios:[{diaSemana:1,horaDesde:'08:00',horaHasta:'09:00'}]});

  const nueva=async(desde,hasta,ids=[g1.id],m=A)=>{
    const s=await sol.crear(a,{docenteId:d1.id,motivoId:m.m.id,designacionIds:ids,fechaDesde:desde,fechaHasta:hasta,motivo:'Prueba sintética'});
    await sol.presentar(a,s.id);
    return db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s.id}}),'EN_REVISION'));
  };
  const autorizar=(id)=>db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id}}),'AUTORIZADA'));
  const estado=async(id)=>(await db.solicitudLicencia.findUniqueOrThrow({where:{id}})).estado;
  const cierre=(anio,mes)=>db.cierreMensual.findUnique({where:{institucionId_anio_mes:{institucionId:inst.id,anio,mes}}});
  const cerrar=async(mes,actor=a,motivo='Cierre sintético')=>{
    const c=await cierre(2026,mes);
    return cierres.cerrar(actor,{anio:2026,mes,version:c?.version??0,motivo,confirmarAdvertencias:true});
  };

  // ── L10: la simulación no escribe datos ni notificaciones.
  const contar=()=>Promise.all([db.solicitudLicencia.count(),db.notificacion.count(),db.auditoria.count(),db.movimientoSaldoLicencia.count(),db.saldoLicencia.count()]);
  const antes=await contar();
  const sim=await reglas.evaluar(a,{docenteId:d1.id,varianteId:A.v.id,designacionIds:[g1.id],desde:'2026-02-02',hasta:'2026-02-04'});
  assert.equal(sim.diasPedidos,3);assert.equal(sim.porDesignacion[0].reglaId,A.r.id);
  assert.deepEqual(await contar(),antes);
  console.log('L10 OK');

  // ── L01: la regla queda congelada al presentar; una versión posterior no reinterpreta la solicitud.
  // Viernes 6 a lunes 9 de febrero: 4 días corridos (v1) o 2 hábiles (v2).
  const s1=await nueva('2026-02-06','2026-02-09');
  assert.equal((await db.solicitudDesignacion.findFirstOrThrow({where:{solicitudId:s1.id}})).reglaId,A.r.id);
  const v2=await nom.nuevaVersion(a,A.v.id,{vigenciaDesde:'2026-01-01',definicion:regla({unidad:'HABILES'}),nota:'Versión sintética en días hábiles'});
  const v3=await nom.nuevaVersion(a,A.v.id,{vigenciaDesde:'2026-03-01',definicion:regla(),nota:'Versión sintética vuelve a corridos'});
  const fresca=await reglas.evaluar(a,{docenteId:d1.id,varianteId:A.v.id,designacionIds:[g1.id],desde:'2026-02-06',hasta:'2026-02-09',excluirSolicitudId:s1.id});
  assert.equal(fresca.porDesignacion[0].reglaId,v2.id);assert.equal(fresca.diasPedidos,2);
  const simS1=await sol.simulacion(a,s1.id);
  assert.equal(simS1.evaluacion.porDesignacion[0].reglaId,A.r.id);assert.equal(simS1.evaluacion.porDesignacion[0].reglaCongelada,true);
  assert.equal(simS1.evaluacion.diasPedidos,4);assert.equal(simS1.reglas[0].version,1);
  await protegida(db.$executeRaw`UPDATE reglas_variantes SET definicion='{}' WHERE id=${A.r.id}`,/Regla versionada/);
  await protegida(db.$executeRaw`DELETE FROM reglas_variantes WHERE id=${A.r.id}`);
  await protegida(db.solicitudDesignacion.updateMany({where:{solicitudId:s1.id},data:{reglaId:B.r.id}}),/variante|regla|23514|check/i);
  await autorizar(s1.id);
  assert.equal(await neto(db,s1.id),4);
  console.log('L01 OK');

  // ── L02: incidencia civil por mes y criterio IL (mes de inicio).
  const s2=await nueva('2026-03-30','2026-04-02');
  const simS2=await sol.simulacion(a,s2.id);
  assert.deepEqual(simS2.periodos.incidenciaCivil.map(x=>[x.mes,x.dias]),[['2026-03',2],['2026-04',2]]);
  assert.equal(simS2.periodos.mesInicioIL,'2026-03');
  console.log('L02 OK');

  // ── L03: dos designaciones, un único consumo.
  const s3=await nueva('2026-07-06','2026-07-10',[g1.id,g1b.id]);
  await autorizar(s3.id);
  const m3=await db.movimientoSaldoLicencia.findMany({where:{solicitudId:s3.id}});
  assert.equal(m3.length,1);assert.equal(m3[0].dias,5);assert.equal(m3[0].tipo,'CONSUMO');assert.equal(m3[0].reglaId,v3.id);
  console.log('L03 OK');

  // ── L04: aprobación doble y simultánea: una sola decisión y un solo movimiento.
  const s4=await nueva('2026-08-03','2026-08-04');
  const doble=await Promise.allSettled([autorizar(s4.id),autorizar(s4.id)]);
  assert.equal(doble.filter(x=>x.status==='fulfilled').length,1);
  const motivoDoble=doble.find(x=>x.status==='rejected').reason;
  assert.equal(motivoDoble.status,409,String(motivoDoble.code)+' '+String(motivoDoble.message).slice(-300));
  assert.equal(await db.movimientoSaldoLicencia.count({where:{solicitudId:s4.id}}),1);
  assert.equal(await db.historialEstado.count({where:{solicitudId:s4.id,estadoNuevo:'AUTORIZADA'}}),1);
  console.log('L04 OK');

  // ── L05: solape con una licencia de la misma designación: no se presenta.
  const solape=await sol.crear(a,{docenteId:d1.id,motivoId:A.m.id,designacionIds:[g1.id],fechaDesde:'2026-08-04',fechaHasta:'2026-08-05'}).catch(e=>e);
  if(!(solape instanceof Error)) await rechaza(sol.presentar(a,solape.id),422);
  else assert([409,422].includes(solape.status));
  const conf=await sol.conflictos(a,s4.id);
  assert.deepEqual(conf.mesesCerrados,[]);
  console.log('L05 OK');

  // ── L06: anulación y rechazo: reversión idempotente; lo no autorizado no consume.
  await db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s4.id}}),'ANULADA','Anulación sintética'));
  const m4=await db.movimientoSaldoLicencia.findMany({where:{solicitudId:s4.id},orderBy:{creado:'asc'}});
  assert.deepEqual(m4.map(x=>[x.tipo,x.dias]),[['CONSUMO',2],['REVERSION',-2]]);
  await rechaza(db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s4.id}}),'ANULADA')),409);
  assert.equal(await neto(db,s4.id),0);
  const s6=await nueva('2026-08-10','2026-08-11');
  await db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s6.id}}),'RECHAZADA','Rechazo sintético'));
  assert.equal(await db.movimientoSaldoLicencia.count({where:{solicitudId:s6.id}}),0);
  await protegida(db.$executeRaw`UPDATE "MovimientoSaldoLicencia" SET dias=99 WHERE "solicitudId"=${s4.id}`);
  await protegida(db.$executeRaw`DELETE FROM "MovimientoSaldoLicencia" WHERE "solicitudId"=${s4.id}`);
  console.log('L06 OK');

  // ── L07: interrupción: ajuste incremental auditado, sin borrar el consumo original.
  const s7=await nueva('2026-09-07','2026-09-16');
  await autorizar(s7.id);
  const v7=(await db.solicitudLicencia.findUniqueOrThrow({where:{id:s7.id}})).version;
  await circ.interrumpir(a,s7.id,{version:v7,fecha:'2026-09-12',causa:'ENFERMEDAD'});
  const m7=await db.movimientoSaldoLicencia.findMany({where:{solicitudId:s7.id},orderBy:{creado:'asc'}});
  assert.deepEqual(m7.map(x=>[x.tipo,x.dias,x.fecha.toISOString().slice(0,10)]),[['CONSUMO',10,'2026-09-07'],['AJUSTE',-5,'2026-09-12']]);
  assert(await db.auditoria.findFirst({where:{entidadId:s7.id,accion:'ESTADO_INTERRUMPIDA'}}));
  console.log('L07 OK');

  // ── L08: documentación obligatoria faltante: no hay aprobación final ni consumo.
  const s8=await db.solicitudLicencia.create({data:{numero:'SINT-L08',institucionId:inst.id,docenteId:d1.id,solicitanteId:a.usuarioId,tipoLicenciaId:B.t.id,
    motivoId:B.m.id,fechaDesde:dia('2026-10-05'),fechaHasta:dia('2026-10-06'),diasComputados:2,estado:'EN_REVISION',ampliaciones:[],
    designaciones:{create:[{designacionId:g1.id,varianteId:B.v.id,revista:'TITULAR',reglaId:B.r.id}]}}});
  await rechaza(autorizar(s8.id),422);
  assert.equal(await estado(s8.id),'EN_REVISION');assert.equal(await db.movimientoSaldoLicencia.count({where:{solicitudId:s8.id}}),0);
  const archivo=await db.archivo.create({data:{institucionId:inst.id,nombreOriginal:'c.pdf',mimeType:'application/pdf',tamanio:1,ruta:'sintetico/c.pdf',sha256:'0'.repeat(64),subidoPorId:a.usuarioId}});
  await db.documentoLicencia.create({data:{solicitudId:s8.id,archivoId:archivo.id,tipoDocumento:'Certificado sintético'}});
  await autorizar(s8.id);
  assert.equal(await neto(db,s8.id),2);
  console.log('L08 OK');

  // ── L09: permisos y aislamiento institucional.
  await rechaza(cierres.cerrar(dir,{anio:2026,mes:5,version:0,motivo:'Sin permiso'}),403);
  await rechaza(libroDeSaldos(db,ajeno,d1.id),404);
  await rechaza(sol.simulacion(ajeno,s1.id),404);
  const libro=await libroDeSaldos(db,a,d1.id);
  assert.equal(libro.totales.find(t=>t.motivo.codigo==='2.1').consumido,4+5+(2-2)+(10-5));
  assert.equal(libro.totales.find(t=>t.motivo.codigo==='7.1').consumido,2);
  console.log('L09 OK');

  // ── C01: preflight con obligaciones sin registrar y licencias en trámite: bloqueo explícito, sin escribir.
  let pf=await cierres.preflight(a,2026,6);
  assert(pf.bloqueantes.some(b=>b.codigo==='PENDIENTES_DE_REGISTRO'));
  await rechaza(cerrar(6),422);
  assert.equal(await cierre(2026,6),null);
  pf=await cierres.preflight(a,2026,3);
  assert(pf.bloqueantes.some(b=>b.codigo==='LICENCIAS_EN_TRAMITE'));
  pf=await cierres.preflight(a,2026,12);
  assert(pf.bloqueantes.some(b=>b.codigo==='MES_EN_CURSO'));
  // Se registran las franjas de junio; el mes queda sin pendientes.
  for(const f of ['2026-06-01','2026-06-08','2026-06-15','2026-06-22','2026-06-29']){
    const x=(await asis.consultar(a,{desde:f,hasta:f,designacionId:g2.id})).filas.find(y=>y.horario);
    await asis.lote(a,{clave:randomUUID(),fecha:f,registros:[{designacionId:g2.id,obligacionId:x.obligacionId,version:0,estado:'PRESENTE'}]});
  }
  const pf6=await cierres.preflight(a,2026,6);assert.equal(pf6.bloqueantes.length,0,JSON.stringify(pf6.bloqueantes));
  console.log('C01 OK');

  // ── C02: cierre válido; resumen inmutable y trazable. Sin confirmar advertencias no cierra.
  await rechaza(cierres.cerrar(sec,{anio:2026,mes:2,version:0,motivo:'Cierre sintético'}),422);
  const c2=await cerrar(2,sec);
  assert.equal(c2.estado,'CERRADO');assert.equal(c2.revision,1);
  const r1=await db.cierreRevision.findFirstOrThrow({where:{cierreId:c2.id,revision:1}});
  assert.equal(r1.huella,huella(r1.resumen));
  assert.deepEqual(r1.resumen.licencias.map(l=>[l.numero,l.diasEnMes,l.mesInicioIL]),[[s1.numero,4,true]]);
  assert.equal(r1.resumen.licencias[0].reglas[0].reglaId,A.r.id);
  await protegida(db.$executeRaw`UPDATE "CierreRevision" SET huella=${'f'.repeat(64)} WHERE id=${r1.id}`);
  await protegida(db.$executeRaw`DELETE FROM "CierreMensual" WHERE id=${c2.id}`);
  await protegida(db.$executeRaw`UPDATE "CierreMensual" SET estado='ABIERTO',version=version+1 WHERE id=${c2.id}`,/cierre|Transición|23514/i);
  await protegida(db.$executeRaw`UPDATE "CierreMensual" SET estado='REABIERTO',version=version+1 WHERE id=${c2.id}`,/cierre|evento|23514/i);
  await rechaza(cerrar(2),409);
  const c6=await cerrar(6);
  assert.equal(c6.revision,1);assert.equal((await db.cierreRevision.findFirstOrThrow({where:{cierreId:c6.id}})).resumen.obligaciones.presentes,5);
  assert.equal((await db.cierreEvento.findMany({where:{cierreId:c2.id}})).length,1);
  console.log('C02 OK');

  // ── C03: escrituras en meses cerrados rechazadas (asistencia, calendario, licencia, cargos).
  const reg=await db.asistencia.findFirstOrThrow({where:{designacionId:g2.id,fecha:dia('2026-06-08')}});
  const franja=(await asis.consultar(a,{desde:'2026-06-08',hasta:'2026-06-08',designacionId:g2.id})).filas.find(y=>y.registro?.id===reg.id);
  await rechaza(asis.rectificar(a,reg.id,{designacionId:g2.id,obligacionId:franja.obligacionId,fecha:'2026-06-08',version:reg.version,estado:'AUSENTE',motivo:'Corrección'}),409);
  await rechaza(db.asistencia.update({where:{id:reg.id},data:{estado:'AUSENTE',version:{increment:1}}}),409);
  await rechaza(guardarEvento(db,audit,a,{fecha:'2026-02-16',descripcion:'Asueto sintético'}),409);
  await rechaza(cargos.darDeBaja(a,g3.id,'2026-06-15','Baja sintética'),409);
  const tardia=await nueva('2026-02-23','2026-02-24');
  await rechaza(autorizar(tardia.id),409);
  assert.equal(await estado(tardia.id),'EN_REVISION');
  console.log('C03 OK');

  // ── C04: licencia que cruza un mes abierto (enero) y uno cerrado (febrero): sin mutación parcial.
  const cruza=await nueva('2026-01-26','2026-02-01');
  await rechaza(autorizar(cruza.id),409);
  assert.equal(await estado(cruza.id),'EN_REVISION');
  assert.equal(await db.movimientoSaldoLicencia.count({where:{solicitudId:cruza.id}}),0);
  assert.equal(await db.historialEstado.count({where:{solicitudId:cruza.id,estadoNuevo:'AUTORIZADA'}}),0);
  assert.deepEqual((await sol.conflictos(a,cruza.id)).mesesCerrados,['2026-02']);
  // Se resuelve sin efecto (no consume ni toca días): el mes no queda con trámites pendientes.
  await db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:cruza.id}}),'RECHAZADA','Rechazo sintético'));
  console.log('C04 OK');

  // ── C08: corte entre meses: un consumo, criterio IL en el mes de inicio, días civiles repartidos.
  await autorizar(s2.id);
  const c3=await cerrar(3),c4=await cerrar(4);
  const [r3,r4]=await Promise.all([c3,c4].map(c=>db.cierreRevision.findFirstOrThrow({where:{cierreId:c.id}})));
  const l3=r3.resumen.licencias.find(l=>l.id===s2.id),l4=r4.resumen.licencias.find(l=>l.id===s2.id);
  assert.deepEqual([l3.diasEnMes,l3.mesInicioIL,l4.diasEnMes,l4.mesInicioIL],[2,true,2,false]);
  assert.equal(await db.movimientoSaldoLicencia.count({where:{solicitudId:s2.id}}),1);
  console.log('C08 OK');

  // ── C05: cierre simultáneo a escrituras del mismo mes: una serialización coherente.
  for(let i=0;i<3;i++){
    const f=`2026-05-${String(11+i).padStart(2,'0')}`;
    const [ev,ce]=await Promise.allSettled([guardarEvento(db,audit,a,{fecha:f,descripcion:'Asueto concurrente '+i}),
      (async()=>{const c=await cierre(2026,5);return cierres.cerrar(a,{anio:2026,mes:5,version:c?.version??0,motivo:'Cierre concurrente',confirmarAdvertencias:true});})()]);
    const c=await cierre(2026,5);
    if(c?.estado==='CERRADO'){
      const r=await db.cierreRevision.findFirstOrThrow({where:{cierreId:c.id,revision:c.revision}});
      const existe=await db.feriado.findFirst({where:{institucionId:inst.id,fecha:dia(f)}});
      // Si el asueto quedó, el resumen lo vio; si no, el asueto fue rechazado con 409.
      if(existe)assert(r.resumen.fuentes.eventos.some(e=>e.startsWith(existe.id)));
      else assert(es409(ev.reason));
      if(ce.status==='fulfilled'){
        await cierres.reabrir(dir,c.id,{version:c.version,motivo:'Reapertura sintética para repetir la carrera'});
      }
    } else assert.equal(ev.status,'fulfilled');
  }
  console.log('C05 OK');

  // ── C06: reapertura no autorizada, sin motivo o con versión vieja: rechazo; válida con motivo e instrumento.
  await rechaza(cierres.reabrir(sec,c2.id,{version:2,motivo:'Sin permiso'}),403);
  await rechaza(cierres.reabrir(dir,c2.id,{version:1,motivo:'Versión vieja'}),409);
  await rechaza(cierres.reabrir(dir,c2.id,{version:2,motivo:'  '}),400);
  await rechaza(cierres.reabrir(ajeno,c2.id,{version:2,motivo:'Ajena'}),404);
  const ra=await cierres.reabrir(dir,c2.id,{version:2,motivo:'Corrección de licencia tardía',instrumento:'Disposición sintética 1/26'});
  assert.equal(ra.estado,'REABIERTO');assert.equal(ra.revision,1);
  const ev2=await db.cierreEvento.findFirstOrThrow({where:{cierreId:c2.id,hacia:'REABIERTO'}});
  assert.equal(ev2.instrumento,'Disposición sintética 1/26');assert.equal(ev2.actorId,a.usuarioId);
  console.log('C06 OK');

  // ── C07: recierre: nueva revisión con diferencias; la original no cambia.
  await autorizar(tardia.id);
  const c2b=await cierres.cerrar(a,{version:3,motivo:'Recierre sintético',confirmarAdvertencias:true},c2.id);
  assert.equal(c2b.revision,2);assert.deepEqual(c2b.diferencias.licencias.agregadas,[tardia.numero]);
  const r1b=await db.cierreRevision.findFirstOrThrow({where:{cierreId:c2.id,revision:1}});
  assert.equal(r1b.huella,r1.huella);assert.deepEqual(r1b.resumen,r1.resumen);
  assert.equal((await cierres.detalle(a,c2.id)).eventos.length,3);
  assert.deepEqual((await cierres.diferencias(a,c2.id,2)).diferencias.licencias.agregadas,[tardia.numero]);
  console.log('C07 OK');

  // ── C09: anular o reincorporar dentro de un mes cerrado: rechazo; requiere reapertura.
  const vs1=(await db.solicitudLicencia.findUniqueOrThrow({where:{id:s1.id}})).version;
  await rechaza(db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s1.id}}),'ANULADA')),409);
  await rechaza(sol.reincorporar(a,s1.id,{version:vs1,fechaEfectiva:'2026-02-08'}),409);
  assert.equal(await estado(s1.id),'AUTORIZADA');assert.equal(await neto(db,s1.id),4);
  console.log('C09 OK');

  // ── C11: falla al final del cierre: rollback completo y reintento seguro.
  const auditoriaCierre=cierres.auditoria,registrar=auditoriaCierre.registrar;
  auditoriaCierre.registrar=async()=>{throw new Error('Falla simulada')};
  await assert.rejects(cerrar(7),/Falla simulada/);
  auditoriaCierre.registrar=registrar;
  assert.equal(await cierre(2026,7),null);
  const c7=await cerrar(7);
  assert.equal(c7.revision,1);assert.equal(await db.cierreRevision.count({where:{cierreId:c7.id}}),1);
  console.log('C11 OK');

  // ── C12: cambios posteriores (otros meses, reglas nuevas) no alteran un cierre anterior.
  const firmas=async()=>(await db.cierreRevision.findMany({where:{cierre:{institucionId:inst.id}},orderBy:[{cierreId:'asc'},{revision:'asc'}]})).map(r=>r.id+r.huella+JSON.stringify(r.resumen));
  const previas=await firmas();
  await guardarEvento(db,audit,a,{fecha:'2026-10-12',descripcion:'Asueto posterior'});
  await nom.nuevaVersion(a,A.v.id,{vigenciaDesde:'2026-11-01',definicion:regla({planillaIL:'IL2'}),nota:'Versión sintética posterior'});
  const s12=await nueva('2026-11-02','2026-11-02');await autorizar(s12.id);
  assert.deepEqual(await firmas(),previas);
  for(const mes of [2,3,4,6,7])assert.equal((await cierre(2026,mes)).estado,'CERRADO');
  console.log('C12 OK');
}

prueba().catch(e=>{console.error(e.name,e.code,e.status,e.message?.slice(0,300),e.stack?.match(/cierre003.cjs:\d+/)?.[0]);process.exitCode=1});
