// SPEC-004 · Documentación oficial. Datos 100 % sintéticos en una institución propia de la prueba: nombres, DNI,
// artículos y fuentes son inventados (no son normativa ni docentes reales). Los meses usados ya terminaron.
// Uso: node test/documentos004.cjs [--upgrade|--muestras]. --muestras (o SALIDA_004=<dir>) guarda los PDF/XLSX para revisarlos a ojo.
const {prepararPrueba,evidencia}=require('./acreditacion004b.cjs');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const ExcelJS=require('exceljs');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {PrismaService}=require('../dist/prisma/prisma.service');
const {SolicitudesService}=require('../dist/modules/licencias/solicitudes.service');
const {DisposicionesService}=require('../dist/modules/licencias/disposiciones.service');
const {CierresService}=require('../dist/modules/cierres/cierres.service');
const {CargosService}=require('../dist/modules/cargos/cargos.service');
const {ConciliacionService}=require('../dist/modules/cargos/conciliacion.service');
const {ArchivosService}=require('../dist/modules/archivos/archivos.service');
const {DocumentosService,dibujarIL}=require('../dist/modules/secretaria/documentos/documentos.service');
const {EmisionesService}=require('../dist/modules/secretaria/documentos/emisiones.service');
const {generarPdf}=require('../dist/modules/secretaria/documentos/pdf');
const {parsearRegla}=require('../dist/modules/nomenclador/regla.schema');
const {P}=require('../dist/common/permisos');
const dia=x=>new Date(x+'T00:00:00Z');
const sha=b=>createHash('sha256').update(b).digest('hex');
const rechaza=(p,status,patron)=>assert.rejects(p,e=>(e.status===status||(status===409&&/MES_CERRADO/.test(e.message)))&&(!patron||patron.test(JSON.stringify(e.response??e.message))));
const protegida=(p,patron=/protegid|no se reutiliza|acreditada|Historia|23514/i)=>assert.rejects(p,e=>!/does not exist/.test(e.message)&&patron.test(e.message));
const salida=process.env.SALIDA_004??(process.argv.includes('--muestras')?path.join(process.env.HOME,'muestras004'):null);
const guardar=(nombre,buffer)=>{ if(salida){ fs.mkdirSync(salida,{recursive:true}); fs.writeFileSync(path.join(salida,nombre),buffer); } };
const regla=(extra={})=>({nota:'Regla sintética de prueba SPEC-004',tope:60,origen:'SOLICITUD',unidad:'CORRIDOS',revista:['TITULAR','INTERINO'],sensible:false,
  autoridad:'DIRECTOR',reservada:false,dictamenRM:false,excluyeCon:[],planillaIL:'IL2',requisitos:{antiguedad:[],informativos:[]},
  periodoTope:'ANIO_CALENDARIO',ampliaciones:[],alExcederTope:'NINGUNA',alcanceCargos:'TODOS',documentacion:[],subsisteAlCese:false,
  acumulaDiscontinuos:false,computaInasistencia:true,...extra});

async function prueba(){
  const app=await NestFactory.createApplicationContext(AppModule,{logger:false});
  const db=app.get(PrismaService);
  await require('./destino.cjs')(db);
  try{ await (process.argv.includes('--upgrade')?actualizacion(db):casos(app,db)); } finally { await app.close(); }
}

// D19: actualización con constancias emitidas antes de SPEC-004 (legado004.sql): quedan intactas y no se retrocrean emisiones.
async function actualizacion(db){
  const legado=await db.constanciaEmitida.findUniqueOrThrow({where:{id:'fd000000-0000-4000-8000-000000000001'}});
  assert.equal(legado.sha256,'a'.repeat(64));
  assert.deepEqual(legado.datos,{filas:[['Cargo heredado','Titular','','','01/03/2020','Continúa']],fuentes:[],origen:'legado004'});
  assert.equal(await db.documentoEmitido.count(),0,'no se crean emisiones a partir del estado actual');
  assert.equal(await db.articuloIL.count(),0,'el catálogo IL arranca vacío: se acredita con fuente');
  assert.equal(await db.cargo.count({where:{escalafon:{not:null}}}),0,'el escalafón no se infiere');
  await assert.rejects(db.$executeRaw`UPDATE "ConstanciaEmitida" SET sha256=${'b'.repeat(64)} WHERE id=${legado.id}`);
  console.log('D19 actualización OK');
}

