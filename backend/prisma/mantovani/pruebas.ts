import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Workbook } from 'exceljs';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AsistenciasService } from '../../src/modules/asistencias/asistencias.service';
import { proyectarObligaciones } from '../../src/modules/asistencias/obligaciones';
import { CargosService } from '../../src/modules/cargos/cargos.service';
import { CierresService, huella } from '../../src/modules/cierres/cierres.service';
import { exigirMesesAbiertos } from '../../src/modules/cierres/periodo';
import { DocumentosService } from '../../src/modules/secretaria/documentos/documentos.service';
import { ImportacionService } from '../../src/modules/secretaria/importacion/importacion.service';
import { SolicitudesService } from '../../src/modules/licencias/solicitudes.service';
import { actor, fecha, servicios } from './base';

// Solo se ejecuta sobre una restauración. La planilla adicional permite probar la compensación
// de un alta real, pues F1 no creó ningún período que pueda ser compensado.
export async function probar(db: PrismaService) {
  const app = await servicios(db);
  try {
    const sec = await actor(db,'SECRETARIA'), dir = await actor(db,'DIRECTIVO'), admin = await actor(db,'ADMIN');
    const cargos = app.get(CargosService), asistencia = app.get(AsistenciasService);
    const cierres = app.get(CierresService), docs = app.get(DocumentosService);
    const imp = app.get(ImportacionService);
    const persona = async (n:number) => db.docente.findFirstOrThrow({where:{legajo:'DEMO-'+String(n).padStart(4,'0')}});
    const {id} = await persona(1);
    for (const [dia,h] of [['2026-03-15',26],['2026-03-16',32]] as const)
      assert((await cargos.cargaDocente(sec,id,dia)).maximo===h);
    const activas = async (n:number,dia:string)=>cargos.listarDesignaciones(sec,(await persona(n)).id,true,dia);
    assert((await activas(4,'2026-03-31')).length===1 && !(await activas(4,'2026-04-12')).length);
    assert((await activas(4,'2026-04-13')).length===1);
    assert((await activas(5,'2026-03-31')).length===1 && !(await activas(5,'2026-04-01')).length);
    const g = (await activas(1,'2026-03-16')).find(x=>x.horasCatedra===18)!;
    assert(g.situacionRevista==='TITULAR' && g.periodos[0].revista==='INTERINO');
    await assert.rejects(cargos.agregarPeriodo(sec,g.id,{alta:'2026-03-15',horas:1,revista:'INTERINO'}),/superpone/);
    const alta = () => cargos.crearDesignacion(sec,{docenteId:id,cargoId:g.cargoId,situacionRevista:'INTERINO',
      fechaDesde:'2026-03-16',fechaHasta:'2026-03-20',horasCatedra:1});
    await Promise.all([assert.rejects(alta(),/Exceso de carga horaria/),assert.rejects(alta(),/Exceso de carga horaria/)]);
    assert(await db.designacion.count()===14);
    const solicitudes = app.get(SolicitudesService);
    for (const s of await db.solicitudLicencia.findMany()) {
      const sim = await solicitudes.simulacion(sec,s.id);
      assert(!sim.saldo.movimientos.length && !sim.periodos.efectivo);
      assert.deepEqual(sim.periodos.incidenciaCivil.map(x=>x.dias),s.docenteId===id?[11]:[4,3]);
      await assert.rejects(solicitudes.presentar(sec,s.id,s.version),{status:422});
    }
    console.log('Historial, concurrencia sobre 32 h, solape, borradores y saldos OK');

    const extra = await persona(12);
    const libro = new Workbook();
    libro.addWorksheet('FEBRERO 2026').addRows([['DEMO'],['Mes: febrero 2026'],['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA'],
      ['Nombre y apellido','DNI','Cant. Cargo','Sit. Rev.','Disposición','Unidad Curricular','Año','Carrera','Días'],
      [extra.apellido+', '+extra.nombre,extra.dni,1,'I','DEMO (01/02/26)','Prueba de compensación','1','PEP',null]]);
    const buffer = Buffer.from(await libro.xlsx.writeBuffer());
    const lote = await imp.analizarPlanilla(sec,{originalname:'solo-copia.xlsx',buffer,size:buffer.length});
    const plan = await imp.plan(sec,lote.id);
    assert(plan.totales.periodosNuevos===1 && !plan.requiereAutorizacion);
    const r = await imp.aplicar(sec,lote.id,{clave:randomUUID(),planHuella:plan.huella});
    const adicional = await db.periodoDesignacion.findFirstOrThrow({where:{origen:'solo-copia.xlsx'}});
    await cargos.horario(admin,adicional.designacionId,{version:0,desde:'2026-02-01',horarios:[],
      motivo:'Ensayo de compensación sin actividades programadas en febrero'});
    const pre = await cierres.preflight(sec,2026,2);
    assert(pre.resumen.obligaciones.pendientes===42);
    await assert.rejects(cierres.cerrar(sec,{anio:2026,mes:2,version:0,motivo:'Incompleto'}),{status:422});
    // Fixture suplementaria: tres semanas completas de asistencia perfecta, solo en la copia.
    const filas = await proyectarObligaciones(db,sec.institucionId,fecha('2026-02-02'),fecha('2026-02-20'));
    const pendientes = filas.filter(f=>f.aplica && !f.registro);
    assert(pendientes.length===42);
    for (const dia of new Set(pendientes.map(x=>x.fecha))) {
      await asistencia.lote(sec,{fecha:dia,clave:randomUUID(),registros:pendientes.filter(x=>x.fecha===dia).map(x=>({
        designacionId:x.designacionId,obligacionId:x.obligacionId!,version:0,estado:'PRESENTE',
      }))});
    }
    assert(!(await cierres.preflight(sec,2026,2)).bloqueantes.length);
    const [f] = (await proyectarObligaciones(db,sec.institucionId,fecha('2026-02-02'),fecha('2026-02-02'))).filter(x=>x.registro);
    const corregir = (version:number,tardanza:number)=>asistencia.rectificar(admin,f.registro!.id,{
      fecha:f.fecha,obligacionId:f.obligacionId!,designacionId:f.designacionId,version,estado:'PRESENTE',
      tardanza,motivo:'Rectificación sintética en copia'});
    const [c,cambio] = await Promise.all([
      cierres.cerrar(sec,{anio:2026,mes:2,version:0,motivo:'Febrero completo en copia'}),
      corregir(1,3).then(()=>true,(e)=>{assert(e.status===409 && /cerrado/.test(e.message));return false;}),
    ]);
    const original = await db.cierreRevision.findFirstOrThrow({where:{cierreId:c.id,revision:1}});
    assert(huella(original.resumen)===original.huella);
    assert((await cierres.preflight(sec,2026,2)).resumen.obligaciones.tardanzaMin===(cambio?3:0));
    const version = cambio?2:1;
    await assert.rejects(corregir(version,4),/cerrado/);
    await assert.rejects(exigirMesesAbiertos(db,sec.institucionId,fecha('2026-01-31'),fecha('2026-03-01')),/2026-02/);
    const v = await imp.compensacionPrevia(admin,r.aplicacion.id);
    assert(v.entidades.some(e=>e.conflicto?.includes('2026-02')));
    await assert.rejects(imp.compensar(admin,r.aplicacion.id,{clave:randomUUID(),huella:v.huella,motivo:'Ensayo en mes cerrado'}),{status:409});
    const re = await cierres.reabrir(dir,c.id,{version:c.version,motivo:'Verificar ajuste DEMO en copia'});
    await corregir(version,5);
    const recierre = await cierres.cerrar(sec,{version:re.version,motivo:'Ajuste verificado en copia'},c.id);
    assert(recierre.revision===2);
    assert.deepEqual(original,await db.cierreRevision.findUniqueOrThrow({where:{id:original.id}}));
    console.log('Febrero completo en copia, cierre concurrente, bloqueo de escritura y compensación, reapertura y revisión 2 OK');

    const corte = '2026-03-31';
    const vista = await docs.datosConstancia(db,sec,id,corte,corte,true);
    const foto = huella(vista.datos);
    const p = g.periodos[1];
    await cargos.agregarPeriodo(admin,g.id,{alta:'2026-03-16',horas:18,revista:'TITULAR',
      ofertaId:p.ofertaId!,dispAlta:'DEMO-COPIA',motivoCambio:'Comparación sintética solo en copia'},p.id);
    assert(foto!==huella((await docs.datosConstancia(db,sec,id,corte,corte,true)).datos));
    assert(foto===huella(vista.datos));
    await assert.rejects(db.$transaction(tx=>docs.historiaIntacta(tx,sec,id,vista.corte,vista.datos.fuentes)),/historia cambió/);
    assert(!await db.documentoEmitido.count());
    console.log('Vista previa histórica, detección de revisión posterior y cero emisiones OK');
  } finally {
    await app.close();
  }
}
