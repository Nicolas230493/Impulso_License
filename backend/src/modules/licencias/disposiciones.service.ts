import type { Tramo } from '../cargos/tramos';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SerieDisposicion } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { Actor, tienePermiso } from '../../common/actor';
import { P } from '../../common/permisos';
import { formatoISO, hoy } from '../../common/fechas';
import { accesoCompleto } from '../../common/sensitive/sensitive-data.policy';
import { NOMBRE_APP, PIE_INFORMES } from '../reportes/exportar';
import { numeroInterno, serieDeMotivo } from '../secretaria/normalizacion';

type Tx = Prisma.TransactionClient;

/** Órgano que dispone según el título de la autoridad (en un IES el "Director" del nomenclador es el Rector). */
export const organoQueDispone = (titulo: string | null | undefined) => (/rector/i.test(titulo ?? '') ? 'EL RECTORADO' : 'LA DIRECCIÓN');

/** Actos que se registran en el libro sin número de disposición. */
export const ACTOS_SIN_NUMERO = { ALTA_MEDICA: 'Alta médica', RENUNCIA: 'Renuncia' } as const;
export type ActoSinNumero = keyof typeof ACTOS_SIN_NUMERO;

const fechaLarga = (f: Date) => f.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const REVISTA: Record<string, string> = { TITULAR: 'titular', INTERINO: 'interino/a', TRANSITORIO: 'transitorio/a', SUPLENTE: 'suplente', PROVISIONAL: 'provisional' };

/**
 * Disposiciones de la escuela (fase 4). Se numeran al autorizar las licencias que otorga el Director y el PDF se
 * genera a pedido desde los datos registrados, así siempre coincide con la base.
 */
@Injectable()
export class DisposicionesService {
  constructor(private prisma: PrismaService) {}

  /**
   * Siguiente número de la serie (LICENCIAS o JUSTIFICADAS) en el año. Se asigna al emitir, dentro de la transacción:
   * sin huecos ni preasignación (el libro en papel tenía números reservados hasta 1000/26).
   */
  async siguienteNumero(tx: Tx, institucionId: string, anio: number, serie: SerieDisposicion) {
    const tipo = `DISPOSICION_${serie}`;
    const [fila] = await tx.$queryRaw<{ ultimo: number }[]>`
      INSERT INTO "secuencias_documentos" ("institucion_id", "tipo", "anio", "ultimo") VALUES (${institucionId}, ${tipo}, ${anio}, 1)
      ON CONFLICT ("institucion_id", "tipo", "anio") DO UPDATE SET "ultimo" = "secuencias_documentos"."ultimo" + 1
      RETURNING "ultimo"`;
    const correlativo = Number(fila.ultimo);
    return { serie, correlativo, anio, numero: numeroInterno(correlativo, anio) };
  }

  /**
   * Emite la disposición de una solicitud autorizada por la escuela, en la serie que corresponde a su motivo.
   * `observaciones` distingue disposiciones propias de un movimiento (p. ej. la interrupción de una licencia).
   */
  async emitir(tx: Tx, a: Actor, solicitudId: string, observaciones?: string) {
    const fecha = hoy();
    const s = await tx.solicitudLicencia.findUniqueOrThrow({ where: { id: solicitudId }, select: { motivoNomenclador: { select: { codigo: true } }, institucion: { select: { tituloAutoridad: true } } } });
    const n = await this.siguienteNumero(tx, a.institucionId, fecha.getUTCFullYear(), serieDeMotivo(s.motivoNomenclador?.codigo));
    return tx.instrumentoLegal.create({
      data: {
        institucionId: a.institucionId, solicitudId, tipo: 'DISPOSICION', numero: n.numero, serie: n.serie, correlativo: n.correlativo, anio: n.anio,
        fecha, emisor: s.institucion.tituloAutoridad.replace(/\/a$/, '') || 'Dirección', favorable: true, observaciones, registradoPorId: a.usuarioId,
      },
    });
  }

