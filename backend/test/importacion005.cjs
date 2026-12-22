// SPEC-005 · Importación histórica controlada contra PostgreSQL. Datos 100 % sintéticos en una institución propia de la
// prueba (nombres y DNI inventados, con la forma de las plantillas). Ningún documento real.
// Uso: node test/importacion005.cjs [--upgrade]
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const ExcelJS=require('exceljs');
const JSZip=require('jszip');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {PrismaService}=require('../dist/prisma/prisma.service');
const {ImportacionService}=require('../dist/modules/secretaria/importacion/importacion.service');
const {CierresService}=require('../dist/modules/cierres/cierres.service');
const {CargosService}=require('../dist/modules/cargos/cargos.service');
const {P}=require('../dist/common/permisos');
const dia=x=>new Date(x+'T00:00:00Z');
const rechaza=(p,status,patron)=>assert.rejects(p,e=>{
  const ok=(e.status===status)&&(!patron||patron.test(JSON.stringify(e.response??e.message)));
  if(!ok) console.error('  rechazo inesperado:',e.status,JSON.stringify(e.response??e.message).slice(0,300));
  return ok;
});
const protegida=p=>assert.rejects(p,e=>/Historia protegida|protegid|23514/i.test(e.message));
const ENC=['Nombre y apellido','DNI','Cant. Cargo','Sit. Rev.','Disposición','Unidad Curricular','Año','Carrera','Días'];
let claves=0;
const clave=()=>`k005-${Date.now()}-${++claves}`;

