import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoSolicitud } from '@prisma/client';
import ExcelJS from 'exceljs';
import { PrismaService } from '../../../prisma/prisma.service';
import { Actor, tienePermiso } from '../../../common/actor';
import { P } from '../../../common/permisos';
import { diasCorridos, hoy, parseFecha } from '../../../common/fechas';
import { accesoCompleto, ETIQUETA_TIPO_RESERVADO } from '../../../common/sensitive/sensitive-data.policy';
import { NOMBRE_APP, PIE_INFORMES } from '../../reportes/exportar';
import { formatoArticulo, letraRevista, numeroRRHH, obligacionesMes, SIGLAS_LICENCIA } from '../normalizacion';
import { construirIL, InformeIL, PlanillaIL } from './il';
import { ColumnaTabla, dm, dmy, enLetras, fechaLarga, generarPdf, MESES, tabla } from './pdf';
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
    const f = await this.prisma.feriado.findMany({ where: { institucionId: a.institucionId, fecha: { lte: hasta }, OR: [{ fecha: { gte: desde } }, { fechaHasta: { gte: desde } }] }, orderBy: { fecha: 'asc' } });
    const dias = new Set<string>();
    for (const x of f) for (let d = x.fecha; d <= (x.fechaHasta ?? x.fecha); d = new Date(d.getTime() + 86_400_000)) dias.add(d.toISOString().slice(0, 10));
    return { feriados: f, dias };
  }

  // ─────────── IL-01 / IL-02 ───────────

  il(a: Actor, planilla: PlanillaIL, anio: number, mes: number) {
    return construirIL(this.prisma, a, planilla, anio, mes);
  }

  /** PDF con el diseño del modelo oficial: encabezado, folios numerados (15 filas por folio) y pie de firma en cada uno. */
  async ilPdf(a: Actor, planilla: PlanillaIL, anio: number, mes: number) {
    const inf = await this.il(a, planilla, anio, mes);
    const buffer = await generarPdf({ titulo: inf.titulo, layout: 'landscape', margin: 28 }, (doc) => dibujarIL(doc, inf));
    return { nombre: `${planilla === 'IL1' ? 'IL-01' : 'IL-02'}-${anio}-${String(mes).padStart(2, '0')}.pdf`, buffer };
  }

  // ─────────── Planilla mensual de asistencia ───────────

  async planillaMensual(a: Actor, anio: number, mes: number) {
    const desde = inicioDeMes(anio, mes), hasta = finDeMes(anio, mes);
    const [inst, calendario, { feriados, dias }, designaciones] = await Promise.all([
      this.institucion(a),
      this.prisma.calendarioEscolar.findUnique({ where: { institucionId_anio_mes: { institucionId: a.institucionId, anio, mes } } }),
      this.diasNoLaborables(a, desde, hasta),
      this.prisma.designacion.findMany({
        where: { docente: { institucionId: a.institucionId }, fechaDesde: { lte: hasta }, OR: [{ fechaHasta: null }, { fechaHasta: { gte: desde } }] },
        include: {
          docente: { select: { id: true, apellido: true, nombre: true, dni: true } }, cargo: true, espacio: { include: { carrera: true } }, sede: true,
          asistencias: { where: { fecha: { gte: desde, lte: hasta } }, orderBy: { fecha: 'asc' } },
          solicitudes: {
            where: { solicitud: { estado: { in: OTORGADAS }, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } } },
            select: { solicitud: { select: { fechaDesde: true, fechaHasta: true, continua: true, motivoNomenclador: { select: { codigo: true, agrupacion: true } } } } },
          },
        },
        orderBy: [{ docente: { apellido: 'asc' } }, { docente: { nombre: 'asc' } }],
      }),
    ]);
    const habiles = calendario?.diasClase ?? diasHabiles(anio, mes, dias);
    const wb = new ExcelJS.Workbook();
    wb.creator = NOMBRE_APP;
    const ws = wb.addWorksheet(`${MESES[mes - 1].toUpperCase()} ${anio}`.slice(0, 31), { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    const encabezado = [
      [inst.nombre],
      [`CUE: ${inst.cue ?? ''}`, '', `CUOF: ${inst.cuof ?? ''}`, '', `Región: ${inst.region ?? ''}`],
      [`Mes: ${MESES[mes - 1]} ${anio}`, '', `Días hábiles: ${habiles}`],
      [feriados.length ? `Feriados y asuetos: ${feriados.map((f) => `${dm(f.fecha)} ${f.descripcion}`).join('; ')}` : 'Feriados y asuetos: —'],
    ];
    encabezado.forEach((f, i) => { const r = ws.addRow(f); if (i === 0) r.font = { bold: true, size: 13 }; });
    const COLS = ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Unidad Curricular', 'Año', 'Carrera', 'Días', 'Días licencias y permisos', 'Total días licencia', 'Inas. otras causas', 'Inas. justif.', 'Paro', 'Inasistencias', 'Observaciones'];
    const ANCHOS = [28, 11, 7, 6, 18, 28, 6, 8, 6, 30, 8, 18, 18, 6, 18, 20];
    const listado = (titulo: string, filtro: (d: (typeof designaciones)[number]) => boolean) => {
      ws.addRow([]);
      ws.addRow([titulo]).font = { bold: true };
      const cab = ws.addRow(COLS);
      cab.font = { bold: true };
      cab.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }; c.alignment = { wrapText: true, vertical: 'middle' }; c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } }; });
      let totDias = 0, totLic = 0;
      for (const d of designaciones.filter(filtro)) {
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
        const fechas = (pred: (x: (typeof d.asistencias)[number]) => boolean) => d.asistencias.filter(pred).map((x) => dm(x.fecha));
        justif.push(...fechas((x) => x.estado === 'AUSENTE' && x.justificada));
        const paro = d.asistencias.filter((x) => x.estado === 'PARO').length;
        const injust = fechas((x) => x.estado === 'AUSENTE' && !x.justificada);
        const esCargo = d.cargo.tipo === 'CARGO';
        const obligaciones = obligacionesMes({ horasCatedra: d.horasCatedra, esCargo });
        totDias += obligaciones; totLic += diasLic;
        const r = ws.addRow([
          `${d.docente.apellido}, ${d.docente.nombre}`, Number(d.docente.dni), esCargo ? 1 : d.horasCatedra ?? '', letraRevista(d.situacionRevista),
          d.resolucion ?? d.instrumentoNumero ?? '', esCargo ? d.cargo.nombre : d.espacio?.nombre ?? d.cargo.nombre,
          d.espacio?.anioCarrera ? `${d.espacio.anioCarrera}°${d.espacio.division ?? ''}` : '', d.espacio?.carrera?.sigla ?? d.sede?.nombre ?? '',
          obligaciones, lic.join(', '), diasLic || '', otras.join(', '), justif.join(', '), paro || '', injust.join(', '), '',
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
    return { nombre: `planilla-mensual-${anio}-${String(mes).padStart(2, '0')}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
  }

  // ─────────── Planilla de asistencia personal anual ───────────

  private async docenteVisible(a: Actor, docenteId: string) {
    if (!tienePermiso(a, P.DOCENTES_VER) && a.docenteId !== docenteId) throw new ForbiddenException('Solo puede consultar su propio legajo');
    const d = await this.prisma.docente.findFirst({ where: { id: docenteId, institucionId: a.institucionId } });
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
        where: { docenteId, fechaDesde: { lte: hasta }, OR: [{ fechaHasta: null }, { fechaHasta: { gte: desde } }] },
        include: {
          cargo: true, espacio: { include: { carrera: true } },
          asistencias: { where: { fecha: { gte: desde, lte: hasta } } },
          solicitudes: {
            where: { solicitud: { estado: { in: OTORGADAS }, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } } },
            select: { variante: { select: { encuadreLegal: true } }, solicitud: { select: { fechaDesde: true, fechaHasta: true, instrumentos: { where: { tipo: { in: ['DISPOSICION', 'RESOLUCION'] } }, select: { numero: true } } } } },
          },
        },
        orderBy: { fechaDesde: 'asc' },
      }),
    ]);
    if (!designaciones.length) throw new NotFoundException(`El docente no tiene designaciones en ${anio}`);
    const cal = new Map(calendario.map((c) => [c.mes, c]));
    const buffer = await generarPdf({ titulo: `Planilla de asistencia ${anio}`, layout: 'landscape', margin: 28 }, (doc) => {
      designaciones.forEach((g, i) => {
        if (i) doc.addPage();
        doc.font('Helvetica-Bold').fontSize(11).text(inst.nombre, { align: 'center' });
        doc.fontSize(10).text(`Planilla de asistencia, inasistencias y licencias ${anio}`, { align: 'center' });
        doc.moveDown(0.4).font('Helvetica').fontSize(8.5)
          .text(`Apellido y nombres: ${docente.apellido}, ${docente.nombre}     D.N.I.: ${dniConPuntos(docente.dni)}     Situación de revista: ${REVISTA_LARGA[g.situacionRevista]}`)
          .text(g.cargo.tipo === 'CARGO' ? `Cargo: ${g.cargo.nombre}` : `Horas cátedra: ${g.horasCatedra ?? ''} · ${g.espacio?.nombre ?? ''}${g.espacio?.carrera ? ` (${g.espacio.carrera.sigla})` : ''}${g.espacio?.anioCarrera ? ` · ${g.espacio.anioCarrera}° año` : ''}`);
        doc.moveDown(0.4);
        const cols: ColumnaTabla[] = [
          { titulo: 'Mes', ancho: 52 }, { titulo: 'Cal. CL', ancho: 30, alinear: 'center' }, { titulo: 'Cal. OC', ancho: 30, alinear: 'center' },
          { titulo: 'Asist. CL', ancho: 34, alinear: 'center' }, { titulo: 'Inasistencias (fechas)', ancho: 110 }, { titulo: 'Tard. J/I', ancho: 36, alinear: 'center' },
          { titulo: 'Retiro J/I', ancho: 36, alinear: 'center' }, { titulo: 'Licencias D/H', ancho: 100 }, { titulo: 'Disp./Resol. N°', ancho: 66 }, { titulo: 'Art.', ancho: 46 },
          { titulo: 'Paros', ancho: 30, alinear: 'center' }, { titulo: 'Asuetos/Feriados', ancho: 92 }, { titulo: 'Firma del profesor', ancho: 120 },
        ];
        const tot = { cl: 0, oc: 0, asis: 0, paros: 0 };
        const filas: string[][] = [];
        for (let mes = 2; mes <= 12; mes++) {
          const ini = inicioDeMes(anio, mes), fin = finDeMes(anio, mes);
          const c = cal.get(mes);
          const asis = g.asistencias.filter((x) => x.fecha >= ini && x.fecha <= fin);
          const lic = g.solicitudes.filter(({ solicitud: s }) => s.fechaDesde <= fin && s.fechaHasta >= ini);
          const inas = asis.filter((x) => x.estado === 'AUSENTE');
          const cuenta = (estado: string, j: boolean) => asis.filter((x) => x.estado === estado && x.justificada === j).length;
          const paros = asis.filter((x) => x.estado === 'PARO').length;
          const cl = c?.diasClase ?? 0;
          const asistencia = c ? Math.max(0, cl - inas.length - paros - asis.filter((x) => x.estado === 'LICENCIA').length) : 0;
          tot.cl += cl; tot.oc += c?.diasOtrasObligaciones ?? 0; tot.asis += asistencia; tot.paros += paros;
          filas.push([
            MESES[mes - 1], c ? String(cl) : '', c ? String(c.diasOtrasObligaciones) : '', c ? String(asistencia) : '',
            inas.map((x) => `${dm(x.fecha)}${x.justificada ? ' (J)' : ''}`).join(', '),
            `${cuenta('TARDANZA', true)}/${cuenta('TARDANZA', false)}`, `${cuenta('RETIRO', true)}/${cuenta('RETIRO', false)}`,
            lic.map(({ solicitud: s }) => rangoCorto(max(s.fechaDesde, ini), min(s.fechaHasta, fin))).join(', '),
            lic.map(({ solicitud: s }) => s.instrumentos.map((x) => x.numero).join(' ')).filter(Boolean).join(', '),
            [...new Set(lic.map((l) => formatoArticulo(l.variante?.encuadreLegal)).filter(Boolean))].join(', '),
            paros ? String(paros) : '', feriados.filter((f) => f.fecha >= ini && f.fecha <= fin).map((f) => dm(f.fecha)).join(', '), '',
          ]);
        }
        filas.push(['Totales', String(tot.cl), String(tot.oc), String(tot.asis), '', '', '', '', '', '', String(tot.paros || ''), '', '']);
        tabla(doc, cols, filas, { tamano: 7 });
        doc.moveDown(1).fontSize(8).text('Observaciones: ______________________________________________________________________________________________');
        doc.moveDown(2).text('_______________________________', { align: 'right' }).text(`${inst.nombreAutoridad ? `${inst.nombreAutoridad} · ` : ''}${inst.tituloAutoridad}`, { align: 'right' });
      });
    });
    return { nombre: `planilla-personal-${docente.dni}-${anio}.pdf`, buffer };
  }

  // ─────────── Constancia de servicios prestados ───────────

  async constancia(a: Actor, docenteId: string, dto: ConstanciaServiciosDto) {
    const docente = await this.docenteVisible(a, docenteId);
    const fecha = dto.fecha ? parseFecha(dto.fecha) : hoy();
    const [inst, designaciones] = await Promise.all([
      this.institucion(a),
      this.prisma.designacion.findMany({
        where: { docenteId }, include: { cargo: true, espacio: { include: { carrera: true } }, periodos: { orderBy: { alta: 'asc' } } }, orderBy: { fechaDesde: 'asc' },
      }),
    ]);
    if (!designaciones.length) throw new NotFoundException('El docente no tiene designaciones registradas');
    const siguiente = fecha.getUTCFullYear() + 1;
    const filas: string[][] = [];
    for (const g of designaciones) {
      const cargo = g.cargo.tipo === 'CARGO' ? g.cargo.nombre
        : `${String(g.horasCatedra ?? '').padStart(2, '0')}hs. ${g.espacio?.nombre ?? g.cargo.nombre}.${g.espacio?.anioCarrera ? ` ${g.espacio.anioCarrera}° año.` : ''}${g.espacio?.carrera ? ` ${g.espacio.carrera.nombre}` : ''}`;
      const periodos = g.periodos.length ? g.periodos : [{ alta: g.fechaDesde, baja: g.fechaHasta, dispAlta: g.instrumentoNumero ?? g.resolucion, dispBaja: null, hastaPrimeraObligacion: false }];
      periodos.forEach((p, i) => filas.push([
        i === 0 ? cargo : '', i === 0 ? REVISTA_LARGA[g.situacionRevista] : '', p.dispAlta ?? '', p.dispBaja ?? '', dmy(p.alta),
        p.baja ? dmy(p.baja) : p.hastaPrimeraObligacion ? `Primera obligación del período lectivo ${siguiente}` : 'Continúa',
      ]));
    }
    const organo = /rector/i.test(inst.tituloAutoridad) ? 'La Rectoría' : 'La Dirección';
    const suplente = designaciones.some((g) => g.situacionRevista === 'SUPLENTE');
    const buffer = await generarPdf({ titulo: `Constancia de servicios ${docente.apellido}`, margin: 56 }, (doc) => {
      doc.font('Helvetica-Bold').fontSize(13).text(inst.nombre, { align: 'center' });
      if (inst.localidad) doc.font('Helvetica').fontSize(9).text(`${inst.localidad}${inst.cue ? ` · CUE ${inst.cue}` : ''}`, { align: 'center' });
      doc.moveDown(1).font('Helvetica-Bold').fontSize(12).text('CONSTANCIA DE SERVICIOS PRESTADOS', { align: 'center' });
      doc.moveDown(1).font('Helvetica').fontSize(10.5).text(
        `${organo} del ${inst.nombre} certifica que ${docente.apellido.toUpperCase()}, ${docente.nombre}, D.N.I. N° ${dniConPuntos(docente.dni)}, ` +
        'se ha desempeñado en este establecimiento en los siguientes períodos:', { align: 'justify' });
      doc.moveDown(0.6);
      tabla(doc, [
        { titulo: 'Cargos', ancho: 170 }, { titulo: 'Sit. Rev.', ancho: 52 }, { titulo: 'Disp. N° Alta', ancho: 54 }, { titulo: 'Disp. N° Baja', ancho: 54 },
        { titulo: 'Alta', ancho: 56, alinear: 'center' }, { titulo: 'Baja', ancho: 97, alinear: 'center' },
      ], filas, { tamano: 8 });
      doc.moveDown(0.8).fontSize(10);
      if (suplente) doc.font('Helvetica-Bold').text(`En el ítem CONTINUA para el InSSSeP debe decir hasta la Primera Obligación Concurrente del año ${siguiente}.`).font('Helvetica').moveDown(0.6);
      doc.text(
        `Se extiende la presente constancia a pedido del interesado en ${inst.localidad ?? '__________'}, ${fecha.getUTCDate() === 1 ? 'al primer día' : `a los ${enLetras(fecha.getUTCDate())} días`} del mes de ` +
        `${MESES[fecha.getUTCMonth()]} de ${enLetras(fecha.getUTCFullYear())}, a efectos de ser presentada ante las autoridades que lo requieran.`, { align: 'justify' });
      doc.moveDown(4).text('_______________________________', { align: 'right' }).text(`${inst.nombreAutoridad ? `${inst.nombreAutoridad}\n` : ''}${inst.tituloAutoridad}`, { align: 'right' });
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

/** Dibuja el IL-01 / IL-02 en folios de 15 filas, con encabezado y pie de firma en cada folio. */
function dibujarIL(doc: PDFKit.PDFDocument, inf: InformeIL) {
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
  const folios = Math.max(1, Math.ceil(inf.filas.length / POR_FOLIO));
  for (let f = 0; f < folios; f++) {
    if (f) doc.addPage();
    const x0 = doc.page.margins.left, ancho = doc.page.width - x0 * 2;
    doc.lineWidth(0.6).rect(x0, doc.y, 150, 44).stroke();
    doc.font('Helvetica').fontSize(7).text('Sello regional · A.S. N°', x0 + 4, doc.y + 4);
    doc.font('Helvetica-Bold').fontSize(11).text(inf.titulo, x0 + 160, doc.page.margins.top, { width: ancho - 320, align: 'center' });
    doc.font('Helvetica').fontSize(8.5)
      .text(`Mes / Año: ${inf.periodo}`, x0 + 160, doc.page.margins.top + 18, { width: ancho - 320, align: 'center' })
      .text(`Código de Oficina / Anexo: ${inf.institucion.cuof ?? '—'}     Unidad Educativa: ${inf.institucion.nombre}`, x0 + 160, doc.page.margins.top + 30, { width: ancho - 320, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(9).text(`Folio N° ${f + 1} de ${folios}`, x0 + ancho - 150, doc.page.margins.top + 4, { width: 150, align: 'right' });
    doc.x = x0; doc.y = doc.page.margins.top + 52;
    const filas = inf.filas.slice(f * POR_FOLIO, (f + 1) * POR_FOLIO).map((r) => [
      r.dni, r.sexo, r.apellidoNombre, r.codigoCargo, r.descripcionCargo, r.revista, r.codigoLicencia, r.articulo,
      ...(il1 ? [] : [r.sancion]), r.instrumento, r.desde, r.hasta, ...(il1 ? [r.establecimientoHasta] : []),
    ]);
    if (!filas.length) filas.push(cols.map((_, i) => (i === 2 ? 'Sin novedades en el mes' : '')));
    tabla(doc, cols, filas, { tamano: 7.5 });
    doc.moveDown(1).font('Helvetica').fontSize(8).text('Observaciones: ______________________________________________________________________________', x0);
    doc.moveDown(2.2).text('_______________________________', x0 + ancho - 220, doc.y, { width: 220, align: 'center' })
      .text(`Firma y sello · ${inf.institucion.tituloAutoridad}`, x0 + ancho - 220, doc.y, { width: 220, align: 'center' });
    doc.x = x0;
  }
}
