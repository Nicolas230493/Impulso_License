import { proyectarObligaciones, totales } from '../../asistencias/obligaciones';
import { eventos, excluidos } from '../../asistencias/calendario';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ambiguo, segmentar, Fuente } from '../../cargos/tramos';
import { createHash, randomUUID } from 'crypto';
import { bloquearDocente, cruza, fechaCivil, vigentesEnIntervalo } from '../../cargos/vigencia';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoSolicitud, Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { PrismaService } from '../../../prisma/prisma.service';
import { Actor, tienePermiso } from '../../../common/actor';
import { P } from '../../../common/permisos';
import { diasCorridos, hoy, parseFecha } from '../../../common/fechas';
import { accesoCompleto, ETIQUETA_TIPO_RESERVADO } from '../../../common/sensitive/sensitive-data.policy';
import { blindarHoja, NOMBRE_APP, PIE_INFORMES } from '../../reportes/exportar';
import { formatoArticulo, letraRevista, numeroRRHH, SIGLAS_LICENCIA } from '../normalizacion';
import { construirIL, InformeIL, PlanillaIL } from './il';
import { altoFila, MARCA_MUESTRA, ColumnaTabla, dm, dmy, enLetras, fechaLarga, generarPdf, MESES, tabla } from './pdf';
import { ConstanciaServiciosDto, InformeDocenteDto, NotaElevacionDto } from '../secretaria.dto';

const OTORGADAS: EstadoSolicitud[] = ['AUTORIZADA', 'FINALIZADA', 'INTERRUMPIDA', 'CANCELADA_CESE'];
const REVISTA_LARGA: Record<string, string> = { TITULAR: 'Titular', INTERINO: 'Interino', TRANSITORIO: 'Transitorio', SUPLENTE: 'Suplente', PROVISIONAL: 'Provisional' };

/** Sigla que usa Secretaría para cada motivo (EC, AF, LT…); si no hay, el código. */
const SIGLA_DE_MOTIVO = new Map(Object.entries(SIGLAS_LICENCIA).map(([sigla, v]) => [v.motivo, sigla]));
const siglaDe = (codigoMotivo: string | null | undefined) => (codigoMotivo ? SIGLA_DE_MOTIVO.get(codigoMotivo) ?? codigoMotivo : '');

/** Adjuntos de la nota de elevación (tareas pasivas, largo tratamiento). */
export const ADJUNTOS_ELEVACION = [
  'Nota del docente', 'DL 01 (disposición de licencia)', 'TP 01 (solicitud de tareas pasivas)', 'Dictamen de Reconocimientos Médicos',
  'DJ 01 (declaración jurada de cargos)', 'DJ 02 (declaración jurada de licencias)', 'Certificado médico', 'Historia clínica',
];

const finDeMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0));
const inicioDeMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes - 1, 1));
const max = (a: Date, b: Date) => (a > b ? a : b);
const min = (a: Date, b: Date) => (a < b ? a : b);
const rangoCorto = (d: Date, h: Date) => (d.getTime() === h.getTime() ? dm(d) : `${dm(d)} a ${dm(h)}`);
const dniConPuntos = (dni: string) => dni.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Días de lunes a viernes del mes que no son feriados ni asuetos (si no hay calendario escolar cargado). */
function diasHabiles(anio: number, mes: number, noLaborables: Set<string>) {
  let n = 0;
  for (let f = inicioDeMes(anio, mes); f <= finDeMes(anio, mes); f = new Date(f.getTime() + 86_400_000)) {
    const dia = f.getUTCDay();
    if (dia !== 0 && dia !== 6 && !noLaborables.has(f.toISOString().slice(0, 10))) n++;
  }
  return n;
}

@Injectable()
export class DocumentosService {
  constructor(private prisma: PrismaService) {}

  private institucion(a: Actor) {
    return this.prisma.institucion.findUniqueOrThrow({ where: { id: a.institucionId } });
  }

  private async diasNoLaborables(a: Actor, desde: Date, hasta: Date) {
    const feriados=await eventos(this.prisma,a.institucionId,desde,hasta);
    return {feriados,dias:excluidos(feriados,desde,hasta)};
  }

  // ─────────── IL-01 / IL-02 ───────────

  /** Vista previa con validación por fila y campo (SPEC-004 · DOC-002). No emite nada. */
  il(a: Actor, planilla: PlanillaIL, anio: number, mes: number) {
    return construirIL(this.prisma, a.institucionId, planilla, anio, mes);
  }

  /**
   * BORRADOR del IL (sin folio oficial, marcado en cada hoja). Muestra solo las filas incluidas y declara cuántas
   * candidatas quedaron excluidas; la emisión oficial con folio va por EmisionesService.
   */
  async ilPdf(a: Actor, planilla: PlanillaIL, anio: number, mes: number) {
    const inf = await this.il(a, planilla, anio, mes);
    const buffer = await generarPdf({ titulo: inf.titulo, muestra: inf.puerta.muestra, layout: 'landscape', margin: 28 }, (doc) => dibujarIL(doc, inf, { borrador: true }));
    return { nombre: `${planilla === 'IL1' ? 'IL-01' : 'IL-02'}-${anio}-${String(mes).padStart(2, '0')}-BORRADOR.pdf`, buffer };
  }

  // ─────────── Planilla mensual de asistencia ───────────

