// Solo pruebas con el guard de SPEC-001B. Las fuentes y las identidades son sintéticas.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { contrato, AcreditacionService } = require('../dist/modules/secretaria/documentos/acreditacion.service');
const { P } = require('../dist/common/permisos');
const verificar = require('./destino.cjs');

function evidencia(tipo, extra = {}) {
  return { tipo, ...contrato(tipo), titulo:'Fixture SPEC-004B', version:'Ensayo 1', autoridad:'Autoridad sintética',
    referencia:'Acta ficticia 1/26', seccion:'Anexo de prueba', ambito:'Institución de laboratorio',
    procedencia:'Archivo interno de ensayos', fundamento:'Validación sintética para pruebas', desde:'2026-01-01', ...extra };
}

async function prepararPrueba(app,db,a) {
  await verificar(db);
  const servicio = app.get(AcreditacionService);
  const usuario = await db.usuario.create({data:{institucionId:a.institucionId,email:randomUUID()+'@prueba.invalid',
    apellido:'Prueba',nombre:'Revisor',passwordHash:'x'}});
  const revisor = {...a, usuarioId:usuario.id,email:usuario.email,permisos:[P.DOCUMENTOS_REVISAR]};
  const decidir = (r,estado,extra={})=>servicio.decidir(estado==='REVISADA'?revisor:a,r.id,{estado,fundamento:'Evidencia ficticia',...extra});
  const activar = async dto=>{
    const inicio=await servicio.preparar(a,dto);
    assert.equal(inicio.estado,'PENDIENTE_REVISION');
    const revisada=await decidir(inicio,'REVISADA');
    const aprobada=await decidir(revisada,'ACREDITADA');
    const activa=await decidir(aprobada,'ACTIVA');
    assert.equal(activa.sintetica,true);
    assert.equal(await db.auditoria.count({where:{entidad:'revision_documental', entidadId:{in:[inicio.id,revisada.id,aprobada.id,activa.id]}}}),4);
    return activa;
  };
  return {servicio,decidir,activar,revisor};
}

// Configura un período histórico sin licencias para verificar el circuito por HTTP.
async function escenarioHttp() {
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require('../dist/app.module');
  const { PrismaService } = require('../dist/prisma/prisma.service');
  const app=await NestFactory.createApplicationContext(AppModule,{logger:false});
  try {
    const db=app.get(PrismaService);
    await verificar(db);
    const u=await db.usuario.findUniqueOrThrow({where:{email:'admin@demo.edu.ar'}});
    const institucionId=u.institucionId;
    const a={institucionId,usuarioId:u.id,email:u.email,permisos:[P.DOCUMENTOS_PREPARAR,P.DOCUMENTOS_ACREDITAR,P.DOCUMENTOS_ACTIVAR],roles:[]};
    const {activar}=await prepararPrueba(app,db,a);
    await db.institucion.update({where:{id:institucionId},data:{nombreAutoridad:'Autoridad sintética',cuof:'0099'}});
    const desde='2011-06-01',hasta='2011-06-30';
    const regimen=await db.regimenLicencia.create({data:{institucionId,codigo:'LAB-'+randomUUID(),nombre:'Régimen ficticio',tipoGestion:'PUBLICA',vigenteDesde:new Date(desde)}});
    const motivo=await db.motivoLicencia.create({data:{regimenId:regimen.id,agrupacion:2,numero:1,codigo:'2.1',nombre:'Ensayo',planillaIL:'IL2'}});
    const codigo='002/A';
    const variante=await db.varianteLicencia.create({data:{motivoId:motivo.id,numero:1,codigo,encuadreLegal:'1 A',revistas:['TITULAR']}});
    const modelo=await db.reglaVariante.findFirstOrThrow({where:{variante:{motivo:{planillaIL:'IL2'}}}});
    const regla=await db.reglaVariante.create({data:{varianteId:variante.id,version:1,vigenciaDesde:new Date(desde),definicion:modelo.definicion}});
    await activar(evidencia('IL2',{desde,hasta}));
    await activar(evidencia('IL2',{desde,hasta,codigo,articulo:'1 A',reglaId:regla.id,escalafon:'DOCENTE'}));
  } finally {await app.close()}
}
module.exports={prepararPrueba,evidencia,escenarioHttp};
