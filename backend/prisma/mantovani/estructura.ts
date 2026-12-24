import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hash } from 'bcryptjs';
import { SituacionRevista } from '@prisma/client';
import { P, PERMISOS, permisosIniciales } from '../../src/common/permisos';
import { passwordValida } from '../../src/modules/auth/auth.dto';
import { UsuariosService } from '../../src/modules/usuarios/usuarios.service';
import { CargosService } from '../../src/modules/cargos/cargos.service';
import { DocentesService } from '../../src/modules/docentes/docentes.service';
import { guardarEvento } from '../../src/modules/asistencias/calendario';
import { AuditoriaService } from '../../src/modules/auditoria/auditoria.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { actor, correo, datos, fecha, Servicios } from './base';

async function usuarios(db: PrismaService, app: Servicios, institucionId:string) {
  const cuentas:Record<string,string> = JSON.parse(readFileSync('cuentas.json','utf8'));
  const password = (rol:string) => {
    const valor = cuentas[correo(rol)];
    assert(valor && passwordValida(valor));
    return valor;
  };
  // Bootstrap reservado de ADMIN, con la misma exclusión de autoridades que el seed del proyecto.
  for (const p of Object.values(PERMISOS)) {
    const actual = await db.permiso.upsert({where:{codigo:p.codigo}, create:p, update:{}});
    assert(actual.modulo === p.modulo && actual.descripcion === p.descripcion);
  }
  const rol = await db.rol.create({data:{institucionId,codigo:'ADMIN',nombre:'Administración DEMO',sistema:true,
    permisos:{create:permisosIniciales.map(codigo=>({permiso:{connect:{codigo}}}))}}});
  await db.usuario.create({data:{institucionId,email:correo('ADMIN'),nombre:'Administración',apellido:'DEMO',
    debeCambiarPassword:true,passwordHash:await hash(password('ADMIN'),12),roles:{create:{rolId:rol.id}}}});
  const admin = await actor(db,'ADMIN');
  const u = app.get(UsuariosService);
  const matriz = {
    SECRETARIA:[P.DOCENTES_VER,P.DOCENTES_GESTIONAR,P.CARGOS_GESTIONAR,P.ASISTENCIA_REGISTRAR,
      P.ASISTENCIA_VER,P.LICENCIAS_CARGAR,P.LICENCIAS_VER_TODAS,P.REPORTES_VER,P.CIERRES_VER,
      P.CIERRES_CERRAR,P.IMPORTACION_APLICAR],
    DIRECTIVO:[P.DOCENTES_VER,P.LICENCIAS_VER_TODAS,P.AUTORIZACIONES_DECIDIR,P.CIERRES_VER,P.CIERRES_REABRIR],
    CONSULTA:[P.ASISTENCIA_VER],
  };
  for (const [codigo,permisos] of Object.entries(matriz)) {
    const r = await u.guardarRol(admin,{codigo,nombre:codigo+' DEMO',permisos});
    await u.crear(admin,{email:correo(codigo),nombre:codigo,apellido:'DEMO',password:password(codigo),rolIds:[r.id]});
  }
  return admin;
}

