import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { P } from '../../src/common/permisos';
import { UsuariosService } from '../../src/modules/usuarios/usuarios.service';
import { AutorizacionesService } from '../../src/modules/autorizaciones/autorizaciones.service';
import { CatalogoService } from '../../src/modules/licencias/catalogo.service';
import { parsearRegla } from '../../src/modules/nomenclador/regla.schema';
import { PrismaService } from '../../src/prisma/prisma.service';
import { actor, correo, fecha, Servicios } from './base';

// El cargador ya verificó la marca, el rol, el host y la huella del fixture original.
export async function jornada(db: PrismaService, app: Servicios) {
  assert(process.env.CONFIRMAR_DESTINO === '127.0.0.1:55458/impulso_mantovani_demo008');
  const admin = await actor(db,'ADMIN');
  const usuarios = app.get(UsuariosService);
  const rol = await usuarios.guardarRol(admin,{ codigo:'RECEPCION', nombre:'Recepción DEMO',
    permisos:[P.LICENCIAS_REVISAR,P.LICENCIAS_VER_TODAS] });
  const email = correo('RECEPCION');
  await usuarios.crear(admin,{email, nombre:'Recepción',apellido:'DEMO',rolIds:[rol.id],
    password:JSON.parse(readFileSync('cuentas.json','utf8'))[email]});
  const director = await actor(db,'DIRECTIVO');
  const circuito = await app.get(AutorizacionesService).guardarCircuito(admin,{
    nombre:'Circuito de práctica · NO OFICIAL', activo:true,
    pasos:[{orden:1,nombre:'Revisión DEMO',rolId:director.roles[0].id}],
  });
  const inicio = '2026-02-01';
  const regimen = await app.get(CatalogoService).guardarRegimen(admin,{
    codigo:'DEMO-008',nombre:'Práctica Mantovani · NO OFICIAL',tipoGestion:'PUBLICA',vigenteDesde:inicio,activo:true,
  });
  for (const [n,nombre] of ['Práctica general','Práctica para titular'].entries()) {
    const codigo = 'ENSAYO-'+(n+1);
    const etiqueta = nombre+' · DEMO NO OFICIAL';
    const motivo = await db.motivoLicencia.create({data:{regimenId:regimen.id,codigo,numero:n+1,agrupacion:2,nombre:etiqueta}});
    await db.tipoLicencia.create({data:{regimenId:regimen.id,circuitoId:circuito.id,motivoId:motivo.id,codigo,
      nombre:etiqueta,categoria:'OTRA',formaComputo:'DIAS_CORRIDOS',documentacionRequerida:[],vigenteDesde:fecha(inicio)}});
    const revistas = n ? ['TITULAR'] as const : [] as const;
    const nota = 'Ejercicio sintético sin valor normativo. No emite disposición.';
    const definicion = parsearRegla({revista:[...revistas],unidad:'CORRIDOS',periodoTope:'ANIO_CALENDARIO',
      tope:null,alcanceCargos:'SELECCION',autoridad:'DIRECTOR',nota});
    await db.varianteLicencia.create({data:{motivoId:motivo.id,numero:1,codigo:codigo+'-A',
      denominacion:etiqueta,revistas:[...revistas],reglas:{create:{version:1,vigenciaDesde:fecha(inicio),
        definicion,nota,creadaPorId:admin.usuarioId}}}});
  }
  await db.auditoria.create({data:{accion:'DEMO_MANTOVANI_008',entidad:'demo',entidadId:regimen.id,
    institucionId:admin.institucionId,usuarioId:admin.usuarioId}});
}