async function casos(app,db){
  const sol=app.get(SolicitudesService),disp=app.get(DisposicionesService),cierres=app.get(CierresService),cargos=app.get(CargosService);
  const docs=app.get(DocumentosService),em=app.get(EmisionesService),archivos=app.get(ArchivosService);
  const sufijo=randomUUID().slice(0,6).toUpperCase();
  const num=sufijo.replace(/\D/g,'7').slice(0,4).padEnd(4,'7');
  const inst=await db.institucion.create({data:{nombre:'Instituto Sintético de Prueba N° '+sufijo,codigo:'S4'+sufijo,tipoGestion:'PUBLICA',cuof:'9999',
    tituloAutoridad:'Rector/a',nombreAutoridad:'Autoridad Sintética'}});
  const usuario=await db.usuario.create({data:{institucionId:inst.id,email:`spec004-${sufijo.toLowerCase()}@prueba.invalid`,passwordHash:'x',nombre:'Prueba',apellido:'Sintética'}});
  const a={institucionId:inst.id,usuarioId:usuario.id,docenteId:null,email:usuario.email,permisos:Object.values(P),roles:[]};
  const sede=await db.sede.create({data:{institucionId:inst.id,nombre:'Sede única',principal:true}});
  const cargoDoc=await db.cargo.create({data:{institucionId:inst.id,codigo:'C1',nombre:'Cargo docente sintético',tipo:'CARGO',codigoOficial:'901',escalafon:'DOCENTE'}});
  const cargoAdm=await db.cargo.create({data:{institucionId:inst.id,codigo:'C2',nombre:'Bedel sintético',tipo:'CARGO',escalafon:'NO_DOCENTE'}});
  const docente=(n,extra={})=>db.docente.create({data:{institucionId:inst.id,legajo:'L'+n,dni:num+'00'+n+'0'.repeat(Math.max(0,2-String(n).length)),apellido:'Docente '+n,
    nombre:'Sintético',fechaIngreso:dia('2015-03-01'),...extra}});
  const d1=await docente(1,{sexo:'F',apellido:'Ñandú-O\'Higgins de la Peña y Fernández Altamirano',nombre:'María José Ángeles'});
  const d2=await docente(2,{sexo:'M'}),d3=await docente(3,{sexo:'F'}),d4=await docente(4),d5=await docente(5,{sexo:'M'}),d7=await docente(7,{sexo:'F'});
  const d6=await docente(6,{sexo:'F',apellido:'=HYPERLINK("http://x.invalid","y")',nombre:'+Prueba @fórmula',dni:'0'+num.slice(0,3)+'4567'});
  const regimen=await db.regimenLicencia.create({data:{institucionId:inst.id,codigo:'SINT4',nombre:'Régimen sintético',tipoGestion:'PUBLICA',vigenteDesde:dia('2020-01-01')}});
  const motivo=async(codigo,agrupacion,encuadreLegal,def)=>{
    parsearRegla(def);
    const m=await db.motivoLicencia.create({data:{regimenId:regimen.id,agrupacion,numero:+codigo.split('.')[1],codigo,nombre:'Motivo sintético '+codigo,planillaIL:agrupacion===1?'IL1':'IL2'}});
    const v=await db.varianteLicencia.create({data:{motivoId:m.id,numero:1,codigo:codigo+'.1',autoridad:'DIRECTOR',encuadreLegal,revistas:['TITULAR','INTERINO']}});
    const reglaVersion=await db.reglaVariante.create({data:{varianteId:v.id,version:1,vigenciaDesde:dia('2020-01-01'),definicion:def}});
    await db.tipoLicencia.create({data:{regimenId:regimen.id,codigo:'M'+codigo,nombre:'Motivo sintético '+codigo,categoria:'ADMINISTRATIVA',
      formaComputo:'DIAS_CORRIDOS',motivoId:m.id,vigenteDesde:dia('2020-01-01'),documentacionRequerida:[]}});
    return {m,v,reglaId:reglaVersion.id};
  };
  const IL2=await motivo('2.1',2,'310-A',regla()),IL1=await motivo('1.1',1,'298-A',regla({planillaIL:'IL1'}));
  const designar=async(docenteId,cargo,extra={})=>{
    const g=await cargos.crearDesignacion(a,{docenteId,cargoId:cargo.id,sedeId:sede.id,situacionRevista:'TITULAR',fechaDesde:'2025-03-01',...extra});
    if(!extra.horarios) await cargos.horario(a,g.id,{desde:extra.fechaDesde??'2025-03-01',version:0,motivo:'Designación sintética sin franjas',horarios:[]});
    return g;
  };
  const g1=await designar(d1.id,cargoDoc),g2=await designar(d2.id,cargoDoc),g3=await designar(d3.id,cargoAdm),g4=await designar(d4.id,cargoDoc);
  const g5=await designar(d7.id,cargoDoc,{fechaDesde:'2026-03-01'});
  const g6=await designar(d5.id,cargoDoc,{fechaDesde:'2024-03-01',fechaHasta:'2025-12-20'});
  const licencia=async(docenteId,ids,m,desde,hasta)=>{
    const s=await sol.crear(a,{docenteId,motivoId:m.m.id,designacionIds:ids,fechaDesde:desde,fechaHasta:hasta,motivo:'Texto privado de la solicitud SPEC004'});
    await sol.presentar(a,s.id);
    await db.$transaction(async tx=>sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s.id}}),'EN_REVISION'));
    await db.$transaction(async tx=>{
      await sol.cambiarEstado(tx,a,await tx.solicitudLicencia.findUniqueOrThrow({where:{id:s.id}}),'AUTORIZADA');
      await disp.emitir(tx,a,s.id);
    });
    return s;
  };
  const rm=async(s,desde,hasta)=>{
    const i=await db.instrumentoLegal.create({data:{institucionId:inst.id,solicitudId:s.id,tipo:'DICTAMEN',numero:'RM-'+s.id.slice(0,6),fecha:dia(desde),
      emisor:'Reconocimientos Médicos (sintético)',favorable:true,registradoPorId:usuario.id}});
    await db.reconocimientoMedico.create({data:{institucionId:inst.id,solicitudId:s.id,instrumentoId:i.id,numeroSR01:'SR-'+s.id.slice(0,8),
      fechaReconocimiento:dia(desde),desde:dia(desde),hasta:dia(hasta),diasCorridos:Math.round((dia(hasta)-dia(desde))/864e5)+1}});
  };
  const L1=await licencia(d1.id,[g1.id],IL2,'2026-01-12','2026-01-14');
  const L2=await licencia(d3.id,[g3.id],IL2,'2026-01-19','2026-01-20');
  const L3=await licencia(d2.id,[g2.id],IL2,'2026-01-26','2026-02-10');
  const L4=await licencia(d4.id,[g4.id],IL2,'2026-01-21','2026-01-21');
  const L6=await licencia(d1.id,[g1.id],IL1,'2026-01-05','2026-01-07'); await rm(L6,'2026-01-05','2026-01-09');
  const L7=await licencia(d2.id,[g2.id],IL1,'2026-01-08','2026-01-09'); await rm(L7,'2026-01-08','2026-01-09');
  // D07: autorizar con revista cambiante ya lo impide SPEC-001; el caso real es rectificar el historial DESPUÉS de autorizar.
  const L5=await licencia(d7.id,[g5.id],IL2,'2026-03-10','2026-03-20');
  const p5=await db.periodoDesignacion.findFirstOrThrow({where:{designacionId:g5.id}});
  await cargos.agregarPeriodo(a,g5.id,{revista:'TITULAR',alta:'2026-03-01',baja:'2026-03-15',motivoCambio:'Rectificación sintética de revista'},p5.id);
  await cargos.agregarPeriodo(a,g5.id,{revista:'INTERINO',alta:'2026-03-16',motivoCambio:'Rectificación sintética de revista'});

  const cierre=(mes)=>db.cierreMensual.findUnique({where:{institucionId_anio_mes:{institucionId:inst.id,anio:2026,mes}}});
  const cerrar=async(mes)=>{ const c=await cierre(mes); return cierres.cerrar(a,{anio:2026,mes,version:c?.version??0,motivo:'Cierre sintético SPEC-004',confirmarAdvertencias:true}); };
  const porSolicitud=(inf,s)=>inf.candidatas.filter(c=>c.solicitudId===s.id);

  // ── D20 · sin catálogo acreditado nada es emitible: conteos y motivos visibles, nada se omite en silencio.
  let ene=await docs.il(a,'IL2',2026,1);
  assert.deepEqual(ene.conteos.candidatas,4); assert.equal(ene.conteos.excluidas,4); assert.equal(ene.filas.length,0);
  assert.ok(Object.keys(ene.conteos.motivos).some(m=>/no tiene artículo acreditado/.test(m)),JSON.stringify(ene.conteos));
  assert.equal(ene.observadas.length,4);
  const feb=await docs.il(a,'IL2',2026,2);
  assert.deepEqual([feb.conteos.candidatas,feb.filas.length],[0,0],'D06: la licencia que cruza a febrero no se repite');
  guardar('IL-02-febrero-sin-novedades-BORRADOR.pdf',(await docs.ilPdf(a,'IL2',2026,2)).buffer);
  console.log('D20 OK');

  // ── D03 · el artículo registrado se contrasta con el catálogo acreditado (independiente del nomenclador).
  const {servicio,decidir,activar,revisor}=await prepararPrueba(app,db,a);
  const articulo=(tipo,articulo,extra={})=>evidencia(tipo,{codigo:tipo==='IL2'?'2.1.1':'1.1.1',
    reglaId:tipo==='IL2'?IL2.reglaId:IL1.reglaId,escalafon:'DOCENTE',articulo,...extra});
  const propuesta=articulo('IL2','999',{referencia:'Fuente sintética A (prueba)',hasta:'2026-12-31'});
  assert.equal(ene.puerta.habilitada,false);
  await rechaza(em.emitirConstancia(a,d1.id,'2026-12-01','2026-12-01',{clave:randomUUID()}),409,/plantilla/);
  await rechaza(servicio.preparar(a,{...propuesta,desde:undefined}),400);
  await rechaza(servicio.preparar(a,{...propuesta,autoridad:' '}),400);
  await rechaza(servicio.preparar(a,{...propuesta,tipo:'IL1'}),400);
  await rechaza(servicio.preparar(a,{...propuesta,codigo:'2.99.1'}),400);
  await rechaza(servicio.preparar(a,{...propuesta,desde:'2018-01-01'}),400);
  assert.equal(await db.revisionDocumental.count({where:{institucionId:inst.id}}),0);
  const pendiente=await servicio.preparar(a,propuesta);
  await rechaza(decidir(pendiente,'ACTIVA'),409);
  const revisada=await decidir(pendiente,'REVISADA');
  await rechaza(servicio.decidir(revisor,revisada.id,{estado:'ACREDITADA',fundamento:'Sin permiso'}),403);
  await rechaza(servicio.decidir({...a,usuarioId:revisor.usuarioId},revisada.id,{estado:'ACREDITADA',fundamento:'Mismo revisor'}),403);
  await rechaza(decidir(revisada,'ACREDITADA',{fundamento:' '}),400);
  assert.equal(await db.revisionDocumental.count({where:{institucionId:inst.id}}),2);
  await decidir(revisada,'OBSERVADA');
  const mal=await activar(propuesta);
  await protegida(db.revisionDocumental.delete({where:{id:mal.id}}));
  await rechaza(decidir(revisada,'ACREDITADA'),409);
  ene=await docs.il(a,'IL2',2026,1);
  const h1=porSolicitud(ene,L1)[0].hallazgos.filter(h=>h.nivel==='BLOQUEANTE');
  assert.deepEqual(h1.map(h=>h.campo),['articulo']); assert.match(h1[0].mensaje,/310 A.*999.*Fuente sintética A/);
  await rechaza(servicio.preparar(a,articulo('IL2','310 A',{desde:'2026-01-02'})),409);
  await decidir(mal,'SUSTITUIDA',{hasta:'2026-01-01'});
  await protegida(db.articuloIL.update({where:{id:mal.articuloId},data:{articulo:'310 A'}}));
  await protegida(db.articuloIL.delete({where:{id:mal.articuloId}}));
  const buena=await activar(articulo('IL2','310 A',{desde:'2026-01-02'}));
  await activar(articulo('IL2','310 A',{escalafon:'NO_DOCENTE'}));
  const refIL1=await activar(articulo('IL1','298 A'));
  for(const tipo of ['IL1','IL2','CONSTANCIA']) await activar(evidencia(tipo,{desde:'2025-01-01'}));
  await rechaza(activar(evidencia('IL2')),409);
  console.log('D4B-01..06 OK');
  console.log('D03 OK');

  // ── D04, D06, D08 · estados por fila.
  ene=await docs.il(a,'IL2',2026,1);
  const estado=s=>porSolicitud(ene,s).map(c=>c.estado);
  assert.deepEqual([estado(L1),estado(L2),estado(L3),estado(L4)],[['VALIDA'],['VALIDA'],['ADVERTENCIA'],['OBSERVADA']]);
  assert.equal(porSolicitud(ene,L2)[0].fila.codigoCargo,'','D04: el cargo no docente omite el código');
  assert.equal(porSolicitud(ene,L1)[0].fila.codigoCargo,'901');
  assert.deepEqual(porSolicitud(ene,L4)[0].hallazgos.filter(h=>h.nivel==='BLOQUEANTE').map(h=>h.campo),['sexo'],'D08: sexo sin dato no se completa');
  assert.equal(porSolicitud(ene,L4)[0].fila.sexo,'');
  assert.match(porSolicitud(ene,L3)[0].hallazgos[0].mensaje,/solo en el mes de inicio/);
  assert.equal(porSolicitud(ene,L1)[0].fila.instrumento.startsWith('D '),true);
  assert.deepEqual([ene.conteos.candidatas,ene.conteos.incluidas,ene.conteos.excluidas,ene.conteos.advertencias],[4,3,1,1]);
  console.log('D04 D06 D08 OK');

  // ── D05 · IL-01: "hasta" de RM y "hasta" del establecimiento, distintos o iguales, se conservan ambos.
  const il1=await docs.il(a,'IL1',2026,1);
  const f6=porSolicitud(il1,L6)[0].fila,f7=porSolicitud(il1,L7)[0].fila;
  assert.deepEqual([f6.desde,f6.hasta,f6.establecimientoHasta],['05/01/26','09/01/26','07/01/26']);
  assert.deepEqual([f7.hasta,f7.establecimientoHasta],['09/01/26','09/01/26']);
  assert.equal(il1.conteos.excluidas,0);
  console.log('D05 OK');

  // ── D07 · cambio de revista durante la licencia: emisión bloqueada hasta aprobar la regla.
  const mar=await docs.il(a,'IL2',2026,3);
  assert.deepEqual(mar.candidatas.map(c=>[c.solicitudId,c.estado]),[[L5.id,'OBSERVADA']]);
  // Según la rectificación, el caso queda en Conciliación (incidencia abierta) o como revista cambiante: nunca emitible.
  const hall=mar.candidatas[0].hallazgos.map(h=>h.campo+': '+h.mensaje).join(' | ');
  assert.match(hall,/regla de presentación|Cobertura laboral pendiente/,hall);
  assert.equal(mar.candidatas[0].fila.revista,'');
  // Resuelto el caso (historial aceptado con el cambio de revista), el IL sigue bloqueado hasta aprobar la regla de presentación.
  // Conciliación tampoco deja resolver el caso mientras persista la ambigüedad: el IL sigue bloqueado por ambas vías.
  const conciliacion=app.get(ConciliacionService);
  for(const c of await db.incidencia.findMany({where:{institucionId:inst.id,solicitudId:L5.id,estado:{in:['PENDIENTE','EN_REVISION']}}})){
    let v=c.version;
    if(c.estado==='PENDIENTE'){ await conciliacion.decidir(a,c.id,{accion:'REVISAR',version:v,motivo:'Revisión sintética'}); v++; }
    await rechaza(conciliacion.decidir(a,c.id,{accion:'RESOLVER',version:v,motivo:'Intento sintético',evidencia:'Instrumento sintético 1/26'}),409,/ambigüedad/);
  }
  assert.equal((await docs.il(a,'IL2',2026,3)).conteos.excluidas,1);
  console.log('D07 OK');

  // ── Emisión: exige mes cerrado y ninguna fila observada.
  const clave=()=>randomUUID();
  await rechaza(em.emitirIL(a,'IL2',2026,1,{clave:clave()}),409,/debe estar cerrado/);
  await cerrar(1);
  await rechaza(em.emitirIL(a,'IL2',2026,1,{clave:clave()}),409,/observada/);
  await db.docente.update({where:{id:d4.id},data:{sexo:'M'}});
  const e1=await em.emitirIL(a,'IL2',2026,1,{clave:clave()});
  assert.equal(e1.snapshot.acreditacion.muestra,true);
  assert.equal(e1.snapshot.acreditacion.habilitada,false);
  assert.equal(e1.snapshot.candidatas[0].referencia.revisionId,buena.id);
  assert.equal(e1.snapshot.cierre.huella.length,64);
  assert.equal(await db.secuenciaDocumento.count({where:{institucionId:inst.id,tipo:'EMISION_IL2'}}),0);
  assert.equal(e1.estado,'LISTO'); assert.equal(e1.folio,1); assert.equal(e1.cierreRevision,1);
  assert.equal(e1.snapshot.filas.length,4); assert.equal(e1.snapshot.conteos.excluidas,0);
  assert.ok(!JSON.stringify(e1.snapshot).includes('Texto privado'),'el snapshot no lleva el motivo en texto');
  console.log('emisión IL-02 OK');

  // ── D09 · simultaneidad: misma clave → mismo documento; otra clave del mismo período → una sola vigente.
  const k=clave();
  // D4B-25: la sustitución concurrente conserva enero y no puede mezclar revisiones.
  const [sustituida,r]=await Promise.all([decidir(refIL1,'SUSTITUIDA',{hasta:'2026-01-31'}),Promise.allSettled([em.emitirIL(a,'IL1',2026,1,{clave:k}),em.emitirIL(a,'IL1',2026,1,{clave:k}),em.emitirIL(a,'IL1',2026,1,{clave:clave()})])]);
  const ok=r.filter(x=>x.status==='fulfilled').map(x=>x.value.id);
  assert.equal(await db.documentoEmitido.count({where:{institucionId:inst.id,tipo:'IL1'}}),1);
  assert.ok(ok.length>=1 && new Set(ok).size===1,JSON.stringify(r.map(x=>x.status)));
  r.filter(x=>x.status==='rejected').forEach(x=>assert.equal(x.reason.status,409));
  // La clave ganadora (cualquiera de las dos) no se reutiliza para otro pedido.
  const anterior=await em.detalle(a,ok[0]);
  const ids=new Set(anterior.snapshot.candidatas.map(c=>c.referencia.revisionId));
  assert.equal(ids.size,1);
  assert([refIL1.id,sustituida.id].includes([...ids][0]));
  await activar(articulo('IL1','298 B',{desde:'2026-02-01'}));
  assert.deepEqual((await em.detalle(a,ok[0])).snapshot,anterior.snapshot);
  assert.equal((await em.detalle(a,ok[0])).huella,anterior.huella);
  const ganadora=(await db.documentoEmitido.findUniqueOrThrow({where:{id:ok[0]}})).clave;
  await rechaza(em.emitirIL(a,'IL1',2026,2,{clave:ganadora}),409,/otra emisión/);
  const rc=await Promise.all([1,2,3,4].map(()=>em.emitirConstancia(a,d1.id,'2026-12-01','2026-12-01',{clave:clave()})));
  assert.deepEqual(rc.map(x=>x.folio).sort((x,y)=>x-y),[1,2,3,4]);
  assert.equal(new Set(rc.map(x=>x.huella)).size,1,'mismo snapshot, folios distintos');
  console.log('D09 OK');

  // ── D18 · descarga: bytes originales verificados por hash; cada acceso queda registrado.
  const bajada=await em.descargar(a,e1.id);
  const arch=await db.archivo.findUniqueOrThrow({where:{id:(await db.documentoEmitido.findUniqueOrThrow({where:{id:e1.id}})).archivoId}});
  assert.equal(sha(bajada.buffer),arch.sha256); assert.equal(bajada.sha256,arch.sha256);
  const reproducido=await em.renderizar(await db.documentoEmitido.findUniqueOrThrow({where:{id:e1.id}}));
  assert.equal(sha(reproducido),arch.sha256,'el mismo snapshot reproduce los mismos bytes');
  assert.equal(await db.accesoDocumento.count({where:{documentoId:e1.id,verificado:true}}),1);
  guardar('IL-02-enero-folio-1.pdf',bajada.buffer);
  guardar('IL-01-enero.pdf',(await em.descargar(a,ok[0])).buffer);
  // El orden de las promesas concurrentes no determina el folio reservado.
  guardar('constancia-folio-1.pdf',(await em.descargar(a,rc.find(x=>x.folio===1).id)).buffer);
  // Archivo alterado en disco: la descarga falla y el intento queda registrado como no verificado.
  const ruta=path.join(process.env.STORAGE_DIR??'./storage',arch.ruta);
  const original=fs.readFileSync(ruta);
  fs.writeFileSync(ruta,Buffer.concat([original.subarray(0,original.length-1),Buffer.from([original[original.length-1]^1])]));
  await rechaza(em.descargar(a,e1.id),500);
  fs.writeFileSync(ruta,original);
  assert.equal(await db.accesoDocumento.count({where:{documentoId:e1.id,verificado:false}}),1);
  assert.equal(sha((await em.descargar(a,e1.id)).buffer),arch.sha256);
  await protegida(db.accesoDocumento.deleteMany({where:{documentoId:e1.id}}));
  console.log('D18 OK');

  // ── D17 · fallo de render o de almacenamiento: ERROR recuperable, nunca LISTO sin archivo.
  const renderizar=em.renderizar.bind(em),guardarGenerado=archivos.guardarGenerado.bind(archivos);
  em.renderizar=async()=>{ throw new Error('fallo de render simulado'); };
  const kc=clave();
  await rechaza(em.emitirConstancia(a,d2.id,'2026-12-01','2026-12-01',{clave:kc}),500);
  let fallida=await db.documentoEmitido.findUniqueOrThrow({where:{institucionId_clave:{institucionId:inst.id,clave:kc}}});
  assert.deepEqual([fallida.estado,fallida.archivoId],['ERROR',null]);
  await rechaza(em.descargar(a,fallida.id),409);
  em.renderizar=renderizar;
  archivos.guardarGenerado=async()=>{ throw new Error('disco lleno simulado'); };
  await rechaza(em.reintentar(a,fallida.id),500);
  assert.equal((await db.documentoEmitido.findUniqueOrThrow({where:{id:fallida.id}})).estado,'ERROR');
  archivos.guardarGenerado=guardarGenerado;
  const recuperada=await em.emitirConstancia(a,d2.id,'2026-12-01','2026-12-01',{clave:kc});
  assert.deepEqual([recuperada.id,recuperada.estado,recuperada.folio],[fallida.id,'LISTO',fallida.folio]);
  console.log('D17 OK');

  // ── D10 · reapertura y reemisión: el original queda intacto; la rectificación es una versión nueva vinculada.
  const c1=await cierre(1);
  await cierres.reabrir(a,c1.id,{version:c1.version,motivo:'Reapertura sintética SPEC-004'});
  assert.equal((await db.documentoEmitido.findUniqueOrThrow({where:{id:e1.id}})).estado,'LISTO');
  await rechaza(em.emitirIL(a,'IL2',2026,1,{clave:clave(),rectificaId:e1.id,motivo:'Corrección sintética'}),409,/debe estar cerrado/);
  await cerrar(1);
  await rechaza(em.emitirIL(a,'IL2',2026,1,{clave:clave()}),409,/vigente/);
  await assert.rejects(em.emitirIL(a,'IL2',2026,1,{clave:clave(),rectificaId:e1.id}),e=>e.status===400);
  const e2=await em.emitirIL(a,'IL2',2026,1,{clave:clave(),rectificaId:e1.id,motivo:'Corrección sintética de prueba'});
  assert.deepEqual([e2.estado,e2.folio,e2.rectificaId,e2.cierreRevision,e2.snapshot.rectifica.folio],['LISTO',2,e1.id,2,1]);
  const e1d=await em.detalle(a,e1.id);
  assert.deepEqual([e1d.estado,e1d.rectificacion.id,e1d.huella],['LISTO',e2.id,e1.huella]);
  assert.equal(sha((await em.descargar(a,e1.id)).buffer),arch.sha256,'los bytes del original no cambian');
  await rechaza(em.emitirIL(a,'IL2',2026,1,{clave:clave(),rectificaId:e1.id,motivo:'Segunda corrección'}),409,/última emisión/);
  await protegida(db.documentoEmitido.update({where:{id:e1.id},data:{snapshot:{}}}));
  await protegida(db.documentoEmitido.update({where:{id:e1.id},data:{folio:99}}));
  await protegida(db.documentoEmitido.delete({where:{id:e1.id}}));
  await protegida(db.archivo.update({where:{id:arch.id},data:{sha256:'0'.repeat(64)}}));
  await protegida(db.secuenciaDocumento.update({where:{institucionId_tipo_anio:{institucionId:inst.id,tipo:'EMISION_MUESTRA_IL2',anio:2026}},data:{ultimo:1}}));
  // Anulación con motivo: conserva todo y se informa al descargar.
  await rechaza(em.anular(a,e2.id,''),400);
  const anulado=await em.anular(a,e2.id,'Anulación sintética de prueba');
  assert.deepEqual([anulado.estado,anulado.motivoAnulacion],['ANULADO','Anulación sintética de prueba']);
  assert.match((await em.descargar(a,e2.id)).nombre,/ANULADO/);
  await rechaza(em.anular(a,e2.id,'Otra vez'),409);
  const historial=await em.listar(a,{tipo:'IL2',anio:2026,mes:1});
  assert.deepEqual(historial.documentos.map(d=>[d.folio,d.estado,d.vigente]),[[2,'ANULADO',false],[1,'LISTO',false]]);
  console.log('D10 OK');

  // ── D11 · constancia de un agente dado de baja: atributos históricos; una emisión posterior no toca la anterior.
  const b1=await em.emitirConstancia(a,d5.id,'2026-12-01','2026-12-01',{clave:clave()});
  assert.deepEqual(b1.snapshot.filas.map(f=>[f[1],f[4],f[5]]),[['Titular','01/03/2024','20/12/2025']]);
  assert.deepEqual(b1.snapshot.agente,{apellido:'Docente 5',nombre:'Sintético',dni:d5.dni});
  const shaB1=(await db.archivo.findFirstOrThrow({where:{documentoEmitido:{id:b1.id}}})).sha256;
  const b2=await em.emitirConstancia(a,d5.id,'2026-12-02','2025-06-30',{clave:clave()});
  assert.deepEqual(b2.snapshot.filas.map(f=>f[5]),['Continúa'],'al corte anterior a la baja figura vigente');
  assert.equal((await db.archivo.findFirstOrThrow({where:{documentoEmitido:{id:b1.id}}})).sha256,shaB1);
  assert.equal((await em.detalle(a,b1.id)).huella,b1.huella);
  const rb=await em.emitirConstancia(a,d5.id,'2026-12-03','2026-12-01',{clave:clave(),rectificaId:b1.id,motivo:'Rectificación sintética'});
  assert.equal(rb.snapshot.rectifica.folio,b1.folio);
  await rechaza(em.emitirConstancia(a,d5.id,'2026-12-03','2026-12-01',{clave:clave(),rectificaId:b2.id,motivo:'Corte distinto'}),409,/mismo corte/);
  guardar('constancia-baja.pdf',(await em.descargar(a,b1.id)).buffer);
  console.log('D11 OK');

  // ── D16 · permisos de descarga y aislamiento.
  const soloLegajos={...a,permisos:[P.DOCENTES_VER]},titular2={...a,docenteId:d2.id,permisos:[]};
  await rechaza(em.descargar(soloLegajos,e1.id),403);
  await rechaza(em.descargar(titular2,rc[0].id),403);
  assert.equal(sha((await em.descargar(titular2,recuperada.id)).buffer),(await db.archivo.findFirstOrThrow({where:{documentoEmitido:{id:recuperada.id}}})).sha256);
  assert.deepEqual((await em.listar(titular2,{})).documentos.map(d=>d.id),[recuperada.id]);
  await rechaza(em.listar(titular2,{tipo:'IL2'}),403);
  const otro=await db.usuario.findFirstOrThrow({where:{institucionId:{not:inst.id}}});
  await rechaza(em.descargar({...a,institucionId:otro.institucionId,usuarioId:otro.id},e1.id),404);
  await rechaza(archivos.abrir(a,arch.id),403);
  await rechaza(em.emitirIL({...a,permisos:[P.REPORTES_VER]},'IL1',2026,1,{clave:clave()}),403);
  await rechaza(servicio.preparar({...a,permisos:[P.DOCUMENTOS_EMITIR]},propuesta),403);
  await rechaza(servicio.decidir({...a,institucionId:otro.institucionId,usuarioId:otro.id},buena.id,{estado:'SUSTITUIDA',fundamento:'Otro ámbito'}),404);
  await rechaza(em.controlConstancia({...a,institucionId:otro.institucionId,usuarioId:otro.id},d1.id),404);
  console.log('D16 OK');

  // ── D12 · planilla mensual: totales conciliados con las franjas; pendientes no se convierten en ausencias.
  // D15 · identificadores y textos con prefijo de fórmula quedan como texto, sin alterar.
  await cargos.crearDesignacion(a,{docenteId:d6.id,cargoId:cargoDoc.id,sedeId:sede.id,situacionRevista:'TITULAR',fechaDesde:'2026-05-01',
    fechaHasta:'2026-05-31',horarios:[{diaSemana:1,horaDesde:'08:00',horaHasta:'09:00'}]});
  const planilla=await docs.planillaMensual(a,2026,5);
  guardar('planilla-personal.pdf',(await docs.planillaPersonal(a,d6.id,2026)).buffer);
  guardar('planilla-mensual-mayo.xlsx',planilla.buffer);
  const wb=new ExcelJS.Workbook(); await wb.xlsx.load(planilla.buffer);
  const celdas=[];
  wb.eachSheet(ws=>ws.eachRow(row=>row.eachCell(c=>celdas.push(c))));
  wb.eachSheet(ws=>assert.match(ws.getCell('A1').text,/MUESTRA .* NO OFICIAL/));
  assert.equal(celdas.filter(c=>c.type===ExcelJS.ValueType.Formula).length,0,'sin fórmulas');
  const nombre=celdas.find(c=>String(c.value).startsWith('=HYPERLINK'));
  assert.equal(nombre.value,'=HYPERLINK("http://x.invalid","y"), +Prueba @fórmula'); assert.equal(nombre.type,ExcelJS.ValueType.String); assert.equal(nombre.numFmt,'@');
  const dniCelda=wb.worksheets[0].getRow(nombre.row).getCell(nombre.col+1);
  assert.deepEqual([dniCelda.value,dniCelda.type,dniCelda.numFmt],[d6.dni,ExcelJS.ValueType.String,'@'],'D15: el DNI con cero inicial queda como texto');
  const conc=wb.getWorksheet('Conciliación');
  const filasC=[];conc.eachRow(r=>filasC.push(r.values.slice(1)));
  assert.equal(filasC.find(f=>String(f[0]).startsWith('Conciliado'))[0],'Conciliado: sí');
  const suma=filasC.find(f=>f[0]==='Suma de filas'),total=filasC.find(f=>f[0]==='Total de franjas del mes');
  assert.deepEqual(suma.slice(3),total.slice(3));
  const [programadas,,,ausentes,,,,pendientes]=suma.slice(3);
  assert.ok(programadas>0); assert.equal(ausentes,0); assert.equal(pendientes,programadas,'sin registros: todo pendiente, nada ausente');
  console.log('D12 D15 OK');

  // ── D13/D14 · muestras sintéticas: muchas filas, textos largos, caracteres especiales y nulos; cotejo con el snapshot.
  const filas=Array.from({length:37},(_,i)=>({solicitudId:'x'+i,dni:String(20000000+i*7919),sexo:i%3?'F':'M',
    apellidoNombre:i%5?`Apellido${i} Compuesto-Largo de los Santos Ñúñez, Nombre${i} «Ü» & <b>`:`Docente ${i}, con nombre muy largo que obliga a partir el texto en varias líneas sin cortar`,
    codigoCargo:i%4?'901':'',descripcionCargo:i%2?'12 Hs. Cát.':'Bedel sintético (no docente)',revista:'T',codigoLicencia:'2.1.1',articulo:'310 A',sancion:'',
    instrumento:i%6?'D 0'+i+'/26':'R 1234/26',desde:'02/01/26',hasta:i%7?'05/01/26':'continua',establecimientoHasta:''}));
  const muestra=await generarPdf({titulo:'Muestra sintética IL-02',muestra:true,layout:'landscape',margin:28,fecha:dia('2026-12-01')},doc=>dibujarIL(doc,
    {planilla:'IL2',titulo:'IL-02 · Informe mensual de licencias, permisos, inasistencias y sanciones',periodo:'01/2026',
      institucion:{nombre:'Instituto Sintético con un nombre institucional extenso para probar el encabezado',cuof:null,cue:null,tituloAutoridad:'Rector/a',nombreAutoridad:null},filas},
    {borrador:false,folio:12,anio:2026,plantilla:'il-v3',huella:'f'.repeat(64)}));
  guardar('IL-02-muestra-37-filas.pdf',muestra);
  assert.ok(muestra.length>10000);
  if(salida) fs.writeFileSync(path.join(salida,'snapshot-IL-02-enero.json'),JSON.stringify(e1.snapshot,null,1));
  console.log('D13 D14 muestras OK');

  // D4B-07/25/27. La importación exige la revisión exacta del operador. No acredita el catálogo.
  const {NomencladorService}=require('../dist/modules/nomenclador/nomenclador.service');
  const nom=app.get(NomencladorService);
  const libro=new ExcelJS.Workbook(), hoja=libro.addWorksheet('Sintética');
  hoja.addRow(['Ensayo']);
  hoja.addRow(['Denominación','','','','','Revista']);
  hoja.addRow(['Sintético','2','01','01','310-A','Titular','100%','Director']);
  const archivo={buffer:Buffer.from(await libro.xlsx.writeBuffer())};
  const vista=await nom.vistaPrevia(a,archivo);
  assert.deepEqual(vista.variantesNuevas,['2.01.01']);
  const dto={vistaId:vista.vistaId,fuente:'Acta ficticia de laboratorio',vigenciaDesde:'2026-03-17'};
  await rechaza(nom.aplicar(a,archivo,{...dto,vigenciaDesde:undefined}),400);
  await rechaza(nom.aplicar(a,archivo,{...dto,fuente:''}),400);
  await rechaza(nom.aplicar(a,archivo,{...dto,vistaId:randomUUID()}),409);
  hoja.getCell('E3').value='999';
  await rechaza(nom.aplicar(a,{buffer:Buffer.from(await libro.xlsx.writeBuffer())},dto),409);
  const previas=await db.revisionDocumental.count({where:{institucionId:inst.id}});
  const movimientos=await db.movimientoSaldoLicencia.count({where:{institucionId:inst.id}});
  const alta=await nom.aplicar(a,archivo,dto);
  assert.equal((await db.regimenLicencia.findUniqueOrThrow({where:{id:alta.regimenId}})).vigenteDesde.toISOString().slice(0,10),dto.vigenciaDesde);
  assert.equal(await db.revisionDocumental.count({where:{institucionId:inst.id}}),previas);
  assert.equal(await db.movimientoSaldoLicencia.count({where:{institucionId:inst.id}}),movimientos);
  await db.varianteLicencia.update({where:{id:IL2.v.id},data:{revistas:['TITULAR']}});
  const obsoleto=await docs.il(a,'IL2',2026,1);
  assert.equal(obsoleto.conteos.excluidas,4);
  assert.equal((await em.detalle(a,e1.id)).huella,e1.huella);
  assert.equal(sha((await em.descargar(a,e1.id)).buffer),arch.sha256);
  console.log('Importación y fuentes obsoletas OK');
}

prueba().then(()=>{console.log('SPEC-004 documentos: todo OK');process.exit(0);},e=>{console.error(e);process.exit(1);});