  /** Movimiento del libro sin número de disposición (alta médica, renuncia): queda registrado con "S/N". */
  async registrarActo(tx: Tx, a: Actor, solicitudId: string, acto: ActoSinNumero, fecha: Date, observaciones?: string) {
    return tx.instrumentoLegal.create({
      data: {
        institucionId: a.institucionId, solicitudId, tipo: 'ACTO', numero: 'S/N', fecha, emisor: ACTOS_SIN_NUMERO[acto], favorable: true,
        observaciones, registradoPorId: a.usuarioId,
      },
    });
  }

  /** PDF de la disposición. Si el tipo es sensible o reservado, solo lo ven el titular y quien tiene datos_sensibles.ver. */
  async pdf(a: Actor, solicitudId: string): Promise<{ nombre: string; buffer: Buffer }> {
    const s = await this.prisma.solicitudLicencia.findFirst({
      where: { id: solicitudId, institucionId: a.institucionId },
      include: {
        coberturaAprobada: {select:{datos:true}},
        institucion: true,
        docente: true,
        reconocimientos: { orderBy: { createdAt: 'asc' } },
        tipoLicencia: { select: { nombre: true, sensible: true } },
        motivoNomenclador: true,
        designaciones: { include: { designacion: { include: { cargo: true, curso: true, espacio: true } }, variante: true } },
        instrumentos: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!s) throw new NotFoundException('Solicitud no encontrada');
    const puedeVer = (a.docenteId && s.docenteId === a.docenteId) || [P.LICENCIAS_VER_TODAS, P.LICENCIAS_REVISAR].some((p) => tienePermiso(a, p));
    if (!puedeVer) throw new ForbiddenException();
    if ((s.tipoLicencia.sensible || s.reservada) && !accesoCompleto(a, s.docenteId)) throw new ForbiddenException('La disposición contiene datos sensibles');
    const disp = s.instrumentos.find((i) => i.tipo === 'DISPOSICION');
    const justifica = disp?.serie === 'JUSTIFICADAS';
    const organo = organoQueDispone(s.institucion.tituloAutoridad);
    if (!disp) throw new NotFoundException('La solicitud no tiene disposición');

    const fuentes=s.coberturaAprobada?.datos as unknown as {designacionId:string;tramos:Tramo[]}[]|undefined;
    if(!Array.isArray(fuentes)||fuentes.length!==s.designaciones.length||fuentes.some(x=>
      !s.designaciones.some(d=>d.designacionId===x.designacionId)||!x.tramos[0]?.revista||!x.tramos[0]?.cargo))
      throw new ConflictException('La disposición requiere una cobertura aprobada verificable');
    const tramos = Array.isArray(s.tramosHaberes) ? (s.tramosHaberes as { dias: number; pct: number }[]) : [];
    const pago = tramos.length
      ? tramos.map((t) => `${t.dias} días con el ${t.pct} % de haberes`).join(' y ')
      : s.pctHaberes === null ? 'según corresponda' : s.pctHaberes === 0 ? 'sin goce de haberes' : s.pctHaberes === 100 ? 'con goce íntegro de haberes' : `con el ${s.pctHaberes} % de haberes`;
    const dictamen = s.instrumentos.find((i) => i.tipo === 'DICTAMEN' && i.favorable !== false);
    const sr01 = dictamen ? s.reconocimientos.find((r) => r.instrumentoId === dictamen.id) : undefined;

    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Disposición ${disp.numero}`, Creator: NOMBRE_APP, Producer: NOMBRE_APP } });
      const partes: Buffer[] = [];
      doc.on('data', (b: Buffer) => partes.push(b));
      doc.on('end', () => resolve(Buffer.concat(partes)));
      doc.on('error', reject);
      doc.font('Helvetica-Bold').fontSize(13).text(s.institucion.nombre, { align: 'center' });
      doc.moveDown(0.5).fontSize(12).text(`DISPOSICIÓN N.º ${disp.numero}`, { align: 'center' });
      doc.font('Helvetica').fontSize(10).text(`${s.institucion.domicilio ?? ''}${s.institucion.domicilio ? ', ' : ''}${fechaLarga(disp.fecha)}`, { align: 'center' });
      doc.moveDown(1.5).fontSize(11);
      doc.font('Helvetica-Bold').text('VISTO: ', { continued: true }).font('Helvetica')
        .text(`la solicitud ${s.numero} presentada por ${s.docente.apellido}, ${s.docente.nombre} (DNI ${s.docente.dni}, legajo ${s.docente.legajo}); y`);
      doc.moveDown(0.5).font('Helvetica-Bold').text('CONSIDERANDO: ', { continued: true }).font('Helvetica')
        .text(`que la licencia encuadra en ${s.designaciones.map((d) => `el art. ${d.variante?.encuadreLegal ?? '—'} de la Ley 647-E`).filter((x, i, l) => l.indexOf(x) === i).join(' y ')}` +
          `${dictamen ? `, con dictamen de Reconocimientos Médicos (SR-01 N.º ${dictamen.numero}) del ${fechaLarga(dictamen.fecha)}${sr01 ? ` por ${sr01.diasCorridos} días corridos` : ''}` : ''}` +
          `${s.excepcionInstrumento ? `, y con la excepción dispuesta por ${s.excepcionInstrumento}` : ''};`);
      doc.moveDown(0.5).text('Por ello,');
      doc.moveDown(0.5).font('Helvetica-Bold').text(`${organo} DISPONE:`, { align: 'center' });
      const motivoTexto = s.motivoNomenclador ? `${s.motivoNomenclador.codigo} – ${s.motivoNomenclador.nombre.toLowerCase()}` : s.tipoLicencia.nombre;
      const hastaTexto = s.continua ? 'y continúa' : `hasta el ${fechaLarga(s.fechaHasta)} (${s.diasComputados} días)`;
      doc.moveDown(0.5).font('Helvetica-Bold').text('Artículo 1.º: ', { continued: true }).font('Helvetica')
        .text(justifica
          ? `Justificar la inasistencia de ${s.docente.apellido}, ${s.docente.nombre} por ${motivoTexto} desde el ${fechaLarga(s.fechaDesde)} ${hastaTexto}, ${pago}, en las siguientes designaciones:`
          : `Conceder a ${s.docente.apellido}, ${s.docente.nombre} licencia por ${motivoTexto} desde el ${fechaLarga(s.fechaDesde)} ${hastaTexto}, ${pago}, en las siguientes designaciones:`);
      for (const d of s.designaciones) {
        const g=fuentes.find(x=>x.designacionId===d.designacionId)!.tramos[0];
        doc.text(`• ${g.cargo}${g.materia ? ` – ${g.materia}` : ''}${d.designacion.curso ? ` – ${d.designacion.curso.nombre}` : ''}, ${REVISTA[g.revista!] ?? ''}` +
          `${d.variante ? ` (código ${d.variante.codigo}, encuadre ${d.variante.encuadreLegal ?? '—'})` : ''}.`, { indent: 18 });
      }
      doc.moveDown(0.5).font('Helvetica-Bold').text('Artículo 2.º: ', { continued: true }).font('Helvetica').text('Notificar al interesado, registrar y archivar.');
      doc.moveDown(4).text('_______________________________', { align: 'right' })
        .text(`${s.institucion.nombreAutoridad ? `${s.institucion.nombreAutoridad}\n` : ''}${s.institucion.tituloAutoridad}`, { align: 'right' });
      doc.page.margins.bottom = 0; // el pie va dentro del margen, sin agregar páginas
      doc.fontSize(7).fillColor('#6B7280').text(`${NOMBRE_APP} · ${PIE_INFORMES} · Generado el ${formatoISO(hoy())}`, 56, doc.page.height - 40, { width: doc.page.width - 112, align: 'center', lineBreak: false });
      doc.end();
    });
    return { nombre: `disposicion-${disp.numero.replace('/', '-')}.pdf`, buffer };
  }
}
