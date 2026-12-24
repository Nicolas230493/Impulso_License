import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Workbook } from 'exceljs';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AsistenciasService } from '../../src/modules/asistencias/asistencias.service';
import { Fila, proyectarObligaciones, totales } from '../../src/modules/asistencias/obligaciones';
import { segmentar } from '../../src/modules/cargos/tramos';
import { CierresService } from '../../src/modules/cierres/cierres.service';
import { diasPorMes } from '../../src/modules/cierres/periodo';
import { CatalogoService } from '../../src/modules/licencias/catalogo.service';
import { SolicitudesService } from '../../src/modules/licencias/solicitudes.service';
import { DocumentosService, dibujarIL } from '../../src/modules/secretaria/documentos/documentos.service';
import { generarPdf } from '../../src/modules/secretaria/documentos/pdf';
import { ImportacionService } from '../../src/modules/secretaria/importacion/importacion.service';
import { datos, fecha, Servicios } from './base';
import { Referencias } from './estructura';

export async function asistencia(db: PrismaService, app: Servicios, ref: Referencias) {
  const servicio = app.get(AsistenciasService);
  const dias = [...new Set(datos.obligaciones.map(o=>o.fecha))].sort();
  const seleccionar = async () => {
    const muestra = new Map<string,Fila>();
    for (const dia of dias) {
      const filas = await proyectarObligaciones(db,ref.sec.institucionId,fecha(dia),fecha(dia));
      for (const o of datos.obligaciones.filter(o=>o.fecha===dia)) {
        const f = filas.find(x=>x.horario?.id===ref.horarios.get(o.horarioId));
        assert(f?.registrable && f.aplica && !f.conflictos.length && f.obligacionId);
        assert(f.periodoId===ref.periodos.get(o.periodoId) && f.horario?.horaDesde===o.inicio && f.horario.horaHasta===o.fin);
        muestra.set(o.id,f);
      }
    }
    assert(new Set([...muestra.values()].map(f=>f.obligacionId)).size===90);
    return muestra;
  };
  const muestra = await seleccionar();
  let probado = false;
  for (const dia of dias) {
    const registros = datos.asistencia.filter(r=>muestra.get(r.obligacionId)!.fecha===dia).map(r=>{
      const f = muestra.get(r.obligacionId)!;
      return {designacionId:f.designacionId,obligacionId:f.obligacionId!,version:0,
        estado:r.estado as 'PRESENTE'|'AUSENTE',tardanza:r.tardanzaMinutos};
    });
    if (!registros.length) continue;
    const lote = {fecha:dia,clave:randomUUID(),registros};
    if (!probado && registros.length >= 2) {
      const invalidos = [...registros];
      invalidos[1] = {...invalidos[1],tardanza:1440};
      await assert.rejects(servicio.lote(ref.sec,{...lote,registros:invalidos}), /Fila 2.*duración/);
      assert(await db.asistencia.count({where:{fecha:fecha(dia)}})===0);
      assert(!await db.reciboAsistencia.count({where:{clave:lote.clave}}));
      probado = true;
    }
    await servicio.lote(ref.sec,lote);
  }
  const t = totales([...(await seleccionar()).values()]);
  assert(probado && t.registradas===85 && t.pendientes===5 && t.ausentes===8 && t.presentes===77);
  assert(t.tardanzaMin===30 && !t.licencias && !t.conflictos);
  console.log('Muestra comprobada: 90 obligaciones, 77 presentes, 8 ausentes, 5 pendientes, 30 min de tardanza. Rollback OK.');
}

export async function licencias(db: PrismaService, app: Servicios, ref: Referencias) {
  const catalogo = app.get(CatalogoService);
  const vigenteDesde = '2026-02-01';
  const regimen = await catalogo.guardarRegimen(ref.admin,{codigo:'PRUEBA',nombre:'DEMO sin normativa',
    tipoGestion:'PUBLICA',vigenteDesde,activo:false});
  const tipo = await catalogo.guardarTipo(ref.admin,{regimenId:regimen.id,codigo:'DEMO-SIN-NORMA',
    nombre:'Solo simulación · NO OFICIAL',vigenteDesde,activo:false,categoria:'OTRA',documentacionRequerida:[],
    formaComputo:'DIAS_CORRIDOS',reglas:[]});
  const solicitudes = app.get(SolicitudesService);
  for (const l of datos.licencias) {
    const designacionIds = l.designacionIds.map(k=>ref.designaciones.get(k)!);
    const periodos = await db.periodoDesignacion.findMany({where:{designacionId:designacionIds[0]}});
    const tramos = segmentar(fecha(l.desde),fecha(l.hasta),periodos);
    const dto = {docenteId:ref.personas.get(l.agenteId)!,designacionIds,tipoLicenciaId:tipo.id,
      motivo:l.id+' · NO OFICIAL',fechaDesde:l.desde,fechaHasta:l.hasta};
    if (l.soloPruebaNegativa) {
      assert(tramos[0].pendiente==='SIN_COBERTURA');
      const cancelar = new Error('Revertir caso negativo');
      await assert.rejects(db.$transaction(async tx=>{
        const s = await solicitudes.crear(ref.sec,dto,tx);
        const errores = await solicitudes.validar(tx,s);
        assert(errores.some(e=>e.includes('designaciones afectadas no está vigente')));
        throw cancelar;
      }), e=>e===cancelar);
      continue;
    }
    assert(tramos.every(t=>!t.pendiente));
    const dias = tramos.flatMap(t=>diasPorMes(fecha(t.desde),fecha(t.hasta))).map(m=>m.dias);
    assert.deepEqual(dias,l.id==='LIC-DEMO-01'?[6,5]:[4,3]);
    const s = await solicitudes.crear(ref.sec,dto);
    assert(s.estado==='BORRADOR' && s.diasComputados===dias[0]+dias[1]);
    assert((await solicitudes.validar(db,s)).some(e=>e.includes('tipo de licencia no está vigente')));
  }
}