  async tramosMensuales(a:Actor,anio:number,mes:number,pagina:number) {
    if(!tienePermiso(a,P.REPORTES_VER)) throw new ForbiddenException();
    if(!Number.isInteger(anio)||anio<1900||anio>9999||!Number.isInteger(mes)||mes<1||mes>12||
       !Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Mes, año o página inválidos');
    const desde=inicioDeMes(anio,mes),hasta=finDeMes(anio,mes);
    const filas=await this.prisma.designacion.findMany({
      where:{docente:{institucionId:a.institucionId},...enVentana(desde,hasta)},
      orderBy:{id:'asc'},skip:(pagina-1)*50,take:50,
      select:{id:true,docenteId:true,docente:{select:{nombre:true,apellido:true}},periodos:{where:vigentesEnIntervalo(desde,hasta)},
        asistencias:{where:{fecha:{gte:desde,lte:hasta}},select:{fecha:true}},
        solicitudes:{where:{solicitud:{estado:{in:OTORGADAS},fechaDesde:{lte:hasta},fechaHasta:{gte:desde}}},
          select:{solicitud:{select:{docenteId:true,institucionId:true,fechaDesde:true,fechaHasta:true,incidencias:revisiones}}}}}
    });
    return filas.map(g=>({designacionId:g.id,docente:g.docente,tramos:segmentar(desde,hasta,g.periodos),
      advertencia:problemaPlanilla(g,desde,hasta,a.institucionId)}));
  }

  async planillaMensual(a: Actor, anio: number, mes: number) {
    const desde = inicioDeMes(anio, mes), hasta = finDeMes(anio, mes);
    const [inst, calendario, { feriados, dias }, designaciones] = await Promise.all([
      this.institucion(a),
      this.prisma.calendarioEscolar.findUnique({ where: { institucionId_anio_mes: { institucionId: a.institucionId, anio, mes } } }),
      this.diasNoLaborables(a, desde, hasta),
      this.prisma.designacion.findMany({
        where: { docente: { institucionId: a.institucionId }, ...enVentana(desde,hasta) },
        include: {
          periodos:true,
          docente: { select: { apellido: true, nombre: true, dni: true } }, cargo: { select: { tipo: true } },
          espacio: { select: { anioCarrera: true, division: true } },
          asistencias: { where: { fecha: { gte: desde, lte: hasta } }, select: { fecha: true } },
          solicitudes: {
            where: { solicitud: { estado: { in: OTORGADAS }, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } } },
            select: { solicitud: { select: { docenteId:true,institucionId:true,incidencias:revisiones,fechaDesde: true, fechaHasta: true, continua: true, motivoNomenclador: { select: { codigo: true, agrupacion: true } } } } },
          },
        },
        orderBy: [{ docente: { apellido: 'asc' } }, { docente: { nombre: 'asc' } }],
      }),
    ]);
    const filasHistoricas=designaciones.map(g=>{
      const problema=problemaPlanilla(g,desde,hasta,a.institucionId);
      if(problema) throw new ConflictException(problema);
      const t=segmentar(desde,hasta,g.periodos).find(x=>x.periodoId)!;
      return {...g,atributos:t};
    });
    const franjas=await proyectarObligaciones(this.prisma,a.institucionId,desde,hasta);
    // Una pasada para los listados. La conciliación global se calcula por separado sobre el original.
    const porDesignacion = new Map<string, typeof franjas>();
    for (const x of franjas) {
      if (x.reemplazoDocenteId) continue;
      const grupo = porDesignacion.get(x.designacionId);
      if (grupo) grupo.push(x);
      else porDesignacion.set(x.designacionId, [x]);
    }
    const habiles = diasHabiles(anio, mes, dias);
    const wb = new ExcelJS.Workbook();
    wb.creator = NOMBRE_APP;
    const ws = wb.addWorksheet(`${MESES[mes - 1].toUpperCase()} ${anio}`.slice(0, 31), { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    const marca = process.env.NODE_ENV === 'test' ? MARCA_MUESTRA : 'BORRADOR INTERNO · NO OFICIAL';
    const encabezado = [
      [marca + ' · ' + inst.nombre + ' · Cómputos institucionales pendientes'],
      [`CUE: ${inst.cue ?? ''}`, '', `CUOF: ${inst.cuof ?? ''}`, '', `Región: ${inst.region ?? ''}`],
      [`Mes: ${MESES[mes - 1]} ${anio}`, '', `Hábiles generales: ${habiles} · CL informado: ${calendario?.diasClase??"—"}`],
      [feriados.length ? `Feriados y asuetos: ${feriados.map((f) => `${dm(f.fecha)} ${f.descripcion}`).join('; ')}` : 'Feriados y asuetos: —'],
    ];
    encabezado.forEach((f, i) => { const r = ws.addRow(f); if (i === 0) r.font = { bold: true, size: 13 }; });
    const COLS = ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Unidad Curricular', 'Año', 'Carrera', 'Franjas', 'Días licencias y permisos', 'Total días licencia', 'Inas. otras causas', 'Inas. justif.', 'Paro', 'Inasistencias', 'Observaciones'];
    const ANCHOS = [30, 12, 9, 8, 18, 28, 6, 10, 10, 30, 10, 18, 18, 8, 18, 20];
    const resumenes = new Map<string, ReturnType<typeof totales>>();
    const listado = (titulo: string, filtro: (d: (typeof designaciones)[number]) => boolean) => {
      ws.addRow([]);
      ws.addRow([titulo]).font = { bold: true };
      const cab = ws.addRow(COLS);
      cab.font = { bold: true };
      cab.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }; c.alignment = { wrapText: true, vertical: 'middle' }; c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } }; });
      let totDias = 0, totLic = 0;
      for (const d of filasHistoricas.filter(filtro)) {
        const lic: string[] = [], otras: string[] = [], justif: string[] = [];
        let diasLic = 0;
        for (const { solicitud: s } of d.solicitudes) {
          const ini = max(s.fechaDesde, desde), fin = min(s.fechaHasta, hasta);
          const texto = `${siglaDe(s.motivoNomenclador?.codigo)} ${s.continua && s.fechaHasta >= hasta ? `${dm(ini)} y continúa` : rangoCorto(ini, fin)}`;
          const agr = s.motivoNomenclador?.agrupacion ?? 0;
          if (s.motivoNomenclador?.codigo === '2.13') justif.push(rangoCorto(ini, fin));
          else if (agr >= 4) otras.push(texto);
          else { lic.push(texto); diasLic += diasCorridos(ini, fin); }
        }
        const propias = porDesignacion.get(d.id) ?? [];
        const resumen=totales(propias);
        resumenes.set(d.id, resumen);
        const fechas = (pred: (x: NonNullable<typeof propias[number]['registro']>) => boolean) => propias.filter(x=>x.clasificacion==='AUSENTE'&&x.registro&&pred(x.registro)).map(x=>dm(x.registro!.fecha)+' '+x.horario?.horaDesde);
        justif.push(...fechas((x) => x.estado === 'AUSENTE' && x.justificada));
        const paro=resumen.paros;
        const injust = fechas((x) => x.estado === 'AUSENTE' && !x.justificada);
        const esCargo = d.cargo.tipo === 'CARGO';
        const obligaciones = resumen.programadas;
        const sinAcreditar = propias.some(x=>x.clasificacion==='SIN_ACREDITAR');
        // Una designación con franjas sin acreditar no suma al total: se informa "Pendiente", nunca como ausencia.
        if (!sinAcreditar) totDias += obligaciones;
        totLic += diasLic;
        const r = ws.addRow([
          `${d.docente.apellido}, ${d.docente.nombre}`, d.docente.dni, esCargo ? 1 : d.atributos.horas ?? '', letraRevista(d.atributos.revista!),
          d.atributos.instrumento ?? '', esCargo ? d.atributos.cargo : d.atributos.materia ?? d.atributos.cargo,
          d.espacio?.anioCarrera ? `${d.espacio.anioCarrera}°${d.espacio.division ?? ''}` : '', d.atributos.carrera ?? '',
          sinAcreditar?'Pendiente':obligaciones, lic.join(', '), diasLic || '', otras.join(', '), justif.join(', '), paro || '', injust.join(', '), resumen.pendientes+' pendientes / '+resumen.conflictos+' revisiones',
        ]);
        r.alignment = { wrapText: true, vertical: 'top' };
        r.eachCell({ includeEmpty: true }, (c) => { c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } }; });
      }
      const t = ws.addRow(['Total', '', '', '', '', '', '', '', totDias, '', totLic]);
      t.font = { bold: true };
    };
    listado('LISTADO DE ASISTENCIA POR CARGOS', (d) => d.cargo.tipo === 'CARGO');
    listado('LISTADO DE ASISTENCIA POR HORAS CÁTEDRA', (d) => d.cargo.tipo !== 'CARGO');
    ANCHOS.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    ws.addRow([]);
    ws.addRow(['', '', '', '', '', '______________________________', '', '', '', '______________________________']);
    ws.addRow(['', '', '', '', '', 'Secretaría', '', '', '', `${inst.nombreAutoridad ? `${inst.nombreAutoridad} · ` : ''}${inst.tituloAutoridad}`]);
    ws.headerFooter.oddFooter = `&L${NOMBRE_APP}&R${PIE_INFORMES.replace(/&/g, '&&')}`;
    blindarHoja(ws);
    // SPEC-004 · D12: conciliación con las franjas de SPEC-002. Cada fila suma sus franjas; el total se recalcula
    // aparte sobre todas las franjas propias del mes y debe coincidir. Pendientes y conflictos nunca se cuentan como ausentes.
    const wc = wb.addWorksheet('Conciliación');
    const CAMPOS = ['programadas', 'registradas', 'presentes', 'ausentes', 'justificadas', 'licencias', 'paros', 'pendientes', 'conflictos'] as const;
    wc.addRow([marca]).font = { bold: true };
    wc.addRow(['Docente', 'DNI', 'Designación', ...CAMPOS.map((c) => c[0].toUpperCase() + c.slice(1))]).font = { bold: true };
    const suma = Object.fromEntries(CAMPOS.map((c) => [c, 0])) as Record<(typeof CAMPOS)[number], number>;
    for (const d of filasHistoricas) {
      const r = resumenes.get(d.id) ?? totales([]);
      wc.addRow([`${d.docente.apellido}, ${d.docente.nombre}`, d.docente.dni, d.id, ...CAMPOS.map((c) => r[c])]);
      for (const c of CAMPOS) suma[c] += r[c];
    }
    const ids = new Set(filasHistoricas.map((d) => d.id));
    const global = totales(franjas.filter((x) => ids.has(x.designacionId) && !x.reemplazoDocenteId));
    wc.addRow(['Suma de filas', '', '', ...CAMPOS.map((c) => suma[c])]).font = { bold: true };
    wc.addRow(['Total de franjas del mes', '', '', ...CAMPOS.map((c) => global[c])]).font = { bold: true };
    const conciliado = CAMPOS.every((c) => suma[c] === global[c]);
    wc.addRow([conciliado ? 'Conciliado: sí' : 'Conciliado: NO · revisar antes de usar']).font = { bold: true, color: { argb: conciliado ? 'FF166534' : 'FFB91C1C' } };
    wc.addRow(['Las horas cátedra no se convierten en días. Las franjas pendientes o en conflicto no se cuentan como ausencias.']);
    [34, 12, 38, ...CAMPOS.map(() => 16)].forEach((w, i) => { wc.getColumn(i + 1).width = w; });
    wc.getColumn(1).alignment = { wrapText: true, vertical:'top' };
    wc.pageSetup = { orientation:'landscape', fitToPage:true, fitToWidth:1, fitToHeight:0 };
    blindarHoja(wc);
    return { nombre: `planilla-mensual-${anio}-${String(mes).padStart(2, '0')}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
  }

  // ─────────── Planilla de asistencia personal anual ───────────

  private async docenteVisible(a: Actor, docenteId: string, db: Prisma.TransactionClient = this.prisma) {
    if (!tienePermiso(a, P.DOCENTES_VER) && a.docenteId !== docenteId) throw new ForbiddenException('Solo puede consultar su propio legajo');
    const d = await db.docente.findFirst({ where: { id: docenteId, institucionId: a.institucionId } });
    if (!d) throw new NotFoundException('Docente no encontrado');
    return d;
  }

  async planillaPersonal(a: Actor, docenteId: string, anio: number) {
    const docente = await this.docenteVisible(a, docenteId);
    const desde = new Date(Date.UTC(anio, 1, 1)), hasta = new Date(Date.UTC(anio, 11, 31));
    const [inst, calendario, { feriados }, designaciones] = await Promise.all([
      this.institucion(a),
      this.prisma.calendarioEscolar.findMany({ where: { institucionId: a.institucionId, anio } }),
      this.diasNoLaborables(a, desde, hasta),
      this.prisma.designacion.findMany({
        where: { docenteId, ...enVentana(desde,hasta) },
        include: {
          periodos:true,
          cargo: true, espacio: { include: { carrera: true } },
          asistencias: { where: { fecha: { gte: desde, lte: hasta } } },
          solicitudes: {
            where: { solicitud: { estado: { in: OTORGADAS }, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } } },
            select: { variante: { select: { encuadreLegal: true } }, solicitud: { select: { docenteId:true,institucionId:true,incidencias:revisiones,fechaDesde: true, fechaHasta: true, instrumentos: { where: { tipo: { in: ['DISPOSICION', 'RESOLUCION'] } }, select: { numero: true } } } } },
          },
        },
        orderBy: { fechaDesde: 'asc' },
      }),
    ]);
    if (!designaciones.length) throw new NotFoundException(`El docente no tiene designaciones en ${anio}`);
    const filasHistoricas=designaciones.map(g=>{
      const problema=problemaPlanilla(g,desde,hasta,a.institucionId);
      if(problema) throw new ConflictException(problema);
      const t=segmentar(desde,hasta,g.periodos).find(x=>x.periodoId)!;
      return {...g,atributos:t};
    });
    const franjas=await proyectarObligaciones(this.prisma,a.institucionId,desde,hasta,{docenteId});
    const cal = new Map(calendario.map((c) => [c.mes, c]));
    const buffer = await generarPdf({ titulo: `Planilla de asistencia ${anio}`, muestra: process.env.NODE_ENV === 'test', layout: 'landscape', margin: 28 }, (doc) => {
      filasHistoricas.forEach((g, i) => {
        if (i) doc.addPage();
        doc.font('Helvetica-Bold').fontSize(11).text(inst.nombre, { align: 'center' });
        doc.fontSize(10).text(`BORRADOR INTERNO · Asistencia y licencias ${anio} · CL/OC/J/I/D/H por validar`, { align: 'center' });
        doc.moveDown(0.4).font('Helvetica').fontSize(8.5)
          .text(`Apellido y nombres: ${docente.apellido}, ${docente.nombre}     D.N.I.: ${dniConPuntos(docente.dni)}     Situación de revista: ${REVISTA_LARGA[g.atributos.revista!]}`)
          .text(g.cargo.tipo === 'CARGO' ? `Cargo: ${g.atributos.cargo}` : `Horas cátedra: ${g.atributos.horas ?? ''} · ${g.atributos.materia ?? ''}${g.atributos.carrera ? ` (${g.atributos.carrera})` : ''}${g.espacio?.anioCarrera ? ` · ${g.espacio.anioCarrera}° año` : ''}`);
        doc.moveDown(0.4);
        const cols: ColumnaTabla[] = [
          { titulo: 'Mes', ancho: 52 }, { titulo: 'Cal. CL', ancho: 30, alinear: 'center' }, { titulo: 'Cal. OC', ancho: 30, alinear: 'center' },
          { titulo: 'Pres. franjas', ancho: 34, alinear: 'center' }, { titulo: 'Inasistencias (fechas)', ancho: 110 }, { titulo: 'Tard. J/I', ancho: 36, alinear: 'center' },
          { titulo: 'Retiro J/I', ancho: 36, alinear: 'center' }, { titulo: 'Licencias D/H', ancho: 100 }, { titulo: 'Disp./Resol. N°', ancho: 66 }, { titulo: 'Art.', ancho: 46 },
          { titulo: 'Paros', ancho: 30, alinear: 'center' }, { titulo: 'Asuetos/Feriados', ancho: 92 }, { titulo: 'Firma del profesor', ancho: 120 },
        ];
        const tot = { cl: 0, oc: 0, asis: 0, paros: 0 };
        let calendarioCompleto = true;
        const filas: string[][] = [];
        for (let mes = 2; mes <= 12; mes++) {
          const ini = inicioDeMes(anio, mes), fin = finDeMes(anio, mes);
          if (!g.periodos.some(p=>cruza(p,ini,fin))) continue;
          const c = cal.get(mes);
          if (!c) calendarioCompleto = false;
          const obligaciones=franjas.filter(x=>x.designacionId===g.id && new Date(x.fecha)>=ini && new Date(x.fecha)<=fin);
          const asis=obligaciones.flatMap(x=>x.registro&&x.aplica&&x.clasificacion!=='LICENCIA'?[x.registro]:[]);
          const lic = g.solicitudes.filter(({ solicitud: s }) => s.fechaDesde <= fin && s.fechaHasta >= ini);
          const inas = asis.filter((x) => x.estado === 'AUSENTE');
          const cuenta = (estado: string, j: boolean) => asis.filter((x) => (estado==='TARDANZA'?x.tardanza>0:x.retiro>0) && x.justificada === j).length;
          const paros = asis.filter((x) => x.estado === 'PARO').length;
          const cl = c?.diasClase ?? 0;
          const asistencia = totales(obligaciones).presentes;
          tot.cl += cl; tot.oc += c?.diasOtrasObligaciones ?? 0; tot.asis += asistencia; tot.paros += paros;
          filas.push([
            MESES[mes - 1], c ? String(cl) : '', c ? String(c.diasOtrasObligaciones) : '', String(asistencia),
            inas.map((x) => `${dm(x.fecha)}${x.justificada ? ' (J)' : ''}`).join(', '),
            `${cuenta('TARDANZA', true)}/${cuenta('TARDANZA', false)}`, `${cuenta('RETIRO', true)}/${cuenta('RETIRO', false)}`,
            lic.map(({ solicitud: s }) => rangoCorto(max(s.fechaDesde, ini), min(s.fechaHasta, fin))).join(', '),
            lic.map(({ solicitud: s }) => s.instrumentos.map((x) => x.numero).join(' ')).filter(Boolean).join(', '),
            [...new Set(lic.map((l) => formatoArticulo(l.variante?.encuadreLegal)).filter(Boolean))].join(', '),
            paros ? String(paros) : '', [...excluidos(feriados,ini,fin,g.sedeId)].map(x=>dm(new Date(x))).join(', '), '',
          ]);
        }
        filas.push(['Totales', calendarioCompleto ? String(tot.cl) : 'Pend.', calendarioCompleto ? String(tot.oc) : 'Pend.', String(tot.asis), '', '', '', '', '', '', String(tot.paros || ''), '', '']);
        tabla(doc, cols, filas, { tamano: 7 });
        doc.moveDown(1).fontSize(8).text('Observaciones: ______________________________________________________________________________________________');
        doc.moveDown(2).text('_______________________________', { align: 'right' }).text(`${inst.nombreAutoridad ? `${inst.nombreAutoridad} · ` : ''}${inst.tituloAutoridad}`, { align: 'right' });
      });
    });
    return { nombre: `planilla-personal-${docente.dni}-${anio}.pdf`, buffer };
  }

  // ─────────── Constancia de servicios prestados ───────────

  async compararConstancias(a:Actor,docenteId:string,fecha:string,pagina:number) {
    await this.docenteVisible(a,docenteId);
    if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000) throw new BadRequestException('Página inválida');
    const corte=fechaCivil(fecha);
    const [actuales,documentos]=await this.prisma.$transaction([
      this.prisma.periodoDesignacion.findMany({where:{designacion:{docenteId},alta:{lte:corte}},
        select:{id:true,revision:true}}),
      this.prisma.constanciaEmitida.findMany({where:{docenteId,corte},orderBy:[{emitida:'desc'},{id:'asc'}],
        select:{id:true,emitida:true,datos:true},take:20,skip:(pagina-1)*20}),
    ],{isolationLevel:'RepeatableRead'});
    const vigencia=new Map(actuales.map(p=>[p.id,p.revision]));
    return documentos.map(({id,emitida,datos})=>{
      const fuentes=(datos as {fuentes?:{id:string;revision:number}[]}|null)?.fuentes;
      if(!Array.isArray(fuentes))return {id,emitida,comparable:false};
      const originales=new Set(fuentes.map(p=>p.id));
      return {id,emitida,comparable:true,
        modificados:fuentes.filter(p=>vigencia.has(p.id)&&vigencia.get(p.id)!==p.revision).length,
        fueraDeCorte:fuentes.filter(p=>!vigencia.has(p.id)).length,
        nuevos:actuales.filter(p=>!originales.has(p.id)).length};
    });
  }

  /**
   * Datos de la constancia de servicios (snapshot de SPEC-001): filas por período laboral con su revisión de origen.
   * Lo usan la constancia de SPEC-001 y la emisión versionada de SPEC-004. Lee con `db` (puede ser una transacción).
   */
  async datosConstancia(db: Prisma.TransactionClient, a: Actor, docenteId: string, fechaTexto?: string, corteTexto?: string, vistaPrevia = false) {
    const docente = await this.docenteVisible(a, docenteId, db);
    const fecha = fechaTexto ? fechaCivil(fechaTexto) : hoy();
    const corte = corteTexto ? fechaCivil(corteTexto) : fecha;
    const inst=await db.institucion.findUniqueOrThrow({where:{id:a.institucionId}});
    const periodos=await db.periodoDesignacion.findMany({
      where:{designacion:{docenteId,docente:{institucionId:a.institucionId}},alta:{lte:corte}},
      orderBy:[{alta:'asc'},{id:'asc'}],
    });
    if (!periodos.length) throw new NotFoundException('Sin períodos a la fecha de corte');
    const siguiente = corte.getUTCFullYear() + 1;
    if(!vistaPrevia && periodos.some(p=>segmentar(p.alta,p.alta,[p])[0].pendiente))
      throw new ConflictException('Consulte la vista previa. Hay períodos sin acreditar');
    const filas = periodos.map(p=>{
      const ctx=(p.contexto??{}) as Record<string,string|null>;
      const conocido=!!ctx.cargo && ctx.fuente!=='legacy';
      const cargo=!conocido || (ctx.tipo==='HORAS_CATEDRA' && !p.horas)?'Cargo y horas pendientes de acreditar':ctx.tipo==='CARGO'?ctx.cargo!:
        [p.horas+' hs.',ctx.materia??ctx.cargo,ctx.carrera].filter(Boolean).join(' · ');
      const baja=p.baja && p.baja<=corte?p.baja:null;
      return [cargo,conocido && p.revista?REVISTA_LARGA[p.revista]:'Sin acreditar',p.dispAlta??'',baja?p.dispBaja??'':'',dmy(p.alta),
        baja?dmy(baja):p.hastaPrimeraObligacion?`Primera obligación del período lectivo ${siguiente}`:'Continúa'];
    });
    const datos: DatosConstancia = {filas,fuentes:periodos.map(p=>({id:p.id,revision:p.revision})),fecha:fecha.toISOString(),corte:corte.toISOString(),
      agente:{apellido:docente.apellido,nombre:docente.nombre,dni:docente.dni},
      institucion:{nombre:inst.nombre,localidad:inst.localidad,cue:inst.cue,titulo:inst.tituloAutoridad,autoridad:inst.nombreAutoridad}};
    return { docente, corte, datos };
  }

  /** Verifica dentro de la transacción (bajo bloqueo del docente) que la historia laboral no cambió desde que se leyó. */
  async historiaIntacta(tx: Prisma.TransactionClient, a: Actor, docenteId: string, corte: Date, fuentes: { id: string; revision: number }[]) {
    await bloquearDocente(tx,a,docenteId);
    const actuales=await tx.periodoDesignacion.findMany({where:{designacion:{docenteId},alta:{lte:corte}},
      orderBy:[{alta:'asc'},{id:'asc'}],select:{id:true,revision:true}});
    if(actuales.length!==fuentes.length || actuales.some((p,i)=>p.id!==fuentes[i].id||p.revision!==fuentes[i].revision))
      throw new ConflictException('La historia cambió durante la emisión. Revise nuevamente');
  }

  async constancia(a: Actor, docenteId: string, dto: ConstanciaServiciosDto) {
    const { docente, corte, datos } = await this.datosConstancia(this.prisma, a, docenteId, dto.fecha, dto.corte, dto.vistaPrevia);
    const id=randomUUID();
    const buffer = await generarPdf({ titulo: `Constancia de servicios ${docente.apellido}`, margin: 56, muestra: process.env.NODE_ENV === 'test' },
      (doc) => dibujarConstancia(doc, datos, 'BORRADOR · SIN FOLIO · NO OFICIAL · ' + (dto.vistaPrevia ? 'Consulta recalculada' : id)));
    if (!dto.vistaPrevia) await this.prisma.$transaction(async tx=>{
      await this.historiaIntacta(tx, a, docenteId, corte, datos.fuentes);
      await tx.constanciaEmitida.create({data:{
      id,docenteId,emisorId:a.usuarioId,corte,plantilla:'servicios-v1-borrador',
      datos:{filas:datos.filas,fuentes:datos.fuentes,fecha:datos.fecha,agente:datos.agente,institucion:datos.institucion},
      sha256:createHash('sha256').update(buffer).digest('hex'),
      }});
    });
    return { nombre: `constancia-servicios-${docente.dni}.pdf`, buffer };
  }

  // ─────────── Informe de licencias por docente (a RR.HH.) ───────────

  async informeDocente(a: Actor, docenteId: string, dto: InformeDocenteDto) {
    if (!tienePermiso(a, P.LICENCIAS_VER_TODAS)) throw new ForbiddenException();
    const docente = await this.docenteVisible(a, docenteId);
    const desde = dto.desde ? parseFecha(dto.desde) : parseFecha('1900-01-01');
    const hasta = dto.hasta ? parseFecha(dto.hasta) : parseFecha('2999-12-31');
    const [inst, sols] = await Promise.all([
      this.institucion(a),
      this.prisma.solicitudLicencia.findMany({
        where: {
          docenteId, institucionId: a.institucionId, estado: { in: OTORGADAS }, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde },
          ...(dto.motivos?.length ? { motivoNomenclador: { codigo: { in: dto.motivos } } } : {}),
        },
        select: {
          fechaDesde: true, fechaHasta: true, diasComputados: true, continua: true, reservada: true, docenteId: true,
          tipoLicencia: { select: { sensible: true, nombre: true } }, motivoNomenclador: { select: { codigo: true, nombre: true } },
          designaciones: { select: { variante: { select: { codigo: true, encuadreLegal: true } } }, take: 1 },
          instrumentos: { select: { tipo: true, numero: true, correlativo: true, anio: true, fecha: true, emisor: true }, orderBy: { createdAt: 'asc' } },
        },
        orderBy: { fechaDesde: 'asc' },
      }),
    ]);
    const filas: string[][] = [];
    let total = 0;
    for (const s of sols) {
      const v = s.designaciones[0]?.variante;
      const reservado = (s.reservada || s.tipoLicencia.sensible) && !accesoCompleto(a, s.docenteId);
      const disp = s.instrumentos.find((i) => i.tipo === 'DISPOSICION');
      const res = s.instrumentos.find((i) => i.tipo === 'RESOLUCION');
      const rm = s.instrumentos.filter((i) => i.tipo === 'DICTAMEN').map((i) => i.numero).join(', ');
      total += s.diasComputados;
      filas.push([
        v ? `${v.codigo} · ${formatoArticulo(v.encuadreLegal)}` : '', s.reservada ? ETIQUETA_TIPO_RESERVADO : reservado ? ETIQUETA_TIPO_RESERVADO : s.motivoNomenclador?.nombre ?? s.tipoLicencia.nombre,
        dmy(s.fechaDesde), s.continua ? 'continúa' : dmy(s.fechaHasta), String(s.diasComputados),
        disp?.correlativo && disp.anio ? numeroRRHH(inst.cuof, disp.correlativo, disp.anio) : disp?.numero ?? res?.numero ?? '', rm, disp ? disp.emisor : res?.emisor ?? '',
      ]);
      for (const alta of s.instrumentos.filter((i) => i.tipo === 'ACTO' && /alta/i.test(i.emisor)))
        filas.push(['', 'Alta médica', dmy(alta.fecha), '', '', 'S/N', '', '']);
    }
    filas.push(['', 'Total de días', '', '', String(total), '', '', '']);
    const buffer = await generarPdf({ titulo: `Informe de licencias ${docente.apellido}`, margin: 48 }, (doc) => {
      doc.font('Helvetica-Bold').fontSize(12).text(inst.nombre, { align: 'center' });
      doc.font('Helvetica').fontSize(9).text(`${inst.localidad ?? ''}${inst.cuof ? ` · CUOF ${inst.cuof}` : ''}`, { align: 'center' });
      doc.moveDown(1).fontSize(10).text(`${inst.localidad ?? ''}, ${fechaLarga(hoy())}`, { align: 'right' });
      if (dto.numeroNota) doc.text(`Nota N° ${dto.numeroNota}`, { align: 'left' });
      doc.moveDown(0.6).text('A la Dirección de Recursos Humanos\nMinisterio de Educación\nS/D').moveDown(0.6)
        .text(`Se informan las licencias de ${docente.apellido}, ${docente.nombre}, D.N.I. N° ${dniConPuntos(docente.dni)}${dto.desde || dto.hasta ? `, entre el ${dmy(desde)} y el ${dmy(hasta)}` : ''}:`, { align: 'justify' });
      doc.moveDown(0.5);
      tabla(doc, [
        { titulo: 'Código y artículo', ancho: 70 }, { titulo: 'Descripción', ancho: 110 }, { titulo: 'Desde', ancho: 52, alinear: 'center' }, { titulo: 'Hasta', ancho: 52, alinear: 'center' },
        { titulo: 'Días', ancho: 30, alinear: 'center' }, { titulo: 'N° Disposición', ancho: 70 }, { titulo: 'N° R.M.', ancho: 50 }, { titulo: 'Otorga', ancho: 65 },
      ], filas, { tamano: 7.5 });
      doc.moveDown(4).text('_______________________________', { align: 'right' }).text(`${inst.nombreAutoridad ? `${inst.nombreAutoridad}\n` : ''}${inst.tituloAutoridad}`, { align: 'right' });
    });
    return { nombre: `informe-licencias-${docente.dni}.pdf`, buffer };
  }

  // ─────────── Nota de elevación ───────────

  async notaElevacion(a: Actor, solicitudId: string, dto: NotaElevacionDto) {
    const s = await this.prisma.solicitudLicencia.findFirst({
      where: { id: solicitudId, institucionId: a.institucionId },
      include: { docente: true, designaciones: { include: { variante: true }, take: 1 }, institucion: true },
    });
    if (!s) throw new NotFoundException('Solicitud no encontrada');
    const inst = s.institucion, v = s.designaciones[0]?.variante;
    const marcados = new Set(dto.adjuntos.map((x) => x.toLowerCase()));
    const lista = [...ADJUNTOS_ELEVACION, ...dto.adjuntos.filter((x) => !ADJUNTOS_ELEVACION.some((y) => y.toLowerCase() === x.toLowerCase()))];
    const buffer = await generarPdf({ titulo: `Nota ${dto.numero}`, margin: 56 }, (doc) => {
      doc.font('Helvetica-Bold').fontSize(12).text(inst.nombre, { align: 'center' });
      doc.font('Helvetica').fontSize(9).text(`${inst.localidad ?? ''}${inst.cuof ? ` · CUOF ${inst.cuof}` : ''}${inst.cue ? ` · CUE ${inst.cue}` : ''}`, { align: 'center' });
      doc.moveDown(1).fontSize(10.5).text(`${inst.localidad ?? ''}, ${fechaLarga(hoy())}`, { align: 'right' });
      doc.text(`Nota N° ${dto.numero}`);
      doc.moveDown(0.8).text(`A la ${dto.destinatario}\nS/D`);
      doc.moveDown(0.8).text(dto.cuerpo ?? (
        `Tengo el agrado de dirigirme a Ud. a fin de elevar el pedido de ${s.docente.apellido}, ${s.docente.nombre}, D.N.I. N° ${dniConPuntos(s.docente.dni)}, ` +
        `${v ? `encuadrado en el código ${v.codigo} (art. ${formatoArticulo(v.encuadreLegal)})` : ''}, a partir del ${dmy(s.fechaDesde)}, con la documentación que se detalla:`), { align: 'justify' });
      doc.moveDown(0.6);
      // Solo el código y el artículo: el motivo en texto no sale de la institución.
      for (const x of lista) doc.text(`${marcados.has(x.toLowerCase()) ? '[X]' : '[  ]'}  ${x}`, { indent: 18 });
      doc.moveDown(0.8).text('Sin otro particular, saludo a Ud. atentamente.');
      doc.moveDown(4).text('_______________________________', { align: 'right' }).text(`${inst.nombreAutoridad ? `${inst.nombreAutoridad}\n` : ''}${inst.tituloAutoridad}`, { align: 'right' });
    });
    return { nombre: `nota-elevacion-${dto.numero.replace(/[^\w-]+/g, '-')}.pdf`, buffer };
  }
}

export interface DatosConstancia {
  filas: string[][]; fuentes: { id: string; revision: number }[]; fecha: string; corte: string;
  agente: { apellido: string; nombre: string; dni: string };
  institucion: { nombre: string; localidad: string | null; cue: string | null; titulo: string; autoridad: string | null };
}

/** Constancia de servicios dibujada SOLO a partir de su snapshot. La zona de firma queda en blanco: no se simula firma. */
export function dibujarConstancia(doc: PDFKit.PDFDocument, d: DatosConstancia, referencia: string) {
  const inst = d.institucion, fecha = new Date(d.fecha), corte = new Date(d.corte);
  const organo = /rector/i.test(inst.titulo) ? 'La Rectoría' : 'La Dirección';
  const suplente = d.filas.some((f) => f[1] === REVISTA_LARGA.SUPLENTE);
  const siguiente = corte.getUTCFullYear() + 1;
  doc.font('Helvetica-Bold').fontSize(13).text(inst.nombre, { align: 'center' });
  if (inst.localidad) doc.font('Helvetica').fontSize(9).text(`${inst.localidad}${inst.cue ? ` · CUE ${inst.cue}` : ''}`, { align: 'center' });
  doc.moveDown(1).font('Helvetica-Bold').fontSize(12).text('CONSTANCIA DE SERVICIOS PRESTADOS', { align: 'center' });
  doc.font('Helvetica').fontSize(8).text(`Corte ${dmy(corte)} · ${referencia}`);
  doc.moveDown(1).font('Helvetica').fontSize(10.5).text(
    `${organo} del ${inst.nombre} certifica que ${d.agente.apellido.toUpperCase()}, ${d.agente.nombre}, D.N.I. N° ${dniConPuntos(d.agente.dni)}, ` +
    'se ha desempeñado en este establecimiento en los siguientes períodos:', { align: 'justify' });
  doc.moveDown(0.6);
  tabla(doc, [
    { titulo: 'Cargos', ancho: 170 }, { titulo: 'Sit. Rev.', ancho: 52 }, { titulo: 'Disp. N° Alta', ancho: 54 }, { titulo: 'Disp. N° Baja', ancho: 54 },
    { titulo: 'Alta', ancho: 56, alinear: 'center' }, { titulo: 'Baja', ancho: 97, alinear: 'center' },
  ], d.filas, { tamano: 8 });
  doc.moveDown(0.8).fontSize(10);
  if (suplente) doc.font('Helvetica-Bold').text(`En el ítem CONTINUA para el InSSSeP debe decir hasta la Primera Obligación Concurrente del año ${siguiente}.`).font('Helvetica').moveDown(0.6);
  doc.text(
    `Se extiende la presente constancia a pedido del interesado en ${inst.localidad ?? '__________'}, ${fecha.getUTCDate() === 1 ? 'al primer día' : `a los ${enLetras(fecha.getUTCDate())} días`} del mes de ` +
    `${MESES[fecha.getUTCMonth()]} de ${enLetras(fecha.getUTCFullYear())}, a efectos de ser presentada ante las autoridades que lo requieran.`, { align: 'justify' });
  if (doc.y > doc.page.height - 150) doc.addPage();
  doc.moveDown(4).text('_______________________________', { align: 'right' }).text(`${inst.autoridad ? `${inst.autoridad}\n` : ''}${inst.titulo}`, { align: 'right' });
  if (referencia.startsWith('Folio')) doc.moveDown(1).fontSize(7).fillColor('#374151').text('Firma manuscrita y sello requeridos: este archivo no contiene firma digital.', { align: 'right' }).fillColor('black');
}

/** Datos mínimos para dibujar un IL: los de la vista previa o los del snapshot emitido. */
export type DatosDibujoIL = Pick<InformeIL, 'planilla' | 'titulo' | 'periodo' | 'institucion' | 'filas'> & { conteos?: { excluidas: number } };
/** Marca de la emisión: borrador (sin folio) u oficial (folio, plantilla y huella del snapshot). */
export type MarcaIL = { borrador: true } | { borrador: false; folio: number; anio: number; plantilla: string; huella: string; rectifica?: number | null };

/** Dibuja el IL-01 / IL-02 en hojas de 15 filas, con encabezado y zona de firma en blanco en cada hoja. */
export function dibujarIL(doc: PDFKit.PDFDocument, inf: DatosDibujoIL, marca: MarcaIL) {
  const il1 = inf.planilla === 'IL1';
  const cols: ColumnaTabla[] = [
    { titulo: 'N° Documento', ancho: 52 }, { titulo: 'Sexo', ancho: 24, alinear: 'center' }, { titulo: 'Apellido y Nombre', ancho: 130 },
    { titulo: 'Cód. Cargo/Hs', ancho: 38, alinear: 'center' }, { titulo: 'Descripción Cargo/Hs', ancho: 76 }, { titulo: 'Sit. Rev.', ancho: 28, alinear: 'center' },
    { titulo: 'Cód. Licencia', ancho: 42, alinear: 'center' }, { titulo: 'Artículo', ancho: 44, alinear: 'center' },
    ...(il1 ? [] : [{ titulo: 'Sanciones', ancho: 42, alinear: 'center' as const }]),
    { titulo: 'Instrumento legal', ancho: 62 }, { titulo: 'Desde', ancho: 44, alinear: 'center' }, { titulo: 'Hasta', ancho: 44, alinear: 'center' },
    ...(il1 ? [{ titulo: 'Establec. hasta', ancho: 56, alinear: 'center' as const }] : []),
  ];
  const POR_FOLIO = 15;
  // Reservar cabecera, fecha, sello y firma en cada página, incluso con campos multilínea.
  const disponible = doc.page.height - doc.page.margins.top - doc.page.margins.bottom - 65 - 90
    - altoFila(doc, cols, cols.map(c => c.titulo), 7.5, true);
  const paginas: string[][][] = [[]];
  let usado = 0;
  for (const r of inf.filas) {
    const fila = [r.dni, r.sexo, r.apellidoNombre, r.codigoCargo, r.descripcionCargo, r.revista, r.codigoLicencia, r.articulo,
      ...(il1 ? [] : [r.sancion]), r.instrumento, r.desde, r.hasta, ...(il1 ? [r.establecimientoHasta] : [])];
    const alto = altoFila(doc, cols, fila, 7.5);
    if (alto > disponible) throw new ConflictException('Una fila excede el espacio de la plantilla');
    if (usado + alto > disponible || paginas.at(-1)!.length === POR_FOLIO) {
      paginas.push([]);
      usado = 0;
    }
    paginas.at(-1)!.push(fila);
    usado += alto;
  }
  const folios = paginas.length;
  for (let f = 0; f < folios; f++) {
    if (f) doc.addPage();
    const x0 = doc.page.margins.left, ancho = doc.page.width - x0 * 2;
    doc.lineWidth(0.6).rect(x0, doc.y, 150, 44).stroke();
    doc.font('Helvetica').fontSize(7).text('Sello regional · A.S. N°', x0 + 4, doc.y + 4);
    doc.font('Helvetica-Bold').fontSize(11).text(inf.titulo, x0 + 160, doc.page.margins.top, { width: ancho - 320, align: 'center' });
    doc.font('Helvetica').fontSize(8.5)
      .text(`Mes / Año: ${inf.periodo}`, x0 + 160, doc.page.margins.top + 25, { width: ancho - 320, align: 'center' })
      .text(`Código de Oficina / Anexo: ${inf.institucion.cuof ?? '—'}     Unidad Educativa: ${inf.institucion.nombre}`, x0 + 160, doc.page.margins.top + 37, { width: ancho - 320, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(9).text(marca.borrador ? 'BORRADOR · sin folio' : `Folio N° ${marca.folio}/${marca.anio}`, x0 + ancho - 150, doc.page.margins.top + 4, { width: 150, align: 'right' });
    doc.font('Helvetica').fontSize(8).text(`Hoja ${f + 1} de ${folios}`, x0 + ancho - 150, doc.page.margins.top + 16, { width: 150, align: 'right' });
    if (!marca.borrador && marca.rectifica) doc.fontSize(7).text(`Rectifica folio N° ${marca.rectifica}/${marca.anio}`, x0 + ancho - 150, doc.page.margins.top + 27, { width: 150, align: 'right' });
    if (marca.borrador) {
      doc.save().rotate(-20, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('Helvetica-Bold').fontSize(90).fillColor('#E5E7EB')
        .text('BORRADOR', 0, doc.page.height / 2 - 50, { width: doc.page.width, align: 'center', lineBreak: false }).restore().fillColor('black');
    }
    doc.x = x0; doc.y = doc.page.margins.top + 65;
    const filas = paginas[f];
    if (!filas.length) filas.push(cols.map((_, i) => (i === 2 ? (inf.conteos?.excluidas ? 'Sin filas validadas' : 'Sin novedades en el mes') : '')));
    tabla(doc, cols, filas, { tamano: 7.5 });
    doc.moveDown(1).font('Helvetica').fontSize(8);
    if (marca.borrador && inf.conteos?.excluidas)
      doc.font('Helvetica-Bold').text(`${inf.conteos.excluidas} candidata(s) excluida(s) por validación: consulte la vista previa.`, x0).font('Helvetica');
    doc.text('Observaciones: _________________________________________________________      Fecha: ____ / ____ / ______', x0);
    doc.moveDown(2.2).text('_______________________________', x0 + ancho - 220, doc.y, { width: 220, align: 'center' })
      .text(`Firma y sello · ${inf.institucion.tituloAutoridad}${inf.institucion.nombreAutoridad ? ` · ${inf.institucion.nombreAutoridad}` : ''}`, x0 + ancho - 220, doc.y, { width: 220, align: 'center' });
    if (!marca.borrador) doc.fontSize(6.5).fillColor('#374151')
      .text(`Plantilla ${marca.plantilla} · Huella ${marca.huella.slice(0, 16)} · Firma manuscrita requerida: este archivo no contiene firma digital.`, x0, doc.y + 4).fillColor('black');
    doc.x = x0;
  }
}

const revisiones={where:{estado:{in:['PENDIENTE','EN_REVISION']}},select:{id:true},take:1};
function enVentana(desde:Date,hasta:Date) {
  return {OR:[
    {periodos:{some:vigentesEnIntervalo(desde,hasta)}},
    {asistencias:{some:{fecha:{gte:desde,lte:hasta}}}},
    {solicitudes:{some:{solicitud:{estado:{in:OTORGADAS},fechaDesde:{lte:hasta},fechaHasta:{gte:desde}}}}},
  ]};
}

// Un alta a mitad de mes es válida. Un día de licencia sin vigencia requiere revisión.
function problemaPlanilla(g:{docenteId:string;periodos:Fuente[];asistencias:{fecha:Date}[];
  solicitudes:{solicitud:{institucionId:string;docenteId:string;fechaDesde:Date;fechaHasta:Date;incidencias:{id:string}[]}}[]},
  desde:Date,hasta:Date,institucionId:string) {
  const tramos=segmentar(desde,hasta,g.periodos);
  const efectivos=tramos.filter(t=>t.pendiente!=='SIN_COBERTURA');
  if(ambiguo(efectivos)||new Set(efectivos.map(t=>t.instrumento)).size>1||
    tramos.slice(1,-1).some(t=>t.pendiente))
    return 'Hay cambios o huecos en el historial. Consulte los tramos para revisión';
  if(g.asistencias.some(x=>!g.periodos.some(p=>cruza(p,x.fecha,x.fecha))))
    return 'Asistencia sin vigencia acreditada';
  for(const {solicitud:s} of g.solicitudes){
    if(s.institucionId!==institucionId||s.docenteId!==g.docenteId||s.incidencias.length||
      ambiguo(segmentar(max(desde,s.fechaDesde),min(hasta,s.fechaHasta),g.periodos)))
      return 'La licencia tiene cobertura laboral pendiente';
  }
  return null;
}
