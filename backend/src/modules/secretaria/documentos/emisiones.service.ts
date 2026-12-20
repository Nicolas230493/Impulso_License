import { BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { DocumentoEmitido, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { Actor, tienePermiso } from '../../../common/actor';
import { P } from '../../../common/permisos';
import { fechaCivil } from '../../cargos/vigencia';
import { bloquearCalendario } from '../../asistencias/calendario';
import { huella } from '../../cierres/cierres.service';
import { ArchivosService } from '../../archivos/archivos.service';
import { AuditoriaService } from '../../auditoria/auditoria.service';
import { agrupacionDe, claveArticulo } from '../normalizacion';
import { AGRUPACIONES_IL, construirIL, PLANTILLA_IL, PlanillaIL } from './il';
import { DatosConstancia, DatosDibujoIL, dibujarConstancia, dibujarIL, DocumentosService } from './documentos.service';
import { generarPdf } from './pdf';

type Tx = Prisma.TransactionClient;
export type TipoDocumento = 'IL1' | 'IL2' | 'CONSTANCIA';
export const PLANTILLA_CONSTANCIA = 'servicios-v2';
const VIGENTES = ['PENDIENTE', 'LISTO', 'ERROR'];

export interface PedidoEmision { clave: string; rectificaId?: string; motivo?: string }
type SnapshotIL = DatosDibujoIL & { tipo: PlanillaIL; plantilla: string; anio: number; mes: number; rectifica: { id: string; folio: number } | null };
type SnapshotConstancia = DatosConstancia & { tipo: 'CONSTANCIA'; plantilla: string; rectifica: { id: string; folio: number } | null };

/**
 * SPEC-004 · DOC-004. Emisión oficial versionada:
 *  1. En UNA transacción: verificación (cierre, validación, historia), folio por serie (institución, tipo, año) y
 *     snapshot con su huella, en estado PENDIENTE. La clave del pedido hace idempotentes los reintentos.
 *  2. Fuera de la transacción: el PDF se dibuja SOLO a partir del snapshot, se guarda en almacenamiento privado y
 *     recién entonces pasa a LISTO con su archivo. Si algo falla queda en ERROR y se reintenta con la misma clave.
 * Un emitido no se modifica: rectificar crea una emisión nueva (folio nuevo) vinculada; anular conserva todo con motivo.
 * No hay firma digital: el PDF deja la zona de firma en blanco y lo declara.
 */
@Injectable()
export class EmisionesService {
  private log = new Logger('Emisiones');
  constructor(private prisma: PrismaService, private archivos: ArchivosService, private documentos: DocumentosService, private auditoria: AuditoriaService) {}

  // ─────────── Emitir ───────────

  async emitirIL(a: Actor, planilla: PlanillaIL, anio: number, mes: number, p: PedidoEmision) {
    this.exigir(a, P.DOCUMENTOS_EMITIR);
    if (!Number.isInteger(anio) || anio < 2000 || anio > 2100 || !Number.isInteger(mes) || mes < 1 || mes > 12) throw new BadRequestException('Mes o año inválidos');
    this.validarPedido(p);
    const pedido = huella({ tipo: planilla, anio, mes, rectificaId: p.rectificaId ?? null, motivo: p.motivo?.trim() ?? null });
    const previo = await this.porClave(a, p.clave, pedido);
    if (previo) return this.finalizar(a, previo);
    let doc: DocumentoEmitido;
    try {
      doc = await this.prisma.$transaction(async (tx) => {
        // Excluye cierres y reaperturas simultáneos (toman la institución FOR UPDATE) y serializa emisiones del mismo período.
        await bloquearCalendario(tx, a.institucionId, false);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`emision:${a.institucionId}:${planilla}:${anio}:${mes}`}, 0))`;
        const cierre = await tx.cierreMensual.findUnique({ where: { institucionId_anio_mes: { institucionId: a.institucionId, anio, mes } } });
        if (!cierre || cierre.estado !== 'CERRADO' || cierre.revision < 1)
          throw new ConflictException(`El mes ${String(mes).padStart(2, '0')}/${anio} debe estar cerrado para emitir el ${planilla === 'IL1' ? 'IL-01' : 'IL-02'} oficial. Use el borrador mientras tanto.`);
        const inf = await construirIL(tx, a.institucionId, planilla, anio, mes);
        if (inf.conteos.excluidas) {
          throw new ConflictException({ message: `Hay ${inf.conteos.excluidas} candidata(s) observada(s): la emisión oficial no omite filas. Resuelva los hallazgos y vuelva a intentar.`,
            conteos: inf.conteos });
        }
        const rectifica = await this.vigenteDelPeriodo(tx, a, { tipo: planilla, anio, mes }, p);
        const snapshot: SnapshotIL = {
          tipo: planilla, plantilla: PLANTILLA_IL, planilla, titulo: inf.titulo, periodo: inf.periodo, anio, mes, institucion: inf.institucion,
          filas: inf.filas, conteos: inf.conteos, rectifica,
        };
        // Las candidatas con advertencias quedan en el snapshot (trazabilidad); sin diagnóstico ni motivo en texto.
        return this.crear(tx, a, { tipo: planilla, anio, mes, cierreId: cierre.id, cierreRevision: cierre.revision, plantilla: PLANTILLA_IL,
          snapshot: { ...snapshot, candidatas: inf.candidatas.map(({ fila: _f, ...c }) => c) }, clave: p.clave, pedido, rectificaId: rectifica?.id, motivo: p.motivo });
      });
    } catch (e) {
      const repetido = await this.carreraDeClave(e, a, p.clave, pedido);
      if (repetido) return this.finalizar(a, repetido);
      throw e;
    }
    return this.finalizar(a, doc);
  }

  async emitirConstancia(a: Actor, docenteId: string, fecha: string | undefined, corte: string | undefined, p: PedidoEmision) {
    this.exigir(a, P.DOCUMENTOS_EMITIR);
    this.validarPedido(p);
    const pedido = huella({ tipo: 'CONSTANCIA', docenteId, fecha: fecha ?? null, corte: corte ?? null, rectificaId: p.rectificaId ?? null, motivo: p.motivo?.trim() ?? null });
    const previo = await this.porClave(a, p.clave, pedido);
    if (previo) return this.finalizar(a, previo);
    // Mismos datos que la constancia de SPEC-001; se verifica bajo bloqueo que la historia no cambió al leerlos.
    const { corte: fechaCorte, datos } = await this.documentos.datosConstancia(this.prisma, a, docenteId, fecha, corte);
    let doc: DocumentoEmitido;
    try {
      doc = await this.prisma.$transaction(async (tx) => {
        await this.documentos.historiaIntacta(tx, a, docenteId, fechaCorte, datos.fuentes);
        let rectifica: SnapshotConstancia['rectifica'] = null;
        if (p.rectificaId) {
          const o = await tx.documentoEmitido.findFirst({ where: { id: p.rectificaId, institucionId: a.institucionId, tipo: 'CONSTANCIA', docenteId } });
          if (!o || o.estado !== 'LISTO') throw new ConflictException('Solo se rectifica una constancia lista del mismo agente');
          if (+o.corte! !== +fechaCorte) throw new ConflictException('La rectificación debe tener el mismo corte que la constancia original');
          if (await tx.documentoEmitido.findUnique({ where: { rectificaId: o.id } })) throw new ConflictException('Esa constancia ya fue rectificada: rectifique la última versión');
          rectifica = { id: o.id, folio: o.folio };
        }
        const snapshot: SnapshotConstancia = { ...datos, tipo: 'CONSTANCIA', plantilla: PLANTILLA_CONSTANCIA, rectifica };
        return this.crear(tx, a, { tipo: 'CONSTANCIA', anio: new Date(datos.fecha).getUTCFullYear(), docenteId, corte: fechaCorte, plantilla: PLANTILLA_CONSTANCIA,
          snapshot, clave: p.clave, pedido, rectificaId: rectifica?.id, motivo: p.motivo });
      });
    } catch (e) {
      const repetido = await this.carreraDeClave(e, a, p.clave, pedido);
      if (repetido) return this.finalizar(a, repetido);
      throw e;
    }
    return this.finalizar(a, doc);
  }

  /** Reintento explícito de una emisión en ERROR (o PENDIENTE interrumpida). Nunca recalcula: usa el snapshot guardado. */
  async reintentar(a: Actor, id: string) {
    this.exigir(a, P.DOCUMENTOS_EMITIR);
    return this.finalizar(a, await this.buscar(a, id));
  }

  // ─────────── Consultar y descargar ───────────

  async listar(a: Actor, f: { tipo?: string; anio?: number; mes?: number; docenteId?: string }) {
    const tipos = this.tiposVisibles(a, f.docenteId);
    if (f.tipo && !tipos.includes(f.tipo as TipoDocumento)) throw new ForbiddenException('No tiene acceso a ese tipo de documento');
    const filas = await this.prisma.documentoEmitido.findMany({
      where: { institucionId: a.institucionId, tipo: f.tipo ? f.tipo : { in: tipos }, anio: f.anio, mes: f.mes,
        docenteId: f.docenteId ?? (tienePermiso(a, P.DOCENTES_VER) || tienePermiso(a, P.REPORTES_VER) ? undefined : a.docenteId ?? '-') },
      orderBy: [{ tipo: 'asc' }, { anio: 'desc' }, { folio: 'desc' }], take: 500,
      select: { id: true, tipo: true, anio: true, mes: true, folio: true, docenteId: true, corte: true, estado: true, plantilla: true, huella: true, emitido: true,
        cierreRevision: true, rectificaId: true, motivo: true, anuladoEn: true, motivoAnulacion: true, error: true,
        emisor: { select: { email: true } }, rectificacion: { select: { id: true, folio: true } }, rectifica: { select: { id: true, folio: true } },
        archivo: { select: { sha256: true, tamanio: true } }, docente: { select: { apellido: true, nombre: true } } },
    });
    // Discontinuidades de folio por serie: se informan, no se asume numeración sin huecos.
    const series = await this.prisma.secuenciaDocumento.findMany({ where: { institucionId: a.institucionId, tipo: { in: tipos.map((t) => `EMISION_${t}`) } } });
    const huecos = series.map((serie) => ({ ...serie, tipo: serie.tipo.replace('EMISION_', '') })).map((s) => {
      const usados = new Set(filas.filter((d) => d.tipo === s.tipo && d.anio === s.anio).map((d) => d.folio));
      const faltan = [];
      for (let i = 1; i <= s.ultimo && faltan.length < 50; i++) if (!usados.has(i)) faltan.push(i);
      return { tipo: s.tipo, anio: s.anio, ultimo: s.ultimo, faltan };
    }).filter((h) => h.faltan.length);
    return { documentos: filas.map((d) => ({ ...d, vigente: d.estado === 'LISTO' && !d.rectificacion })), huecos };
  }

  async detalle(a: Actor, id: string) {
    const d = await this.buscar(a, id);
    this.puedeVer(a, d);
    const [rectificacion, accesos] = await Promise.all([
      this.prisma.documentoEmitido.findUnique({ where: { rectificaId: d.id }, select: { id: true, folio: true, estado: true } }),
      this.prisma.accesoDocumento.count({ where: { documentoId: d.id } }),
    ]);
    const { clave: _c, pedido: _p, ...resto } = d;
    return { ...resto, rectificacion, accesos };
  }

  /** Bytes ORIGINALES verificados contra su hash; cada intento queda registrado (también los fallidos). */
  async descargar(a: Actor, id: string) {
    const d = await this.buscar(a, id);
    this.puedeVer(a, d);
    if (!d.archivoId || (d.estado !== 'LISTO' && d.estado !== 'ANULADO')) throw new ConflictException('El documento no tiene archivo disponible: reintente la emisión');
    const archivo = await this.prisma.archivo.findUniqueOrThrow({ where: { id: d.archivoId } });
    let buffer: Buffer;
    try {
      buffer = await this.archivos.contenidoVerificado(archivo);
    } catch (e) {
      await this.prisma.accesoDocumento.create({ data: { documentoId: d.id, actorId: a.usuarioId, accion: 'DESCARGA', verificado: false } });
      throw e;
    }
    await this.prisma.accesoDocumento.create({ data: { documentoId: d.id, actorId: a.usuarioId, accion: 'DESCARGA', verificado: true } });
    const base = d.tipo === 'CONSTANCIA' ? 'constancia-servicios' : d.tipo === 'IL1' ? 'IL-01' : 'IL-02';
    return { nombre: `${base}-folio-${d.folio}-${d.anio}${d.estado === 'ANULADO' ? '-ANULADO' : ''}.pdf`, buffer, sha256: archivo.sha256 };
  }

  async anular(a: Actor, id: string, motivo: string) {
    this.exigir(a, P.DOCUMENTOS_EMITIR);
    if (!motivo?.trim() || motivo.trim().length < 5) throw new BadRequestException('Indique el motivo de la anulación');
    const d = await this.buscar(a, id);
    if (d.estado !== 'LISTO') throw new ConflictException('Solo se anula un documento emitido y listo');
    const n = await this.prisma.documentoEmitido.updateMany({ where: { id, version: d.version, estado: 'LISTO' },
      data: { estado: 'ANULADO', anuladoPorId: a.usuarioId, anuladoEn: new Date(), motivoAnulacion: motivo.trim(), version: d.version + 1 } });
    if (!n.count) throw new ConflictException('El documento cambió. Revise nuevamente');
    await this.auditoria.registrar(a, 'DOCUMENTO_ANULADO', 'documento_emitido', id, null, { folio: d.folio, tipo: d.tipo, motivo: motivo.trim() });
    return this.detalle(a, id);
  }

  // ─────────── Catálogo IL acreditado ───────────

  catalogo(a: Actor, planilla?: string) {
    if (!tienePermiso(a, P.REPORTES_VER) && !tienePermiso(a, P.DOCUMENTOS_CATALOGO)) throw new ForbiddenException();
    return this.prisma.articuloIL.findMany({ where: { institucionId: a.institucionId, planilla },
      orderBy: [{ planilla: 'asc' }, { codigo: 'asc' }, { vigenciaDesde: 'desc' }],
      include: { acreditadoPor: { select: { email: true } } } });
  }

  async acreditar(a: Actor, dto: { planilla: string; codigo: string; articulo: string; vigenciaDesde: string; fuente: string }) {
    this.exigir(a, P.DOCUMENTOS_CATALOGO);
    const planilla = dto.planilla as PlanillaIL;
    if (!AGRUPACIONES_IL[planilla]) throw new BadRequestException('Planilla inexistente');
    if (!AGRUPACIONES_IL[planilla].includes(agrupacionDe(dto.codigo))) throw new BadRequestException(`El código ${dto.codigo} no corresponde a esa planilla`);
    if (!claveArticulo(dto.articulo) || dto.fuente.trim().length < 5) throw new BadRequestException('Indique el artículo y la fuente normativa (instrumento, versión y fecha)');
    const existe = await this.prisma.varianteLicencia.findFirst({ where: { codigo: dto.codigo }, select: { id: true } });
    if (!existe) throw new BadRequestException(`El código ${dto.codigo} no existe en el nomenclador`);
    const r = await this.prisma.articuloIL.create({ data: { institucionId: a.institucionId, planilla, codigo: dto.codigo, articulo: dto.articulo.trim(),
      vigenciaDesde: fechaCivil(dto.vigenciaDesde), fuente: dto.fuente.trim(), acreditadoPorId: a.usuarioId } }).catch((e) => {
      if (String(e?.message).includes('Vigencia superpuesta')) throw new ConflictException('Ya hay una referencia vigente para ese código: cierre su vigencia primero');
      throw e;
    });
    await this.auditoria.registrar(a, 'ARTICULO_IL_ACREDITADO', 'articulo_il', r.id, null, { planilla, codigo: r.codigo, articulo: r.articulo, fuente: r.fuente });
    return r;
  }

  async cerrarVigencia(a: Actor, id: string, hasta: string) {
    this.exigir(a, P.DOCUMENTOS_CATALOGO);
    const r = await this.prisma.articuloIL.findFirst({ where: { id, institucionId: a.institucionId } });
    if (!r) throw new NotFoundException('Referencia inexistente');
    const fin = fechaCivil(hasta);
    if (r.vigenciaHasta) throw new ConflictException('La referencia ya tiene vigencia cerrada');
    if (fin < r.vigenciaDesde) throw new BadRequestException('El cierre no puede ser anterior al inicio de vigencia');
    const n = await this.prisma.articuloIL.update({ where: { id }, data: { vigenciaHasta: fin } });
    await this.auditoria.registrar(a, 'ARTICULO_IL_CERRADO', 'articulo_il', id, { vigenciaHasta: null }, { vigenciaHasta: hasta });
    return n;
  }

  // ─────────── Internos ───────────

  private exigir(a: Actor, permiso: string) {
    if (!tienePermiso(a, permiso)) throw new ForbiddenException('No tiene permiso para esta operación');
  }

  private validarPedido(p: PedidoEmision) {
    if (!p?.clave || !/^[\w-]{8,100}$/.test(p.clave)) throw new BadRequestException('Falta la clave de la emisión (8 a 100 caracteres)');
    if (p.rectificaId && (!p.motivo?.trim() || p.motivo.trim().length < 5)) throw new BadRequestException('Indique el motivo de la rectificación');
    if (!p.rectificaId && p.motivo) throw new BadRequestException('El motivo solo corresponde a una rectificación');
  }

  private async porClave(a: Actor, clave: string, pedido: string) {
    const d = await this.prisma.documentoEmitido.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave } } });
    if (d && d.pedido !== pedido) throw new ConflictException('Esa clave ya se usó para otra emisión');
    return d;
  }

  /** Dos pedidos simultáneos con la misma clave: el segundo choca con la clave única y devuelve el primero. */
  private async carreraDeClave(e: unknown, a: Actor, clave: string, pedido: string) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return null;
    return this.porClave(a, clave, pedido);
  }

  /** La emisión vigente del período (no anulada ni rectificada). Sin rectificación pedida, su existencia bloquea. */
  private async vigenteDelPeriodo(tx: Tx, a: Actor, k: { tipo: PlanillaIL; anio: number; mes: number }, p: PedidoEmision) {
    const vigente = await tx.documentoEmitido.findFirst({
      where: { institucionId: a.institucionId, tipo: k.tipo, anio: k.anio, mes: k.mes, estado: { in: VIGENTES }, rectificacion: null },
      orderBy: { folio: 'desc' },
    });
    if (!p.rectificaId) {
      if (vigente) throw new ConflictException(`Ya hay una emisión vigente del período (folio N° ${vigente.folio}/${vigente.anio}, ${vigente.estado}). Para cambiarla, rectifíquela con motivo.`);
      return null;
    }
    if (!vigente || vigente.id !== p.rectificaId) throw new ConflictException('Solo se rectifica la última emisión vigente del período');
    if (vigente.estado !== 'LISTO') throw new ConflictException('La emisión a rectificar no está lista: reinténtela primero');
    return { id: vigente.id, folio: vigente.folio };
  }

  private async crear(tx: Tx, a: Actor, d: { tipo: TipoDocumento; anio: number; mes?: number; docenteId?: string; corte?: Date; cierreId?: string; cierreRevision?: number;
    plantilla: string; snapshot: object; clave: string; pedido: string; rectificaId?: string; motivo?: string }) {
    // Folio bajo bloqueo de la fila de la serie: único por (institución, tipo, año), nunca se reutiliza.
    // Misma tabla de numeración que el libro de disposiciones, con su propio tipo de serie.
    const [fila] = await tx.$queryRaw<{ ultimo: number }[]>`
      INSERT INTO "secuencias_documentos"("institucion_id","tipo","anio","ultimo") VALUES (${a.institucionId},${'EMISION_' + d.tipo},${d.anio},1)
      ON CONFLICT ("institucion_id","tipo","anio") DO UPDATE SET "ultimo"="secuencias_documentos"."ultimo"+1 RETURNING "ultimo"`;
    const ultimo = Number(fila.ultimo);
    const snapshot = JSON.parse(JSON.stringify(d.snapshot)) as Prisma.InputJsonValue;
    const doc = await tx.documentoEmitido.create({ data: {
      institucionId: a.institucionId, tipo: d.tipo, anio: d.anio, mes: d.mes, docenteId: d.docenteId, corte: d.corte, folio: ultimo,
      cierreId: d.cierreId, cierreRevision: d.cierreRevision, plantilla: d.plantilla, snapshot, huella: huella(snapshot),
      clave: d.clave, pedido: d.pedido, emisorId: a.usuarioId, rectificaId: d.rectificaId, motivo: d.rectificaId ? d.motivo?.trim() : null,
    } });
    await this.auditoria.registrar(a, d.rectificaId ? 'DOCUMENTO_RECTIFICADO' : 'DOCUMENTO_EMITIDO', 'documento_emitido', doc.id, null,
      { tipo: d.tipo, anio: d.anio, mes: d.mes ?? null, folio: ultimo, huella: doc.huella, rectificaId: d.rectificaId ?? null }, tx);
    return doc;
  }

  /** Dibuja el PDF desde el snapshot. Público para poder simular fallos de render en las pruebas. */
  async renderizar(d: DocumentoEmitido): Promise<Buffer> {
    if (huella(d.snapshot) !== d.huella) throw new Error('El snapshot no coincide con su huella');
    const opciones = { margin: 28, fecha: d.emitido };
    if (d.tipo === 'CONSTANCIA') {
      const s = d.snapshot as unknown as SnapshotConstancia;
      const ref = `Folio N° ${d.folio}/${d.anio}${s.rectifica ? ` · rectifica folio N° ${s.rectifica.folio}` : ''} · plantilla ${d.plantilla} · huella ${d.huella.slice(0, 16)}`;
      return generarPdf({ ...opciones, margin: 56, titulo: `Constancia de servicios · folio ${d.folio}/${d.anio}` }, (doc) => dibujarConstancia(doc, s, ref));
    }
    const s = d.snapshot as unknown as SnapshotIL;
    return generarPdf({ ...opciones, titulo: `${s.titulo} · folio ${d.folio}/${d.anio}`, layout: 'landscape' },
      (doc) => dibujarIL(doc, s, { borrador: false, folio: d.folio, anio: d.anio, plantilla: d.plantilla, huella: d.huella, rectifica: s.rectifica?.folio ?? null }));
  }

  /** Genera y guarda el archivo de una emisión PENDIENTE o en ERROR. Nunca marca LISTO si la escritura falló. */
  private async finalizar(a: Actor, d: DocumentoEmitido) {
    if (d.estado === 'PENDIENTE' || d.estado === 'ERROR') {
      try {
        const buffer = await this.renderizar(d);
        await this.prisma.$transaction(async (tx) => {
          const archivo = await this.archivos.guardarGenerado(a.institucionId, a.usuarioId, buffer, `${d.tipo}-${d.anio}-${d.folio}.pdf`, tx);
          const n = await tx.documentoEmitido.updateMany({ where: { id: d.id, version: d.version, estado: d.estado },
            data: { estado: 'LISTO', archivoId: archivo.id, error: null, version: d.version + 1 } });
          if (!n.count) throw new ConflictException('Otra solicitud completó esta emisión');
        });
      } catch (e) {
        if (e instanceof ConflictException) return this.detalle(a, d.id);
        this.log.error(`Emisión ${d.id} en error: ${(e as Error).message}`);
        await this.prisma.documentoEmitido.updateMany({ where: { id: d.id, version: d.version, estado: d.estado },
          data: { estado: 'ERROR', error: 'No se pudo generar o guardar el archivo', version: d.version + 1 } }).catch(() => undefined);
        throw new InternalServerErrorException('No se pudo generar o guardar el documento. Quedó en ERROR: reintente con la misma clave.');
      }
    }
    return this.detalle(a, d.id);
  }

  private async buscar(a: Actor, id: string) {
    const d = await this.prisma.documentoEmitido.findFirst({ where: { id, institucionId: a.institucionId } });
    if (!d) throw new NotFoundException('Documento inexistente');
    return d;
  }

  private tiposVisibles(a: Actor, docenteId?: string): TipoDocumento[] {
    const t: TipoDocumento[] = [];
    if (tienePermiso(a, P.REPORTES_VER)) t.push('IL1', 'IL2');
    if (tienePermiso(a, P.DOCENTES_VER) || (a.docenteId && (!docenteId || docenteId === a.docenteId))) t.push('CONSTANCIA');
    return t;
  }

  /** IL: requiere ver reportes. Constancia: el titular o quien ve legajos. Nada de otra institución (ya filtrado). */
  private puedeVer(a: Actor, d: Pick<DocumentoEmitido, 'tipo' | 'docenteId'>) {
    const ok = d.tipo === 'CONSTANCIA' ? (!!a.docenteId && a.docenteId === d.docenteId) || tienePermiso(a, P.DOCENTES_VER) : tienePermiso(a, P.REPORTES_VER);
    if (!ok) throw new ForbiddenException('No tiene acceso a este documento');
  }
}