export async function estructura(db: PrismaService, app: Servicios) {
  const [i] = datos.instituciones;
  const {id:institucionId} = await db.institucion.create({data:{codigo:'MANTODEMO',nombre:i.nombre,
    cue:i.cue,cuof:i.cuof,region:i.region,localidad:i.localidad,jurisdiccion:i.provincia,tipoGestion:'PUBLICA',nivel:'Superior'}});
  const sede = await db.sede.create({data:{institucionId,nombre:datos.sedes[0].nombre,principal:true}});
  const admin = await usuarios(db,app,institucionId);
  const sec = await actor(db,'SECRETARIA');
  const carreras = new Map<string,string>();
  const planes = new Map<string,string>();
  const ofertas = new Map<string,{ofertaId:string;cursoId:string;espacioCurricularId:string}>();
  for (const c of datos.carreras) {
    const r = await db.carrera.create({data:{institucionId,sedeId:sede.id,sigla:c.sigla,nombre:c.nombre}});
    carreras.set(c.id,r.id);
  }
  for (const p of datos.planes) {
    const r = await db.planEstudio.create({data:{carreraId:carreras.get(p.carreraId)!,version:p.version,
      desde:fecha(p.desde),hasta:p.hasta && fecha(p.hasta),instrumento:p.instrumento}});
    planes.set(p.id,r.id);
  }
  for (const uc of datos.unidadesCurriculares) {
    const grupo = datos.ofertas.filter(o=>o.unidadId===uc.id);
    const plan = datos.planes.find(p=>p.id===grupo[0].planId)!;
    const espacio = await db.espacioCurricular.create({data:{institucionId,codigo:uc.id,nombre:uc.nombre,
      carreraId:carreras.get(plan.carreraId)!,anioCarrera:grupo[0].anioCarrera}});
    const unidad = await db.planUnidadCurricular.create({data:{planId:planes.get(plan.id)!,espacioId:espacio.id}});
    for (const o of grupo) {
      assert(o.sedeId === datos.sedes[0].id && o.planId === plan.id);
      const clave = {institucionId,cicloLectivo:o.ciclo,anio:o.anioCarrera,division:o.comision,turno:'MANANA' as const};
      const curso = await db.curso.upsert({where:{institucionId_cicloLectivo_anio_division_turno:clave},
        update:{},create:{...clave,nombre:o.anioCarrera+'° '+o.comision}});
      const oferta = await db.ofertaAcademica.create({data:{unidadId:unidad.id,sedeId:sede.id,cursoId:curso.id}});
      ofertas.set(o.id,{ofertaId:oferta.id,cursoId:curso.id,espacioCurricularId:espacio.id});
    }
  }
  const personas = new Map<string,string>();
  for (const [n,p] of datos.personal.entries()) {
    // Rango de fixtures005b.mjs. El analizador elimina cifras del nombre: la letra evita homónimos.
    const docente = await app.get(DocentesService).crear(sec,{legajo:p.identificadorExterno,dni:String(93000001+n),
      apellido:p.apellido,nombre:p.nombre+' '+String.fromCharCode(65+n),email:p.email,fechaIngreso:'2026-02-01'});
    personas.set(p.id,docente.id);
  }
  const cargos = app.get(CargosService);
  const tipos = new Map<string,string>();
  for (const c of [...datos.cargos,{id:'HC-DEMO',nombre:'Horas cátedra (demo)'}]) {
    const t = await cargos.guardarCargo(sec,{codigo:c.id,nombre:c.nombre,tipo:c.id==='HC-DEMO'?'HORAS_CATEDRA':'CARGO'});
    tipos.set(c.id,t.id);
  }
  await db.reglaCarga.create({data:{institucionId,desde:fecha('2026-02-01'),hasta:fecha(datos.metadata.fechaCorte),umbral:32,bloquear:true}});
  const designaciones = new Map<string,string>();
  const periodos = new Map<string,string>();
  const horarios = new Map<string,string>();
  for (const d of datos.designaciones) {
    const [p,...resto] = datos.periodosDesignacion.filter(x=>x.designacionId===d.id);
    const oferta = d.ofertaId ? ofertas.get(d.ofertaId) : undefined;
    const g = await cargos.crearDesignacion(sec,{docenteId:personas.get(d.agenteId)!,cargoId:tipos.get(d.cargoId??'HC-DEMO')!,
      sedeId:sede.id,...oferta,fechaDesde:p.desde,fechaHasta:p.hasta??undefined,instrumentoNumero:p.instrumento,
      horasCatedra:p.horasCatedra??undefined,situacionRevista:p.revista as SituacionRevista});
    designaciones.set(d.id,g.id);
    periodos.set(p.id,(await db.periodoDesignacion.findFirstOrThrow({where:{designacionId:g.id}})).id);
    for (const r of resto) {
      const nuevo = await cargos.agregarPeriodo(sec,g.id,{alta:r.desde,baja:r.hasta??undefined,dispAlta:r.instrumento,
        horas:r.horasCatedra??undefined,revista:r.revista as SituacionRevista,ofertaId:oferta?.ofertaId});
      periodos.set(r.id,nuevo.id);
    }
  }
  for (const h of datos.horarios) {
    const p = datos.periodosDesignacion.find(x=>x.id===h.periodoId)!;
    const id = designaciones.get(p.designacionId)!;
    const version = await db.edicionHorario.count({where:{designacionId:id}});
    const e = await cargos.horario(admin,id,{desde:h.desde,motivo:h.nota,version,
      horarios:[{diaSemana:h.diaSemanaISO,horaDesde:h.inicio,horaHasta:h.fin,unidad:'MINUTOS'}]});
    horarios.set(h.id,e.horarios[0].id);
  }
  for (const c of datos.calendario) {
    await guardarEvento(db,app.get(AuditoriaService),admin,{fecha:c.desde,fechaHasta:c.hasta,
      descripcion:c.tipo+' DEMO',tipo:c.tipo as 'RECESO'|'ASUETO',sedeId:sede.id});
  }
  return {admin,sec,personas,designaciones,periodos,horarios,ofertas};
}
export type Referencias = Awaited<ReturnType<typeof estructura>>;