async function planilla(hoja,mes,filas,{nombre='planilla.xlsx',orden}={}){
  const wb=new ExcelJS.Workbook();
  const ws=wb.addWorksheet(hoja);
  ws.addRow(['Instituto Sintético']); if(mes) ws.addRow([`Mes: ${mes}`]);
  ws.addRow(['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA']);
  const idx=orden??ENC.map((_,i)=>i);
  ws.addRow(idx.map(i=>ENC[i]));
  for(const f of filas) ws.addRow(idx.map(i=>f[i]??null));
  const buffer=Buffer.from(await wb.xlsx.writeBuffer());
  return {originalname:nombre,buffer,size:buffer.length,mimetype:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}

async function prueba(){
  const app=await NestFactory.createApplicationContext(AppModule,{logger:false});
  const db=app.get(PrismaService);
  await require('./destino.cjs')(db);
  try{ await (process.argv.includes('--upgrade')?actualizacion(app,db):casos(app,db)); } finally { await app.close(); }
}

// I22: actualización con lotes anteriores a SPEC-005 (legado005.sql): se marcan legado, sin procedencia ficticia.
async function actualizacion(app,db){
  const imp=app.get(ImportacionService);
  const lotes=await db.importacionLote.findMany({where:{archivoNombre:{startsWith:'legado005'}},include:{items:true},orderBy:{archivoNombre:'asc'}});
  assert.equal(lotes.length,2);
  for(const l of lotes){ assert.equal(l.legado,true); assert.equal(l.mapeoId,null); assert.equal(l.periodoFuente,null); }
  const [aplicado,pendiente]=lotes;
  assert.equal(aplicado.estado,'APLICADO');
  assert.equal(aplicado.items[0].estado,'APLICADO');
  assert.equal(aplicado.items[0].claveFuente,null,'sin clave de fuente retroactiva');
  assert.deepEqual(aplicado.items[0].original.datos,{origen:'legado005'});
  assert.ok(await db.docente.findUnique({where:{id:aplicado.items[0].entidadId}}),'la entidad creada por el lote legado se conserva');
  assert.equal(await db.importacionAplicacion.count(),0,'no se inventan aplicaciones');
  assert.equal(await db.importacionCambio.count(),0,'no se inventan recibos');
  const u=await db.usuario.findFirstOrThrow({where:{institucionId:pendiente.institucionId}});
  const a={institucionId:pendiente.institucionId,usuarioId:u.id,docenteId:null,email:u.email,permisos:Object.values(P),roles:[]};
  await rechaza(imp.aplicar(a,pendiente.id,{clave:clave(),planHuella:'0'.repeat(64)}),409,/legado/);
  await protegida(db.$executeRaw`UPDATE importaciones_lotes SET legado=false WHERE id=${pendiente.id}`);
  await protegida(db.$executeRaw`DELETE FROM docentes WHERE id=${aplicado.items[0].entidadId}`);
  console.log('I22 actualización OK');
}

async function casos(app,db){
  const imp=app.get(ImportacionService),cierres=app.get(CierresService);
  const sufijo=randomUUID().slice(0,6).toUpperCase();
  const base=String(90000000+Math.floor(Math.random()*999)*1000);
  const dni=n=>String(+base+n);
  const conPuntos=n=>dni(n).replace(/^(\d{2})(\d{3})(\d{3})$/,'$1.$2.$3');
  const inst=await db.institucion.create({data:{nombre:'Instituto Sintético SPEC-005 '+sufijo,codigo:'S5'+sufijo,tipoGestion:'PUBLICA'}});
  const usuario=await db.usuario.create({data:{institucionId:inst.id,email:`spec005-${sufijo.toLowerCase()}@prueba.invalid`,passwordHash:'x',nombre:'Prueba',apellido:'Sintética'}});
  const a={institucionId:inst.id,usuarioId:usuario.id,docenteId:null,email:usuario.email,permisos:Object.values(P),roles:[]};
  for(const sigla of ['PEP','TSGA','LIB']) await db.carrera.create({data:{institucionId:inst.id,sigla,nombre:'Carrera sintética '+sigla}});
  const docentesDe=d=>db.docente.count({where:{institucionId:inst.id,dni:d}});
  const aplicarPlan=async(lote,extra={})=>{ const p=await imp.plan(a,lote.id); return {p,r:await imp.aplicar(a,lote.id,{clave:clave(),planHuella:p.huella,...extra})}; };
  const fila=(nombre,d,horas,rev,disp,uc,anio,carrera)=>[nombre,d,horas,rev,disp,uc,anio,carrera,horas*4];

  // ── Mapeo versionado (IMP-001) ──
  const archivoL1=await planilla('MARZO 2026','marzo 2026',[
    fila('ALFA, Uno',conPuntos(1),6,'I','0100/26 (02/03/26 - Cont)','Didáctica General','1°1','PEP'),
    fila('ALFA, Uno',dni(1),4,'I','0101/26 (02/03/26 - Cont)','Didáctica General','2°1','PEP'),
    fila('BETA, Dos',dni(2),3,'S','0102/26 (09/03/26 - Cont)','Didáctica General','1°1','LIB'),
    fila('GAMMA, Tres',dni(3),4,'T','','Matemática','1','PEP'),
    ['DELTA, Cuatro',dni(4),'4 o 6','I','0104/26 (02/03/26 - Cont)','Física','1','PEP',16],
    fila('=HYPERLINK("http://x.invalid","y"), Cero',dni(9),2,'T','','Química','1','PEP'),
  ]);
  const L1=await imp.analizarPlanilla(a,archivoL1);
  const mapeo=await db.mapeoImportacion.findUniqueOrThrow({where:{id:L1.mapeoId}});
  assert.equal(mapeo.tipo,'PLANILLA_MENSUAL'); assert.equal(mapeo.version,2); assert.match(mapeo.huella,/^[a-f0-9]{64}$/);
  assert.equal(L1.periodoFuente,'2026-03'); assert.equal(L1.legado,false); assert.ok(L1.tamanio>0);
  await protegida(db.$executeRaw`UPDATE "MapeoImportacion" SET nombre='x' WHERE id=${mapeo.id}`);
  assert.ok(L1.items.every(i=>/^[a-f0-9]{64}$/.test(i.claveFuente)),'clave de fuente por fila');
  console.log('IMP-001 mapeo OK');

  // ── I02: separadores normalizados; un dígito distinto con el mismo nombre no se fusiona ──
  const L0=await imp.analizarPlanilla(a,await planilla('MARZO 2026','marzo 2026',[
    fila('PRUEBA, Ana',conPuntos(20),6,'I','0200/26 (02/03/26 - Cont)','Didáctica General','1°1','PEP'),
    fila('PRUEBA, Ana',dni(20).replace(/^(\d{2})(\d{3})/,'$1 $2 '),4,'I','0201/26 (02/03/26 - Cont)','Taller','1°1','PEP'),
    fila('PRUEBA, Ana',dni(21),3,'I','0202/26 (02/03/26 - Cont)','Inglés I','1','PEP'),
  ],{nombre:'i02.xlsx'}));
  assert.equal(L0.items.length,2,'los separadores no generan otro agente');
  const ana=L0.items.find(i=>i.dni===dni(20));
  assert.equal(ana.datos.filas.length,2);
  assert.ok(L0.items.every(i=>i.estado==='CONFLICTO' && i.problemas.some(p=>/también con el DNI/.test(p))),'dígito distinto: conflicto, sin fusión');
  await rechaza(imp.aplicar(a,L0.id,{clave:clave(),planHuella:'0'.repeat(64)}),409,/No hay filas listas/);
  assert.equal(await docentesDe(dni(20))+await docentesDe(dni(21)),0);
  console.log('I02 OK');

  // ── I05/I06/I07 + aplicación atómica + I21 ──
  const gamma=L1.items.find(i=>i.dni===dni(3)), delta=L1.items.find(i=>i.dni===dni(4));
  assert.equal(gamma.estado,'CONFLICTO'); assert.ok(gamma.problemas.some(p=>/confirme el alta/.test(p)),'I06 alta desconocida: no se inventa');
  assert.equal(delta.estado,'CONFLICTO'); assert.ok(delta.problemas.some(p=>/horas cátedra/.test(p)),'I06 horas ambiguas: no se inventan');
  const p1=await imp.plan(a,L1.id);
  assert.equal(p1.totales.crear,2); assert.equal(p1.totales.errores,0); assert.equal(p1.totales.pendientes,3);
  assert.deepEqual(p1.alcance,{desde:'2026-03-02',hasta:null}); assert.deepEqual(p1.mesesCerrados,[]);
  assert.equal(p1.requiereAutorizacion,false);
  assert.match(p1.resumenesMensuales,/no generan asistencias/);
  assert.equal(await docentesDe(dni(1)),0,'la vista previa no deja cambios');
  assert.equal((await imp.plan(a,L1.id)).huella,p1.huella,'plan determinista');
  const k1=clave();
  const r1=await imp.aplicar(a,L1.id,{clave:k1,planHuella:p1.huella});
  assert.equal(r1.aplicacion.estado,'APLICADO'); assert.equal(r1.aplicados,2); assert.equal(r1.pendientes,3);
  assert.equal(r1.lote.estado,'ANALIZADO','con filas pendientes el lote no queda APLICADO');
  const alfa=await db.docente.findFirstOrThrow({where:{institucionId:inst.id,dni:dni(1)}});
  const espacios=await db.espacioCurricular.findMany({where:{institucionId:inst.id,nombre:'Didáctica General'},include:{carrera:true}});
  assert.equal(espacios.length,3,'I05 materia homónima en otra comisión o carrera: unidades distintas');
  assert.deepEqual(espacios.map(e=>`${e.carrera.sigla}-${e.anioCarrera}${e.division}`).sort(),['LIB-11','PEP-11','PEP-21']);
  assert.equal(await db.asistencia.count({where:{docente:{institucionId:inst.id}}}),0,'I07 los totales mensuales no generan asistencias');
  const ap1=await db.importacionAplicacion.findFirstOrThrow({where:{clave:k1},include:{cambios:true}});
  const ops=ap1.cambios.map(c=>`${c.entidad}:${c.operacion}`);
  assert.equal(ops.filter(x=>x==='docente:CREATE').length,2);
  assert.equal(ops.filter(x=>x==='designacion:CREATE').length,3);
  assert.equal(ops.filter(x=>x==='periodo:CREATE').length,3);
  assert.ok(ap1.cambios.every(c=>c.valores?.huella && c.itemId),'recibo con huella e ítem fuente');
  assert.ok(!JSON.stringify(ap1.cambios).includes(dni(1)),'los recibos no repiten el DNI');
  await protegida(db.$executeRaw`UPDATE "ImportacionCambio" SET mensaje='x' WHERE "aplicacionId"=${ap1.id}`);
  await protegida(db.$executeRaw`UPDATE "ImportacionAplicacion" SET resultado='{}' WHERE id=${ap1.id}`);
  const repetida=await imp.aplicar(a,L1.id,{clave:k1,planHuella:p1.huella});
  assert.equal(repetida.aplicacion.id,ap1.id,'I21 la misma clave devuelve el resultado original');
  assert.equal(await db.designacion.count({where:{docenteId:alfa.id}}),2);
  await rechaza(imp.aplicar(a,L1.id,{clave:k1,planHuella:'f'.repeat(64)}),409,/clave ya se usó/);
  await rechaza(imp.aplicar(a,L1.id,{clave:clave(),planHuella:p1.huella}),409,/No hay filas listas/);
  console.log('I05 I06 I07 I21 OK');

  // ── I18: exportación de errores sin fórmulas ──
  const exp=await imp.erroresExcel(a,L1.id);
  const z=await JSZip.loadAsync(exp.buffer);
  const hojaXml=await z.file('xl/worksheets/sheet1.xml').async('string');
  assert.ok(!/<f>|<f /.test(hojaXml),'sin celdas de fórmula');
  const wbE=new ExcelJS.Workbook(); await wbE.xlsx.load(exp.buffer);
  const celda=[];wbE.worksheets[0].eachRow(r=>r.eachCell(c=>celda.push(c)));
  const inyectada=celda.find(c=>String(c.value).startsWith('=HYPERLINK'));
  assert.ok(inyectada && inyectada.type===ExcelJS.ValueType.String && inyectada.numFmt==='@','I18 texto literal');
  console.log('I18 OK');

  // ── I09: misma fuente otra vez ──
  const mismo=await imp.analizarPlanilla(a,{...archivoL1,buffer:Buffer.from(archivoL1.buffer),originalname:'copia.xlsx'});
  assert.equal(mismo.id,L1.id,'I09 mismos bytes: mismo lote');
  const abril=await imp.analizarPlanilla(a,await planilla('ABRIL 2026','abril 2026',[
    fila('ALFA, Uno',dni(1),6,'I','0100/26 (02/03/26 - Cont)','Didáctica General','1°1','PEP'),
    fila('ALFA, Uno',dni(1),4,'I','0101/26 (02/03/26 - Cont)','Didáctica General','2°1','PEP'),
  ],{nombre:'abril.xlsx',orden:[5,1,0,2,3,4,6,7,8]}));
  assert.notEqual(abril.id,L1.id);
  const pa=await imp.plan(a,abril.id);
  assert.equal(pa.filas[0].accion,'OMITIR','I09 misma fila en otro archivo: se omite');
  const ra=await imp.aplicar(a,abril.id,{clave:clave(),planHuella:pa.huella});
  assert.equal(ra.lote.items[0].estado,'DESCARTADO'); assert.ok(ra.lote.items[0].problemas.some(p=>/ya aplicado en otro lote/.test(p)));
  assert.equal(await db.designacion.count({where:{docenteId:alfa.id}}),2,'sin duplicar');
  console.log('I09 OK');

  // ── I11: atomicidad ──
  const L2=await imp.analizarPlanilla(a,await planilla('MAYO 2026','mayo 2026',[
    fila('EPSILON, Cinco',dni(5),4,'I','0300/26 (04/05/26 - Cont)','Historia','1','PEP'),
    fila('ALFA, Uno',dni(1),6,'S','0301/26 (04/05/26 - Cont)','Didáctica General','1°1','PEP'),
  ],{nombre:'i11.xlsx'}));
  const p2=await imp.plan(a,L2.id);
  assert.equal(p2.totales.errores,1); assert.match(p2.filas.find(f=>f.accion==='ERROR').error,/duplicada/);
  await rechaza(imp.aplicar(a,L2.id,{clave:clave(),planHuella:p2.huella}),409,/No se aplicó ningún cambio/);
  assert.equal(await docentesDe(dni(5)),0,'I11 la fila válida tampoco se aplicó');
  const fallida=await db.importacionAplicacion.findFirstOrThrow({where:{loteId:L2.id}});
  assert.equal(fallida.estado,'ERROR'); assert.equal(await db.importacionCambio.count({where:{aplicacionId:fallida.id}}),0);
  const L2b=await imp.obtener(a,L2.id);
  assert.equal(L2b.items.find(i=>i.dni===dni(1)).estado,'CONFLICTO');
  assert.equal(L2b.estado,'ANALIZADO');
  const {r:r2}=await aplicarPlan(L2b);
  assert.equal(r2.aplicacion.estado,'APLICADO'); assert.equal(await docentesDe(dni(5)),1,'tras revisar, se aplica lo válido');
  console.log('I11 OK');

  // ── I12: modo parcial autorizado, recibos y reintento seguro ──
  const L3=await imp.analizarPlanilla(a,await planilla('MAYO 2026','mayo 2026',[
    fila('ZETA, Seis',dni(6),4,'I','0400/26 (04/05/26 - Cont)','Geografía','1','PEP'),
    fila('BETA, Dos',dni(2),3,'T','0401/26 (04/05/26 - Cont)','Didáctica General','1°1','LIB'),
  ],{nombre:'i12.xlsx'}));
  const p3=await imp.plan(a,L3.id);
  await rechaza(imp.aplicar(a,L3.id,{clave:clave(),planHuella:p3.huella,modo:'PARCIAL'}),400,/autorización explícita/);
  const k3=clave();
  const r3=await imp.aplicar(a,L3.id,{clave:k3,planHuella:p3.huella,modo:'PARCIAL',motivo:'Volumen sintético: autorización de prueba'});
  assert.equal(r3.aplicacion.estado,'PARCIAL'); assert.equal(r3.aplicados,1); assert.equal(r3.errores.length,1);
  assert.equal(r3.lote.estado,'PARCIAL','nunca APLICADO con errores');
  const recibos3=await db.importacionCambio.findMany({where:{aplicacionId:r3.aplicacion.id}});
  assert.equal(recibos3.filter(c=>c.operacion==='CONFLICT').length,1,'recibo por fila fallida');
  const otra3=await imp.aplicar(a,L3.id,{clave:k3,planHuella:p3.huella,modo:'PARCIAL',motivo:'Volumen sintético: autorización de prueba'});
  assert.equal(otra3.aplicacion.id,r3.aplicacion.id); assert.equal(await docentesDe(dni(6)),1,'reintento sin duplicar');
  // Interrupción: la aplicación quedó APLICANDO (corte del proceso); la misma clave la reanuda y termina.
  const L4=await imp.analizarPlanilla(a,await planilla('MAYO 2026','mayo 2026',[
    fila('ETA, Siete',dni(7),4,'I','0500/26 (04/05/26 - Cont)','Música','1','PEP'),
    fila('THETA, Ocho',dni(8),4,'I','0501/26 (04/05/26 - Cont)','Arte','1','PEP'),
  ],{nombre:'i12b.xlsx'}));
  const p4=await imp.plan(a,L4.id);
  const k4=clave();
  await db.importacionLote.update({where:{id:L4.id},data:{estado:'APLICANDO',version:{increment:1}}});
  await db.importacionAplicacion.create({data:{institucionId:inst.id,loteId:L4.id,tipo:'APLICACION',modo:'PARCIAL',clave:k4,planHuella:p4.huella,
    estado:'APLICANDO',motivo:'Corte simulado',actorId:usuario.id}});
  const r4=await imp.aplicar(a,L4.id,{clave:k4,planHuella:p4.huella,modo:'PARCIAL',motivo:'Corte simulado'});
  assert.equal(r4.aplicacion.estado,'APLICADO'); assert.equal(r4.aplicados,2); assert.equal(r4.lote.estado,'APLICADO');
  assert.equal(await docentesDe(dni(7))+await docentesDe(dni(8)),2);
  // La operación interrumpida solo aprobó la primera fila. El reintento no debe absorber la siguiente.
  const bloques=await imp.analizarPlanilla(a,await planilla('MAYO 2026','mayo 2026',[
    fila('BLOQUE, Primero',dni(101),4,'I','0510/26 (04/05/26 - Cont)','Práctica I','1','PEP'),
    fila('BLOQUE, Segundo',dni(102),4,'I','0511/26 (04/05/26 - Cont)','Práctica II','1','PEP'),
  ]));
  const claveBloque=clave(), planBloque=await imp.plan(a,bloques.id);
  await db.importacionLote.update({where:{id:bloques.id},data:{estado:'APLICANDO',version:{increment:1}}});
  await db.importacionAplicacion.create({data:{institucionId:inst.id,loteId:bloques.id,tipo:'APLICACION',modo:'PARCIAL',
    clave:claveBloque,planHuella:planBloque.huella,estado:'APLICANDO',motivo:'Corte entre bloques',actorId:usuario.id,
    resultado:{seleccion:[planBloque.filas[0].id]}}});
  const operacion={clave:claveBloque,planHuella:planBloque.huella,modo:'PARCIAL'};
  const primero=await imp.aplicar(a,bloques.id,operacion);
  assert.equal(primero.aplicados,1);
  assert.equal(primero.pendientes,1);
  assert.equal(primero.lote.estado,'PARCIAL');
  assert.equal((await imp.aplicar(a,bloques.id,operacion)).aplicacion.id,primero.aplicacion.id);
  assert.equal(await docentesDe(dni(102)),0);
  const segundo=await aplicarPlan(bloques);
  assert.equal(segundo.p.filas.length,1);
  assert.equal(segundo.p.filas[0].id,planBloque.filas[1].id);
  assert.equal(segundo.r.lote.estado,'APLICADO');
  assert.equal(await docentesDe(dni(102)),1);
  console.log('I12 OK');

  // ── I13 + I14: plan obsoleto y lote multimes con un mes cerrado (enero: aún sin designaciones activas) ──
  const L7=await imp.analizarPlanilla(a,await planilla('MAYO 2026','mayo 2026',[
    fila('LAMBDA, Once',dni(12),4,'I','0800/25 (01/12/25 - Cont)','Biología','1','PEP'),
    fila('MU, Doce',dni(13),4,'I','0801/26 (04/05/26 - Cont)','Química','2','PEP'),
  ],{nombre:'i14.xlsx'}));
  const antes=await imp.plan(a,L7.id);
  assert.equal(antes.totales.errores,0);
  await cierres.cerrar(a,{anio:2026,mes:1,version:0,motivo:'Cierre sintético SPEC-005',confirmarAdvertencias:true});
  await rechaza(imp.aplicar(a,L7.id,{clave:clave(),planHuella:antes.huella}),409,/plan cambió/);
  const p7=await imp.plan(a,L7.id);
  assert.notEqual(p7.huella,antes.huella,'I13 el cierre invalida el plan');
  const lam=p7.filas.find(f=>f.accion==='ERROR');
  assert.match(lam.error,/El mes 2026-01 está cerrado/,'I14 el guard alcanza a todos los meses afectados (alta en diciembre, enero cerrado)');
  assert.equal(p7.filas.filter(f=>f.accion==='CREAR').length,1);
  await rechaza(imp.aplicar(a,L7.id,{clave:clave(),planHuella:p7.huella}),409,/No se aplicó ningún cambio/);
  assert.equal(await docentesDe(dni(12))+await docentesDe(dni(13)),0,'sin bypass ni aplicación parcial opaca');
  // Corrección de una fila → nueva versión → el plan anterior queda obsoleto.
  const mu=(await imp.obtener(a,L7.id)).items.find(i=>i.dni===dni(13));
  const pPrev=await imp.plan(a,L7.id);
  await imp.corregir(a,L7.id,mu.id,{version:mu.version,apellido:'MU',nombre:'Doce',evidencia:'Acta sintética'});
  await rechaza(imp.aplicar(a,L7.id,{clave:clave(),planHuella:pPrev.huella}),409,/plan cambió/);
  const enero=await db.cierreMensual.findFirstOrThrow({where:{institucionId:inst.id,anio:2026,mes:1}});
  await cierres.reabrir(a,enero.id,{version:enero.version,motivo:'Reapertura sintética SPEC-005'});
  console.log('I13 I14 OK');

  // ── I08: ejemplo de un año anterior ──
  const L8=await imp.analizarPlanilla(a,await planilla('MARZO 2025','marzo 2025',[
    fila('IOTA, Nueve',dni(10),4,'I','0600/25 (03/03/25 - Cont)','Ética','1','PEP'),
  ],{nombre:'ejemplo-2025.xlsx'}));
  assert.equal(L8.periodoFuente,'2025-03');
  const p8=await imp.plan(a,L8.id);
  assert.equal(p8.requiereAutorizacion,true);
  await rechaza(imp.aplicar(a,L8.id,{clave:clave(),planHuella:p8.huella}),409,/sin autorización acreditada/);
  assert.equal(await docentesDe(dni(10)),0,'I08 no se aplica como histórico sin autorización');
  const r8=await imp.aplicar(a,L8.id,{clave:clave(),planHuella:p8.huella,autorizacion:'Acta sintética de autorización N° 1'});
  assert.equal(r8.aplicacion.autorizacion,'Acta sintética de autorización N° 1');
  console.log('I08 OK');

  // ── I10: dos aplicaciones simultáneas ──
  const L5=await imp.analizarPlanilla(a,await planilla('MAYO 2026','mayo 2026',[
    fila('KAPPA, Diez',dni(11),4,'I','0700/26 (04/05/26 - Cont)','Literatura','1','PEP'),
  ],{nombre:'i10.xlsx'}));
  const p5=await imp.plan(a,L5.id);
  const dos=await Promise.allSettled([imp.aplicar(a,L5.id,{clave:clave(),planHuella:p5.huella}),imp.aplicar(a,L5.id,{clave:clave(),planHuella:p5.huella})]);
  assert.equal(dos.filter(x=>x.status==='fulfilled').length,1,'una efectiva');
  assert.equal(dos.find(x=>x.status==='rejected').reason.status,409);
  assert.equal(await docentesDe(dni(11)),1);
  assert.equal(await db.importacionAplicacion.count({where:{loteId:L5.id,estado:'APLICADO'}}),1);
  console.log('I10 OK');

  // ── I15: compensación sin cambios posteriores ──
  const ap5=await db.importacionAplicacion.findFirstOrThrow({where:{loteId:L5.id,estado:'APLICADO'}});
  const kappa=await db.docente.findFirstOrThrow({where:{institucionId:inst.id,dni:dni(11)}});
  const v5=await imp.compensacionPrevia(a,ap5.id);
  assert.equal(v5.conflictos,0); assert.equal(v5.totales.eliminar,3);
  assert.ok(v5.entidades.some(e=>e.accion==='CONSERVAR' && e.entidad==='espacio'),'el catálogo se conserva');
  await protegida(db.$executeRaw`DELETE FROM docentes WHERE id=${kappa.id}`);
  await rechaza(imp.compensar(a,ap5.id,{clave:clave(),huella:'0'.repeat(64),motivo:'Carga sintética errónea'}),409,/vista previa/);
  const kc=clave();
  const c5=await imp.compensar(a,ap5.id,{clave:kc,huella:v5.huella,motivo:'Carga sintética errónea'});
  assert.equal(c5.compensacion.estado,'APLICADO'); assert.equal(c5.compensacion.compensaId,ap5.id);
  assert.equal(c5.lote.estado,'COMPENSADO'); assert.equal(c5.lote.items[0].estado,'COMPENSADO');
  assert.equal(await docentesDe(dni(11)),0); assert.equal(await db.designacion.count({where:{docenteId:kappa.id}}),0);
  const del=await db.importacionCambio.findMany({where:{aplicacionId:c5.compensacion.id}});
  assert.deepEqual(del.map(c=>c.entidad).sort(),['designacion','docente','item','periodo']);
  assert.ok(del.every(c=>c.operacion==='DELETE'));
  assert.equal((await imp.compensar(a,ap5.id,{clave:kc,huella:v5.huella,motivo:'Carga sintética errónea'})).compensacion.id,c5.compensacion.id,'repetición idempotente');
  await rechaza(imp.compensar(a,ap5.id,{clave:clave(),huella:v5.huella,motivo:'Otra vez'}),409,/compensada|Solo se compensa/);
  assert.equal(await db.importacionAplicacion.count({where:{compensaId:ap5.id}}),1,'una sola compensación');
  assert.ok(await db.importacionLote.findUnique({where:{id:L5.id}}),'el lote original se conserva');
  assert.equal((await db.importacionItem.findFirstOrThrow({where:{loteId:L5.id}})).original.dni,dni(11),'evidencia original intacta');
  assert.ok(await db.auditoria.findFirst({where:{accion:'COMPENSAR_IMPORTACION',entidadId:L5.id}}),'auditada');
  await protegida(db.$executeRaw`UPDATE importaciones_items SET estado='APLICADO' WHERE lote_id=${L5.id}`);
  console.log('I15 OK');

  // ── I16: cambio posterior o dependencia → conflicto sin sobrescritura ──
  const beta=await db.docente.findFirstOrThrow({where:{institucionId:inst.id,dni:dni(2)}});
  await db.docente.update({where:{id:beta.id},data:{cuil:'20-'+dni(2)+'-3'}});
  await db.contacto.create({data:{docenteId:alfa.id,tipo:'EMAIL',valor:'alfa@prueba.invalid'}});
  const v1=await imp.compensacionPrevia(a,ap1.id);
  assert.ok(v1.conflictos>=2);
  assert.ok(v1.entidades.some(e=>e.entidadId===beta.id && /Modificado/.test(e.conflicto)));
  assert.ok(v1.entidades.some(e=>e.entidadId===alfa.id && /otros registros/.test(e.conflicto)));
  await rechaza(imp.compensar(a,ap1.id,{clave:clave(),huella:v1.huella,motivo:'Intento con dependencias'}),409,/no se sobrescribe/);
  assert.equal(await docentesDe(dni(1))+await docentesDe(dni(2)),2,'nada se eliminó');
  assert.equal(await db.importacionAplicacion.count({where:{compensaId:ap1.id}}),0);
  console.log('I16 OK');

  // ── Compensación bajo el mismo guard de cierre (institución aparte: un horario acreditado permite cerrar el mes) ──
  const inst2=await db.institucion.create({data:{nombre:'Instituto Sintético SPEC-005 B '+sufijo,codigo:'T5'+sufijo,tipoGestion:'PUBLICA'}});
  const usuario2=await db.usuario.create({data:{institucionId:inst2.id,email:`spec005b-${sufijo.toLowerCase()}@prueba.invalid`,passwordHash:'x',nombre:'Prueba',apellido:'Sintética B'}});
  const a2={...a,institucionId:inst2.id,usuarioId:usuario2.id,email:usuario2.email};
  await db.carrera.create({data:{institucionId:inst2.id,sigla:'PEP',nombre:'Carrera sintética PEP'}});
  const Lm=await imp.analizarPlanilla(a2,await planilla('MAYO 2026','mayo 2026',[fila('NU, Trece',dni(14),4,'I','0900/26 (04/05/26 - Cont)','Ética','1','PEP')],{nombre:'cierre.xlsx'}));
  const pm=await imp.plan(a2,Lm.id);
  const rm=await imp.aplicar(a2,Lm.id,{clave:clave(),planHuella:pm.huella});
  const gNu=await db.designacion.findFirstOrThrow({where:{docente:{institucionId:inst2.id,dni:dni(14)}}});
  await app.get(CargosService).horario(a2,gNu.id,{desde:'2026-05-04',version:0,motivo:'Designación sintética sin franjas',horarios:[]});
  await cierres.cerrar(a2,{anio:2026,mes:5,version:0,motivo:'Cierre sintético SPEC-005',confirmarAdvertencias:true});
  const vm=await imp.compensacionPrevia(a2,rm.aplicacion.id);
  assert.ok(vm.entidades.some(e=>e.entidad==='periodo' && /2026-05 está cerrado: solicite la reapertura/.test(e.conflicto??'')),'pide reapertura');
  await rechaza(imp.compensar(a2,rm.aplicacion.id,{clave:clave(),huella:vm.huella,motivo:'Con mes cerrado'}),409,/no se sobrescribe/);
  // Sin el servicio: el trigger de la base tampoco permite borrar el período de un mes cerrado.
  const pNu=await db.periodoDesignacion.findFirstOrThrow({where:{designacionId:gNu.id}});
  await assert.rejects(db.$transaction(async tx=>{
    const c=await tx.importacionAplicacion.create({data:{institucionId:inst2.id,loteId:Lm.id,tipo:'COMPENSACION',modo:'ATOMICO',clave:clave(),planHuella:'h',
      estado:'APLICANDO',motivo:'Intento directo',actorId:usuario2.id,compensaId:rm.aplicacion.id}});
    await tx.importacionCambio.create({data:{aplicacionId:c.id,entidad:'periodo',entidadId:pNu.id,operacion:'DELETE'}});
    await tx.periodoDesignacion.delete({where:{id:pNu.id}});
  }),e=>/MES_CERRADO 2026-05/.test(e.message));
  assert.ok(await db.periodoDesignacion.findUnique({where:{id:pNu.id}}));
  console.log('compensación con mes cerrado OK');

  // ── I19: acceso cruzado ──
  const otraInst=await db.institucion.create({data:{nombre:'Otra institución sintética '+sufijo,codigo:'O5'+sufijo,tipoGestion:'PUBLICA'}});
  const b={...a,institucionId:otraInst.id};
  await rechaza(imp.obtener(b,L1.id),404);
  await rechaza(imp.plan(b,L1.id),404);
  await rechaza(imp.aplicar(b,L1.id,{clave:clave(),planHuella:p1.huella}),404);
  await rechaza(imp.aplicaciones(b,L1.id),404);
  await rechaza(imp.cambios(b,ap1.id,{}),404);
  await rechaza(imp.compensacionPrevia(b,ap1.id),404);
  await rechaza(imp.compensar(b,ap1.id,{clave:clave(),huella:v1.huella,motivo:'Ajeno'}),404);
  await rechaza(imp.aplicar(b,L1.id,{clave:k1,planHuella:p1.huella}),404,null);
  console.log('I19 OK');

  // ── I17/I20 en constancias: diagnóstico explícito por archivo ──
  const docxActivo=await (async()=>{ const zz=new JSZip(); zz.file('[Content_Types].xml','<Types/>'); zz.file('word/document.xml','<w:document/>');
    zz.file('word/vbaProject.bin','x'); return zz.generateAsync({type:'nodebuffer',compression:'DEFLATE'}); })();
  const Lc=await imp.analizarConstancias(a,[
    {originalname:'escaneo.pdf',buffer:Buffer.from('%PDF-1.7\n'),size:9},
    {originalname:'vieja.doc',buffer:Buffer.from([0xd0,0xcf,0x11,0xe0,0,0]),size:6},
    {originalname:'macro.docx',buffer:docxActivo,size:docxActivo.length},
  ]);
  const prob=Lc.items.map(i=>i.problemas.join(' '));
  assert.ok(prob.some(p=>/Formato no soportado: PDF.*OCR/.test(p)));
  assert.ok(prob.some(p=>/Formato no soportado: Word 97-2003/.test(p)));
  assert.ok(prob.some(p=>/Rechazado por seguridad: Contenido activo/.test(p)));
  assert.ok(Lc.items.every(i=>i.estado==='CONFLICTO' && i.datos.constancia===null),'sin extracción inventada');
  console.log('I17 I20 constancias OK');

  const lista=await imp.aplicaciones(a,L1.id);
  assert.ok(lista.every(x=>x.clave===undefined),'la clave idempotente no se expone en el historial');
  console.log('FIN importacion005');
}

prueba().catch(e=>{ console.error(e); process.exit(1); });