export async function previas(app: Servicios, ref: Referencias) {
  const feb = await app.get(CierresService).preflight(ref.sec,2026,2);
  assert(feb.estado==='ABIERTO' && feb.bloqueantes.some(b=>b.codigo==='PENDIENTES_DE_REGISTRO'));
  console.log('Febrero',feb.resumen.obligaciones.programadas,'programadas',feb.bloqueantes);
  const docs = app.get(DocumentosService);
  const corte = '2026-03-31';
  const c = await docs.constancia(ref.sec,ref.personas.get('AG-DEMO-01')!,{fecha:corte,corte,vistaPrevia:true});
  const pdf = new Map([['constancia',c.buffer]]);
  for (const tipo of ['IL1','IL2'] as const) {
    const inf = await docs.il(ref.sec,tipo,2026,3);
    assert(!inf.puerta.habilitada);
    pdf.set(tipo,await generarPdf({titulo:inf.titulo,muestra:true,layout:'landscape',margin:28},
      doc=>dibujarIL(doc,inf,{borrador:true})));
  }
  return pdf;
}

export async function importar(db: PrismaService, app: Servicios, ref: Referencias) {
  const servicio = app.get(ImportacionService);
  const libro = new Workbook();
  const hoja = libro.addWorksheet('MARZO 2026');
  hoja.addRows([['DEMO NO OFICIAL'],['Mes: marzo 2026'],['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA'],
    ['Nombre y apellido','DNI','Cant. Cargo','Sit. Rev.','Disposición','Unidad Curricular','Año','Carrera','Días']]);
  const [lote] = datos.lotesPrueba;
  for (const f of lote.filas) {
    const persona = await db.docente.findUniqueOrThrow({where:{id:ref.personas.get(f.agenteId)!}});
    const o = ref.ofertas.get(f.ofertaId)!;
    const uc = await db.espacioCurricular.findUniqueOrThrow({where:{id:o.espacioCurricularId},include:{carrera:true}});
    const curso = await db.curso.findUniqueOrThrow({where:{id:o.cursoId}});
    const periodo = await db.periodoDesignacion.findFirst({where:{ofertaId:o.ofertaId,designacion:{docenteId:persona.id},
      alta:f.desde?fecha(f.desde):undefined},include:{designacion:true}});
    // La planilla compara la revista de la proyección actual. Verificar además todo el período histórico.
    if (f.id==='F1') {
      assert(periodo?.dispAlta===f.instrumento && periodo?.horas===f.horasCatedra);
      assert(periodo.baja?.toISOString().slice(0,10)===f.hasta && periodo.revista==='INTERINO');
    }
    const disp = f.desde ? f.instrumento+' ('+f.desde.split('-').reverse().join('/')+')'+
      (f.hasta?' · hasta '+f.hasta+' · INTERINO':'') : '';
    hoja.addRow([persona.apellido+', '+persona.nombre,persona.dni,f.horasCatedra,
      periodo?.designacion.situacionRevista.slice(0,1)??'',disp,uc.nombre,curso.anio+'° '+curso.division,uc.carrera!.sigla,null]);
  }
  const buffer = Buffer.from(await libro.xlsx.writeBuffer());
  const l = await servicio.analizarPlanilla(ref.sec,{buffer,size:buffer.length,originalname:lote.id+'.xlsx'});
  const filas = [...l.items].sort((a,b)=>a.fila-b.fila);
  assert.deepEqual(filas.map(f=>f.estado),['EXISTENTE','CONFLICTO','CONFLICTO']);
  assert(filas[1].problemas.some(x=>x.includes('confirme el alta')) && filas[2].problemas.some(x=>x.includes('fuera de rango')));
  const plan = await servicio.plan(ref.sec,l.id);
  assert(plan.filas.length===1 && plan.filas[0].accion==='SIN_CAMBIOS' && plan.totales.pendientes===2);
  assert(!plan.requiereAutorizacion && !plan.mesesCerrados.length && !plan.restantes);
  const pedido = {clave:randomUUID(),planHuella:plan.huella};
  const recibo = await servicio.aplicar(ref.sec,l.id,pedido);
  assert(recibo.aplicados===1 && recibo.pendientes===2 && !recibo.errores.length);
  assert((await servicio.aplicar(ref.sec,l.id,pedido)).aplicacion.id===recibo.aplicacion.id);
  assert(!await db.importacionCambio.count({where:{operacion:'CREATE'}}));
}
