import type { Tramo } from '../cargos/tramos';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SerieDisposicion } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { Actor, tienePermiso } from '../../common/actor';
import { P } from '../../common/permisos';
import { formatoISO, hoy } from '../../common/fechas';
import { accesoCompleto } from '../../common/sensitive/sensitive-data.policy';
import { PLANTILLA_DISPOSICION, puertaDocumental } from '../secretaria/documentos/acreditacion.service';
import { type Doc, generarPdf } from '../secretaria/documentos/pdf';
import { numeroInterno, serieDeMotivo } from '../secretaria/normalizacion';

type Tx = Prisma.TransactionClient;

/** Órgano que dispone según el título de la autoridad (en un IES el "Director" del nomenclador es el Rector). */
export const organoQueDispone = (titulo: string | null | undefined) => (/rector/i.test(titulo ?? '') ? 'EL RECTORADO' : 'LA DIRECCIÓN');

/** Actos que se registran en el libro sin número de disposición. */
export const ACTOS_SIN_NUMERO = { ALTA_MEDICA: 'Alta médica', RENUNCIA: 'Renuncia' } as const;
export type ActoSinNumero = keyof typeof ACTOS_SIN_NUMERO;

const fechaLarga = (f: Date) => f.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const REVISTA: Record<string, string> = { TITULAR: 'titular', INTERINO: 'interino/a', TRANSITORIO: 'transitorio/a', SUPLENTE: 'suplente', PROVISIONAL: 'provisional' };
const AVISO_RECONSTRUIDA = 'RECONSTRUCCIÓN CON DATOS ACTUALES — NO ES EL ORIGINAL EMITIDO';

/** Todo lo que imprime la disposición, ya resuelto en texto. Se guarda al emitir y no se vuelve a calcular. */
export interface SnapshotDisposicion {
  institucion: string; numero: string; lugarFecha: string; visto: string; considerando: string; organo: string;
  articulo1: string; designaciones: string[]; firma: string[];
}

const INCLUIR = {
  coberturaAprobada: { select: { datos: true } },
  institucion: true,
  docente: true,
  reconocimientos: { orderBy: { createdAt: 'asc' } },
  tipoLicencia: { select: { nombre: true, sensible: true } },
  motivoNomenclador: true,
  designaciones: { include: { designacion: { include: { curso: true } }, variante: true } },
  instrumentos: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.SolicitudLicenciaInclude;
type SolicitudCompleta = Prisma.SolicitudLicenciaGetPayload<{ include: typeof INCLUIR }>;

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** `interrupcion`: texto del artículo 1.º cuando la disposición no concede sino que interrumpe. */
export function datosDisposicion(s: SolicitudCompleta, disp: { numero: string; fecha: Date }, interrupcion?: string): SnapshotDisposicion {
  const fuentes = s.coberturaAprobada?.datos as unknown as { designacionId: string; tramos: Tramo[] }[] | undefined;
  const designaciones = s.designaciones.map((d) => {
    const g = Array.isArray(fuentes) ? fuentes.find((x) => x.designacionId === d.designacionId)?.tramos[0] : undefined;
    if (!g?.revista || !g.cargo) throw new ConflictException('La disposición requiere una cobertura aprobada verificable');
    return `${g.cargo}${g.materia ? ` – ${g.materia}` : ''}${d.designacion.curso ? ` – ${d.designacion.curso.nombre}` : ''}, ${REVISTA[g.revista] ?? ''}` +
      `${d.variante ? ` (código ${d.variante.codigo}, encuadre ${d.variante.encuadreLegal ?? '—'})` : ''}.`;
  });
  if (!designaciones.length) throw new ConflictException('La disposición requiere una cobertura aprobada verificable');
  const tramos = Array.isArray(s.tramosHaberes) ? (s.tramosHaberes as { dias: number; pct: number }[]) : [];
  const pago = tramos.length
    ? tramos.map((t) => `${t.dias} días con el ${t.pct} % de haberes`).join(' y ')
    : s.pctHaberes === null ? 'según corresponda' : s.pctHaberes === 0 ? 'sin goce de haberes' : s.pctHaberes === 100 ? 'con goce íntegro de haberes' : `con el ${s.pctHaberes} % de haberes`;
  const dictamen = s.instrumentos.find((i) => i.tipo === 'DICTAMEN' && i.favorable !== false);
  const sr01 = dictamen ? s.reconocimientos.find((r) => r.instrumentoId === dictamen.id) : undefined;
  const persona = `${s.docente.apellido}, ${s.docente.nombre}`;
  const motivo = s.motivoNomenclador ? `${s.motivoNomenclador.codigo} – ${s.motivoNomenclador.nombre.toLowerCase()}` : s.tipoLicencia.nombre;
  const hasta = s.continua ? 'y continúa' : `hasta el ${fechaLarga(s.fechaHasta)} (${s.diasComputados} días)`;
  const concede = serieDeMotivo(s.motivoNomenclador?.codigo) === 'JUSTIFICADAS' ? `Justificar la inasistencia de ${persona} por` : `Conceder a ${persona} licencia por`;
  return {
    institucion: s.institucion.nombre, numero: disp.numero,
    lugarFecha: `${s.institucion.domicilio ?? ''}${s.institucion.domicilio ? ', ' : ''}${fechaLarga(disp.fecha)}`,
    visto: `la solicitud ${s.numero} presentada por ${persona} (DNI ${s.docente.dni}, legajo ${s.docente.legajo}); y`,
    considerando: `que la licencia encuadra en ${[...new Set(s.designaciones.map((d) => `el art. ${d.variante?.encuadreLegal ?? '—'} de la Ley 647-E`))].join(' y ')}` +
      `${dictamen ? `, con dictamen de Reconocimientos Médicos (SR-01 N.º ${dictamen.numero}) del ${fechaLarga(dictamen.fecha)}${sr01 ? ` por ${sr01.diasCorridos} días corridos` : ''}` : ''}` +
      `${s.excepcionInstrumento ? `, y con la excepción dispuesta por ${s.excepcionInstrumento}` : ''};`,
    organo: organoQueDispone(s.institucion.tituloAutoridad),
    articulo1: interrupcion
      ? `${interrupcion}, de ${persona}, en las siguientes designaciones:`
      : `${concede} ${motivo} desde el ${fechaLarga(s.fechaDesde)} ${hasta}, ${pago}, en las siguientes designaciones:`,
    designaciones,
    firma: [s.institucion.nombreAutoridad, s.institucion.tituloAutoridad].filter((x): x is string => !!x),
  };
}

function dibujar(doc: Doc, d: SnapshotDisposicion, aviso?: string) {
  const parrafo = (titulo: string, texto: string) => doc.font('Helvetica-Bold').text(titulo, { continued: true }).font('Helvetica').text(texto);
  if (aviso) doc.font('Helvetica-Bold').fontSize(9).fillColor('#9C2424').text(aviso, { align: 'center' }).fillColor('black').moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(13).text(d.institucion, { align: 'center' });
  doc.moveDown(0.5).fontSize(12).text(`DISPOSICIÓN N.º ${d.numero}`, { align: 'center' });
  doc.font('Helvetica').fontSize(10).text(d.lugarFecha, { align: 'center' });
  doc.moveDown(1.5).fontSize(11);
  parrafo('VISTO: ', d.visto);
  doc.moveDown(0.5);
  parrafo('CONSIDERANDO: ', d.considerando);
  doc.moveDown(0.5).text('Por ello,');
  doc.moveDown(0.5).font('Helvetica-Bold').text(`${d.organo} DISPONE:`, { align: 'center' });
  doc.moveDown(0.5);
  parrafo('Artículo 1.º: ', d.articulo1);
  for (const x of d.designaciones) doc.text(`• ${x}`, { indent: 18 });
  doc.moveDown(0.5);
  parrafo('Artículo 2.º: ', 'Notificar al interesado, registrar y archivar.');
  doc.moveDown(4).text('_______________________________', { align: 'right' }).text(d.firma.join('\n'), { align: 'right' });
}

/**
 * Disposiciones de la escuela. Se numeran al autorizar las licencias que otorga el Director. El original se guarda en
 * la misma transacción y la descarga devuelve siempre esos bytes, aunque después cambien el legajo o la autoridad.
 */
@Injectable()
export class DisposicionesService {
  constructor(private prisma: PrismaService) {}

  /**
   * Siguiente número de la serie (LICENCIAS o JUSTIFICADAS) en el año. Se asigna al emitir, dentro de la transacción:
   * sin huecos ni preasignación (el libro en papel tenía números reservados hasta 1000/26). Las muestras tienen
   * secuencia propia y no ocupan la serie oficial.
   */
  async siguienteNumero(tx: Tx, institucionId: string, anio: number, serie: SerieDisposicion, muestra = false) {
    const tipo = `DISPOSICION_${muestra ? 'MUESTRA_' : ''}${serie}`;
    const [fila] = await tx.$queryRaw<{ ultimo: number }[]>`
      INSERT INTO "secuencias_documentos" ("institucion_id", "tipo", "anio", "ultimo") VALUES (${institucionId}, ${tipo}, ${anio}, 1)
      ON CONFLICT ("institucion_id", "tipo", "anio") DO UPDATE SET "ultimo" = "secuencias_documentos"."ultimo" + 1
      RETURNING "ultimo"`;
    const correlativo = Number(fila.ultimo);
    return { serie, correlativo, anio, numero: numeroInterno(correlativo, anio) };
  }

  /** Evidencia que respalda la disposición: plantilla vigente hoy y cada regla vigente al inicio de la licencia. */
  private async control(tx: Tx, s: SolicitudCompleta, fecha: Date) {
    const { puerta } = await puertaDocumental(tx, s.institucion, 'DISPOSICION', fecha, fecha);
    const { articulos } = await puertaDocumental(tx, s.institucion, 'DISPOSICION', s.fechaDesde, s.fechaDesde);
    const bloqueos = [...puerta.bloqueos];
    const reglas = s.designaciones.map((d) => {
      const r = articulos.find((x) => d.reglaId && x.articulo.reglaId === d.reglaId);
      if (!r) bloqueos.push(`Falta acreditar la norma del código ${d.variante?.codigo ?? 'sin clasificar'}`);
      return { designacionId: d.designacionId, reglaId: d.reglaId, revisionId: r?.revision.id ?? null };
    });
    return { bloqueos: [...new Set(bloqueos)], evidencia: { plantilla: puerta.evidencia, reglas } };
  }

  /**
   * Emite la disposición de una solicitud autorizada por la escuela, en la serie que corresponde a su motivo.
   * En producción exige norma y plantilla acreditadas: si faltan, falla y revierte la autorización. Fuera de
   * producción solo salen muestras. `observaciones` distingue las de un movimiento (p. ej. una interrupción).
   */
  async emitir(tx: Tx, a: Actor, solicitudId: string, observaciones?: string) {
    const fecha = hoy(), emitida = new Date();
    const s = await tx.solicitudLicencia.findUniqueOrThrow({ where: { id: solicitudId }, include: INCLUIR });
    const muestra = process.env.NODE_ENV !== 'production';
    const { bloqueos, evidencia } = await this.control(tx, s, fecha);
    if (!muestra && bloqueos.length)
      throw new ConflictException({ codigo: 'DISPOSICION_BLOQUEADA', message: 'No se puede emitir la disposición: falta acreditar la documentación que la respalda', errores: bloqueos });
    const n = await this.siguienteNumero(tx, a.institucionId, fecha.getUTCFullYear(), serieDeMotivo(s.motivoNomenclador?.codigo), muestra);
    const instrumento = await tx.instrumentoLegal.create({
      data: {
        institucionId: a.institucionId, solicitudId, tipo: 'DISPOSICION', fecha, favorable: true, observaciones, registradoPorId: a.usuarioId,
        emisor: s.institucion.tituloAutoridad.replace(/\/a$/, '') || 'Dirección',
        ...(muestra ? { numero: `MUESTRA-${n.numero}` } : { numero: n.numero, serie: n.serie, correlativo: n.correlativo, anio: n.anio }),
      },
    });
    const datos = datosDisposicion(s, instrumento, observaciones);
    const pdf = await generarPdf({ titulo: `Disposición ${instrumento.numero}`, fecha: emitida, muestra, margin: 56 }, (doc) => dibujar(doc, datos));
    await tx.disposicionEmitida.create({
      data: {
        instrumentoId: instrumento.id, plantilla: PLANTILLA_DISPOSICION, muestra, emitida, pdf: new Uint8Array(pdf), sha256: sha256(pdf),
        snapshot: JSON.parse(JSON.stringify({ ...datos, serie: n.serie, acreditacion: { ...evidencia, bloqueos } })) as Prisma.InputJsonValue,
      },
    });
    return instrumento;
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

  /** Original de la disposición. Si el tipo es sensible o reservado, solo lo ven el titular y quien tiene datos_sensibles.ver. */
  async pdf(a: Actor, solicitudId: string): Promise<{ nombre: string; buffer: Buffer }> {
    const s = await this.prisma.solicitudLicencia.findFirst({ where: { id: solicitudId, institucionId: a.institucionId }, include: INCLUIR });
    if (!s) throw new NotFoundException('Solicitud no encontrada');
    const puedeVer = (a.docenteId && s.docenteId === a.docenteId) || [P.LICENCIAS_VER_TODAS, P.LICENCIAS_REVISAR].some((p) => tienePermiso(a, p));
    if (!puedeVer) throw new ForbiddenException();
    if ((s.tipoLicencia.sensible || s.reservada) && !accesoCompleto(a, s.docenteId)) throw new ForbiddenException('La disposición contiene datos sensibles');
    const disp = s.instrumentos.find((i) => i.tipo === 'DISPOSICION');
    if (!disp) throw new NotFoundException('La solicitud no tiene disposición');
    const nombre = `disposicion-${disp.numero.replace('/', '-')}.pdf`;
    const original = await this.prisma.disposicionEmitida.findUnique({ where: { instrumentoId: disp.id } });
    if (original) {
      const buffer = Buffer.from(original.pdf);
      if (sha256(buffer) !== original.sha256) throw new ConflictException('El original de la disposición no supera la verificación de integridad');
      return { nombre, buffer };
    }
    // Anterior a la conservación del original (o importada del libro): se arma con los datos actuales y se avisa.
    const datos = datosDisposicion(s, disp);
    return { nombre: `reconstruida-${nombre}`, buffer: await generarPdf({ titulo: `Disposición ${disp.numero}`, margin: 56 }, (doc) => dibujar(doc, datos, AVISO_RECONSTRUIDA)) };
  }
}
