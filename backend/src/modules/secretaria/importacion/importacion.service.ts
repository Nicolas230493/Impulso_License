import { claseDe, Hallazgo, registrarCaso, registrarCasos } from '../../cargos/incidencias';
import { fechaCivil, guardarPeriodo, bloquearDocente } from '../../cargos/vigencia';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import ExcelJS from 'exceljs';
import { ImportacionAplicacion, ImportacionItem, ImportacionLote, Prisma, SituacionRevista } from '@prisma/client';
import { canonico, huella } from '../../cierres/cierres.service';
import { blindarHoja } from '../../reportes/exportar';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditoriaService } from '../../auditoria/auditoria.service';
import { ArchivoSubido } from '../../archivos/archivos.service';
import { Actor } from '../../../common/actor';
import { hoy, parseFecha } from '../../../common/fechas';
import { inspeccionarOoxml, ZipInseguroError } from '../../../common/zip-seguro';
import { normalizarDni } from '../normalizacion';
import { claveNombre, analizarPlanilla, DesignacionImportada, DocenteExistente, ItemAnalizado } from './analisis';
import { FilaPlanilla, leerPlanillaMensual, MAPEO_PLANILLA, PlanillaInvalidaError, separarNombre, sinTildes } from './planilla-mensual';
import { CargoConstancia, claveCarrera, ConstanciaLeida, interpretarConstancia, leerDocx, MAPEO_CONSTANCIA } from './constancia';
import { AplicacionImportacionDto, CompensacionImportacionDto, CorreccionItemDto } from '../secretaria.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

const FIRMA_ZIP = [0x50, 0x4b, 0x03, 0x04];
const FIRMA_DOC97 = [0xd0, 0xcf, 0x11, 0xe0]; // Word 97-2003 (OLE)
const FIRMA_PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF
const esZip = (b: Buffer) => FIRMA_ZIP.every((x, i) => b[i] === x);
const empieza = (b: Buffer, firma: number[]) => firma.every((x, i) => b[i] === x);

/** SPEC-005 · Mapeos vigentes por tipo de fuente (la base guarda cada versión, inmutable). */
const MAPEOS = { PLANILLA_MENSUAL: MAPEO_PLANILLA, CONSTANCIA_SERVICIOS: MAPEO_CONSTANCIA } as const;
/** Tamaño máximo de un lote lógico en modo atómico (una transacción). Más filas exigen modo parcial autorizado. */
export const LIMITE_ATOMICO = 300;
const PLAN_OBSOLETO = 'El plan cambió desde la vista previa (filas, versiones o cierres). Vuelva a validar antes de aplicar';

type Entidad = 'docente' | 'designacion' | 'periodo' | 'cargo' | 'carrera' | 'espacio' | 'item';
interface Cambio { entidad: Entidad; entidadId: string; operacion: 'CREATE' | 'SKIP'; revision?: number; huella?: string; mensaje?: string; rango?: [string, string | null] }

/** Recibo de una fila: qué entidades creó o reutilizó. Se sella con la huella de cada registro al terminar la fila. */
class Recibo {
  cambios: Cambio[] = [];
  crear(entidad: Entidad, id: string, rango?: [string, string | null]) { this.cambios.push({ entidad, entidadId: id, operacion: 'CREATE', ...(rango ? { rango } : {}) }); }
  omitir(entidad: Entidad, id: string, mensaje: string) { this.cambios.push({ entidad, entidadId: id, operacion: 'SKIP', mensaje }); }
}

interface Resultado { item: ImportacionItem; ok: boolean; omitido?: { itemId: string; loteId: string; fila: number }; entidadId?: string | null; error?: string; recibo: Recibo }
type LoteConItems = ImportacionLote & { items: ImportacionItem[] };

const LEER: Record<Exclude<Entidad, 'item'>, (tx: Tx, id: string) => Promise<unknown>> = {
  docente: (tx, id) => tx.docente.findUnique({ where: { id } }),
  designacion: (tx, id) => tx.designacion.findUnique({ where: { id } }),
  periodo: (tx, id) => tx.periodoDesignacion.findUnique({ where: { id } }),
  cargo: (tx, id) => tx.cargo.findUnique({ where: { id } }),
  carrera: (tx, id) => tx.carrera.findUnique({ where: { id } }),
  espacio: (tx, id) => tx.espacioCurricular.findUnique({ where: { id } }),
};

/** Mensaje de una fila fallida, sin datos personales ni detalles internos. */
function mensajeError(e: unknown): string {
  const texto = (e as Error)?.message ?? '';
  const mes = /MES_CERRADO (\d{4}-\d{2})/.exec(texto);
  if (mes) return `El mes ${mes[1]} está cerrado: solicite la reapertura antes de aplicar (no se elude el cierre)`;
  if (/Historia protegida/.test(texto)) return 'Historia protegida: requiere rectificación manual acreditada';
  if (e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException) return texto;
  return 'Revise vigencias, horas y referencias de la fila';
}

/** Clave estable del registro fuente: contenido normalizado (no la hoja ni la posición), para reconocer la misma fila en otro archivo. */
export function claveFuente(tipo: string, contenido: unknown) {
  return createHash('sha256').update(`${tipo}|${canonico(JSON.parse(JSON.stringify(contenido)))}`).digest('hex');
}
export const contenidoFila = (f: FilaPlanilla) => ({
  dni: normalizarDni(f.dni).dni ?? f.dni.replace(/\s+/g, ''), seccion: f.seccion, cantidad: f.cantidad, revista: f.revista.trim().toUpperCase(),
  disposicion: f.disposicion.replace(/\s+/g, ' ').trim(), unidad: sinTildes(f.unidad), anio: f.anio.trim(), carrera: f.carrera.toUpperCase(),
});


interface DatosConstancia { archivo: string; constancia: ConstanciaLeida | null; docenteId?: string; carreras: Record<string, string | null> }

/**
 * Importación inicial desde la documentación de Secretaría (fase 1 del spec): planilla mensual y constancias.
 * Analizar guarda el lote y las incidencias sin generar altas laborales. Aplicar crea lo que no tiene conflictos; los
 * conflictos quedan pendientes hasta corregirlos o descartarlos. Cada registro creado guarda el archivo de origen.
 */
@Injectable()
export class ImportacionService {
  private readonly logger = new Logger('Importacion');
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService) {}

  /** Versión vigente del mapeo de un tipo: se registra una sola vez y nunca se modifica (otra regla = otra versión). */
  private async mapeo(tipo: keyof typeof MAPEOS) {
    const m = MAPEOS[tipo];
    const h = huella(m.definicion);
    const guardado = await this.prisma.mapeoImportacion.upsert({
      where: { tipo_version: { tipo, version: m.version } }, update: {},
      create: { tipo, version: m.version, nombre: m.nombre, definicion: m.definicion as unknown as Prisma.InputJsonValue, huella: h },
    });
    if (guardado.huella !== h) throw new ConflictException(`El mapeo ${tipo} v${m.version} cambió sin publicar una versión nueva`);
    return guardado;
  }

  mapeos() {
    return this.prisma.mapeoImportacion.findMany({ orderBy: [{ tipo: 'asc' }, { version: 'desc' }] });
  }

  // ───────── Consultas ─────────

  listar(a: Actor) {
    return this.prisma.importacionLote.findMany({ where: { institucionId: a.institucionId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async obtener(a: Actor, id: string) {
    const lote = await this.prisma.importacionLote.findFirst({ where: { id, institucionId: a.institucionId }, include: { items: { orderBy: [{ estado: 'asc' }, { fila: 'asc' }] } } });
    if (!lote) throw new NotFoundException('Importación no encontrada');
    return lote;
  }

  // ───────── Planilla mensual ─────────

  private async contextoDocentes(a: Actor) {
    const docentes = await this.prisma.docente.findMany({
      where: { institucionId: a.institucionId },
      select: {
        id: true, dni: true, apellido: true, nombre: true,
        designaciones: { select: { situacionRevista: true, cargo: { select: { nombre: true, tipo: true } }, espacio: { select: { nombre: true, carrera: { select: { sigla: true } } } } } },
      },
    });
    return new Map<string, DocenteExistente>(docentes.map((d) => [d.dni, {
      id: d.id, apellido: d.apellido, nombre: d.nombre,
      designaciones: d.designaciones.map((x) => ({ unidad: x.espacio?.nombre ?? x.cargo.nombre, carrera: x.espacio?.carrera?.sigla ?? null, revista: x.situacionRevista })),
    }]));
  }

  async analizarPlanilla(a: Actor, file?: ArchivoSubido) {
    if (!file) throw new BadRequestException('Adjunte la planilla mensual (.xlsx)');
    const nombre = file.originalname.toLowerCase();
    // Diagnóstico explícito de formatos no soportados: nunca se extrae ni se envía a servicios externos.
    if (empieza(file.buffer, FIRMA_PDF) || nombre.endsWith('.pdf')) throw new BadRequestException('PDF no soportado: no se hace OCR ni extracción automática. Cargue la planilla .xlsx original');
    if (/\.(csv|tsv|txt)$/.test(nombre)) throw new BadRequestException('CSV no soportado para la planilla mensual: guárdela como .xlsx');
    if (/\.xlsm$|\.xltm$|\.xlsb$/.test(nombre)) throw new BadRequestException('Libros con macros o binarios (.xlsm, .xlsb) no admitidos: guárdelo como .xlsx');
    if (!/\.xlsx$/.test(nombre) || !esZip(file.buffer)) throw new BadRequestException('El archivo no es un Excel (.xlsx). Si es .xls, guárdelo como .xlsx.');
    if (file.mimetype && !/spreadsheetml|octet-stream|zip/.test(file.mimetype)) throw new BadRequestException('El tipo de archivo declarado no corresponde a un Excel (.xlsx)');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    let leida;
    try {
      leida = await leerPlanillaMensual(file.buffer);
    } catch (e) {
      if (e instanceof ZipInseguroError) throw new BadRequestException(`El Excel fue rechazado por seguridad: ${e.message}`);
      if (e instanceof PlanillaInvalidaError) throw new BadRequestException(e.message);
      throw new BadRequestException('No se pudo leer el Excel');
    }
    if (!leida.filas.length) throw new BadRequestException(leida.avisos[0] ?? 'La planilla no tiene filas de docentes');
    const carreras = await this.prisma.carrera.findMany({ where: { institucionId: a.institucionId }, select: { sigla: true } });
    const { items, resumen } = analizarPlanilla(leida.filas, { docentesPorDni: await this.contextoDocentes(a), carreras: new Set(carreras.map((c) => c.sigla.toUpperCase())) });
    for(const item of items) {
      for (const d of item.datos.designaciones) if (!d.existente && !d.fechaDesde) {
        item.problemas.push(`Fila ${d.fila}: confirme el alta de ${d.unidad}`);
        item.estado='CONFLICTO';
      }
    }
    resumen.conflictos=items.filter(i=>i.estado==='CONFLICTO').length;
    resumen.nuevos=items.filter(i=>i.estado==='NUEVO').length;
    resumen.existentes=items.filter(i=>i.estado==='EXISTENTE').length;
    resumen.designacionesNuevas=items.filter(i=>i.estado!=='CONFLICTO').reduce((n,i)=>n+i.datos.designaciones.filter(d=>!d.existente).length,0);
    const e = leida.encabezado;
    const periodoFuente = e.anio && e.mesNumero ? `${e.anio}-${String(e.mesNumero).padStart(2, '0')}` : e.anio ? String(e.anio) : null;
    return this.guardarLote(a, 'PLANILLA_MENSUAL', file.originalname, sha256, { ...resumen, encabezado: leida.encabezado, avisos: leida.avisos },
      items.map((i) => ({ ...i, claveFuente: claveFuente('PLANILLA_MENSUAL', i.datos.originales.map(contenidoFila).sort((x, y) => canonico(x).localeCompare(canonico(y)))), datos: i.datos as unknown as Prisma.InputJsonValue })),
      { tamanio: file.size ?? file.buffer.length, periodoFuente });
  }

  private async guardarLote(a: Actor, tipo: 'PLANILLA_MENSUAL' | 'CONSTANCIA_SERVICIOS', nombre: string, sha256: string, resumen: object,
    items: { fila: number; dni: string | null; estado: ItemAnalizado['estado'] | 'DESCARTADO'; problemas: string[]; datos: Prisma.InputJsonValue; claveFuente: string }[],
    meta: { tamanio: number; periodoFuente: string | null }) {
    const t0 = Date.now();
    const mapeo = await this.mapeo(tipo);
    const lote = await this.prisma.$transaction(async tx=>{
      // Deduplicación de nivel 1: mismo contenido (hash de bytes), tipo y versión de mapeo en la institución.
      const clave=[a.institucionId,tipo,sha256,mapeo.id].join('/');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clave},0))`;
      const anterior=await tx.importacionLote.findFirst({where:{institucionId:a.institucionId,tipo,sha256,mapeoId:mapeo.id,legado:false},
        orderBy:{createdAt:'desc'},select:{id:true}});
      if(anterior) return anterior;
      const creado=await tx.importacionLote.create({
      select:{id:true,items:{select:{id:true,fila:true,dni:true,problemas:true}}},
      data: {
        institucionId: a.institucionId, tipo, archivoNombre: nombre.slice(0, 255), sha256, resumen: resumen as Prisma.InputJsonValue, creadoPorId: a.usuarioId,
        mapeoId: mapeo.id, tamanio: meta.tamanio, periodoFuente: meta.periodoFuente,
        items: { createMany: { data: items } },
      },
    });
      const casos: Hallazgo[] = [];
      for(const [indice,fila] of creado.items.sort((x,y)=>x.fila-y.fila||String(x.dni).localeCompare(String(y.dni))).entries()) {
        for(const clase of new Set(fila.problemas.map(claseDe))) {
          casos.push({clase,fuente:`${tipo}:v${mapeo.version}:${sha256}:${fila.fila}:${indice}`,itemId:fila.id});
        }
      }
      await registrarCasos(tx, a, casos);
      return creado;
    },{timeout:30000});
    await this.auditoria.registrar(a, 'ANALIZAR_IMPORTACION', 'importacion', lote.id, null, { tipo, archivo: nombre, resumen, mapeo: mapeo.version });
    this.logger.log(JSON.stringify({ evento: 'importacion.analizar', lote: lote.id, tipo, filas: items.length, mapeo: mapeo.version, ms: Date.now() - t0 }));
    return this.obtener(a, lote.id);
  }

  // ───────── Constancias de servicios ─────────

  async analizarConstancias(a: Actor, files: ArchivoSubido[] = []) {
    if (!files.length) throw new BadRequestException('Adjunte las constancias (.docx)');
    const [docentes, carreras] = await Promise.all([
      this.prisma.docente.findMany({ where: { institucionId: a.institucionId }, select: { id: true, dni: true, apellido: true, nombre: true } }),
      this.prisma.carrera.findMany({ where: { institucionId: a.institucionId }, select: { id: true, sigla: true, nombre: true } }),
    ]);
    const porDni = new Map(docentes.map((d) => [d.dni, d]));
    const carreraDe = (texto: string | null) => {
      if (!texto) return null;
      const k = claveCarrera(texto);
      const sigla = texto.trim().toUpperCase();
      return carreras.find((c) => c.sigla.toUpperCase() === sigla || claveCarrera(c.nombre) === k)?.sigla
        ?? null;
    };
    const items: Parameters<ImportacionService['guardarLote']>[5] = [];
    let ignorados = 0;
    const hash = createHash('sha256');
    files.forEach((f, i) => {
      hash.update(f.buffer);
      // Archivos temporales de Word (~WRL*.tmp, ~$…): se ignoran.
      if (/^~/.test(f.originalname) || /\.tmp$/i.test(f.originalname)) { ignorados++; return; }
      const base = { fila: i + 1, dni: null as string | null };
      const sinLeer = (problema: string) => items.push({ ...base, estado: 'CONFLICTO', problemas: [problema],
        claveFuente: claveFuente('CONSTANCIA_SERVICIOS', { archivo: createHash('sha256').update(f.buffer).digest('hex') }),
        datos: { archivo: f.originalname, constancia: null, carreras: {} } });
      if (FIRMA_DOC97.every((x, j) => f.buffer[j] === x) || /\.doc$/i.test(f.originalname)) {
        sinLeer('Formato no soportado: Word 97-2003 (.doc). No se convierte automáticamente; ábralo en Word y guárdelo como .docx');
        return;
      }
      if (empieza(f.buffer, FIRMA_PDF) || /\.pdf$/i.test(f.originalname)) {
        sinLeer('Formato no soportado: PDF. No se hace OCR ni extracción automática; cargue la constancia .docx');
        return;
      }
      let c: ConstanciaLeida;
      try {
        if (!esZip(f.buffer) || !/\.docx$/i.test(f.originalname)) throw new Error('El archivo no es un documento de Word (.docx)');
        inspeccionarOoxml(f.buffer, 'docx');
        c = interpretarConstancia(leerDocx(f.buffer));
      } catch (e) {
        sinLeer(e instanceof ZipInseguroError ? `Rechazado por seguridad: ${e.message}` : (e as Error).message);
        return;
      }
      const problemas = [...c.problemas, ...c.cargos.flatMap((x, n) => x.problemas.map((p) => `Cargo ${n + 1} (${x.texto.slice(0, 40)}): ${p}`))];
      if(!c.apellidoNombre?.trim()) problemas.push('Falta identificar el nombre del titular del DNI');
      if(c.cargos.some(x=>x.horas!==null&&(x.horas<1||x.horas>30))) problemas.push('Horas sin acreditar');
      const docente = c.dni ? porDni.get(c.dni) : undefined;
      if (docente && c.apellidoNombre) {
        if (claveNombre(c.apellidoNombre)!==claveNombre(`${docente.apellido} ${docente.nombre}`)) problemas.push(`El DNI ${c.dni} está cargado como ${docente.apellido}, ${docente.nombre} y la constancia dice ${c.apellidoNombre}`);
      }
      const mapa: Record<string, string | null> = {};
      for (const x of c.cargos) if (x.carreraTexto) {
        mapa[x.carreraTexto] = carreraDe(x.carreraTexto);
        if (!mapa[x.carreraTexto]) problemas.push(`Carrera "${x.carreraTexto}" sin equivalente cargado: cárguela en Estructura o corrija la constancia`);
      }
      const datos: DatosConstancia = { archivo: f.originalname, constancia: c, docenteId: docente?.id, carreras: mapa };
      items.push({ fila: i + 1, dni: c.dni, estado: problemas.length ? 'CONFLICTO' : docente ? 'EXISTENTE' : 'NUEVO', problemas, datos: datos as unknown as Prisma.InputJsonValue,
        claveFuente: claveFuente('CONSTANCIA_SERVICIOS', { dni: c.dni, nombre: c.apellidoNombre, cargos: c.cargos.map((x) => ({ texto: x.texto, periodos: x.periodos, revista: x.revista })) }) });
    });
    const resumen = {
      archivos: files.length, ignorados, constancias: items.length,
      nuevos: items.filter((i) => i.estado === 'NUEVO').length, existentes: items.filter((i) => i.estado === 'EXISTENTE').length,
      conflictos: items.filter((i) => i.estado === 'CONFLICTO').length,
      periodos: items.reduce((t, i) => t + ((i.datos as unknown as DatosConstancia).constancia?.cargos.reduce((s, c) => s + c.periodos.length, 0) ?? 0), 0),
    };
    return this.guardarLote(a, 'CONSTANCIA_SERVICIOS', files.length === 1 ? files[0].originalname : `${files.length} constancias`, hash.digest('hex'), resumen, items,
      { tamanio: files.reduce((t, f) => t + f.buffer.length, 0), periodoFuente: null });
  }

  // ───────── Revisión ─────────

  /** Corrige el DNI o el nombre de un ítem en conflicto (o lo descarta). Las correcciones quedan auditadas. */
  async corregir(a: Actor, loteId: string, itemId: string, dto: CorreccionItemDto) {
    const lote = await this.obtener(a, loteId);
    const item = lote.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Ítem no encontrado');
    if (['APLICADO', 'DESCARTADO'].includes(item.estado)) throw new ConflictException('El ítem ya fue procesado');
    if(dto.version!==undefined && dto.version!==item.version) throw new ConflictException('Actualice la fila antes de corregirla');
    if(!dto.evidencia?.trim()) throw new BadRequestException('Indique la evidencia de la corrección o del descarte');
    if (dto.descartar) {
      await this.prisma.$transaction(async tx=>{
        const r=await tx.importacionItem.updateMany({where:{id:itemId,version:item.version},data:{estado:'DESCARTADO'}});
        if(!r.count) throw new ConflictException('La fila cambió durante la revisión');
        await this.auditoria.registrar(a,'DESCARTAR_ITEM_IMPORTACION','importacion',loteId,null,{item:itemId,evidencia:dto.evidencia},tx);
      });
      return this.obtener(a, loteId);
    }
    const datos = item.datos as Record<string, unknown>;
    let dni = item.dni;
    if (dto.dni !== undefined) {
      const n = normalizarDni(dto.dni);
      if (!n.dni) throw new BadRequestException(n.problema);
      dni = n.dni;
    }
    if (lote.tipo === 'PLANILLA_MENSUAL') {
      if (dto.apellido) datos.apellido = dto.apellido.trim();
      if (dto.nombre !== undefined) datos.nombre = dto.nombre.trim();
    } else if (datos.constancia) {
      (datos.constancia as ConstanciaLeida).dni = dni;
      if (dto.apellido) (datos.constancia as ConstanciaLeida).apellidoNombre = `${dto.apellido.trim()}, ${dto.nombre?.trim() ?? ''}`;
    }
    // Revalidación: el DNI no puede quedar repetido dentro del lote ni chocar con otro docente con otro nombre.
    const problemas = item.problemas.filter(p=>!(/confirme el alta/i.test(p) ||
      (dto.dni && /DNI/.test(p) && !/nombres distintos|también con/.test(p))));
    if (!dni) problemas.push('Falta el DNI');
    if (dni && lote.items.some((i) => i.id !== itemId && i.dni === dni && !['DESCARTADO'].includes(i.estado))) problemas.push(`El DNI ${dni} ya está en otro ítem del lote`);
    const docente = dni ? await this.prisma.docente.findFirst({ where: { institucionId: a.institucionId, dni } }) : null;
    const nombre=lote.tipo==='PLANILLA_MENSUAL' ? [datos.apellido,datos.nombre].join(' ') :
      (datos.constancia as ConstanciaLeida|null)?.apellidoNombre;
    if(!nombre?.trim() || docente && claveNombre(nombre)!==claveNombre(docente.apellido+' '+docente.nombre))
      problemas.push('Identidad no confirmada para el DNI');
    if (datos.docenteId && datos.docenteId!==docente?.id)
      throw new ConflictException('Cambio de agente. Vuelva a analizar la fuente corregida');
    const designaciones = (datos.designaciones as DesignacionImportada[] | undefined) ?? [];
    if (dto.altaConfirmada) {
      const pendientes=designaciones.filter(d=>!d.existente&&!d.fechaDesde&&d.fila===dto.filaAlta);
      if(pendientes.length!==1) throw new BadRequestException('Seleccione una fila pendiente sin ambigüedad');
      fechaCivil(dto.altaConfirmada);
      pendientes[0].fechaDesde=dto.altaConfirmada;
    }
    for (const d of designaciones) {
      if (!d.existente&&!d.fechaDesde) problemas.push(`Fila ${d.fila}: confirme el alta de ${d.unidad}`);
      if (!d.revista) problemas.push(`Fila ${d.fila}: situación de revista no reconocida (corríjala en la planilla o descarte el ítem)`);
      if (d.seccion === 'HORAS' && (!d.horas || d.horas < 1 || d.horas > 30)) problemas.push(`Fila ${d.fila}: horas cátedra fuera de rango`);
    }
    const constancia = datos.constancia as ConstanciaLeida | null | undefined;
    if (lote.tipo === 'CONSTANCIA_SERVICIOS') {
      if (!constancia) problemas.push('La constancia no se pudo leer');
      else problemas.push(...constancia.cargos.flatMap((c) => c.problemas));
      for (const [texto, sigla] of Object.entries((datos.carreras as Record<string, string | null>) ?? {})) if (!sigla) problemas.push(`Carrera "${texto}" sin equivalente cargado`);
    }
    datos.docenteId = docente?.id;
    const estado = problemas.length ? 'CONFLICTO' : docente ? 'EXISTENTE' : 'NUEVO';
    await this.prisma.$transaction(async tx=>{
      const r=await tx.importacionItem.updateMany({where:{id:itemId,version:item.version},
        data:{dni,datos:datos as Prisma.InputJsonValue,estado,problemas:[...new Set(problemas)]}});
      if(!r.count) throw new ConflictException('La fila cambió durante la revisión');
      await this.auditoria.registrar(a,'CORREGIR_ITEM_IMPORTACION','importacion',loteId,{item:itemId,dni:item.dni},
        {item:itemId,dni,estado,evidencia:dto.evidencia,filaAlta:dto.filaAlta,altaConfirmada:dto.altaConfirmada},tx);
    });
    return this.obtener(a, loteId);
  }

  // ───────── Aplicación (SPEC-005 · IMP-003/004) ─────────

  /** Filas listas y filas cuya fuente ya se aplicó en otro lote (deduplicación de nivel 2). */
  private async candidatos(db: Db, a: Actor, lote: LoteConItems) {
    const items = lote.items.filter((i) => i.estado === 'NUEVO' || i.estado === 'EXISTENTE').sort((x, y) => x.fila - y.fila || x.id.localeCompare(y.id));
    const claves = items.map((i) => i.claveFuente).filter((c): c is string => !!c);
    const previos = claves.length ? await db.importacionItem.findMany({
      where: { claveFuente: { in: claves }, estado: 'APLICADO', loteId: { not: lote.id }, lote: { institucionId: a.institucionId } },
      select: { id: true, loteId: true, fila: true, claveFuente: true }, orderBy: { id: 'asc' },
    }) : [];
    const porFuente = new Map<string, typeof previos[number]>();
    for (const p of previos) if (p.claveFuente && !porFuente.has(p.claveFuente)) porFuente.set(p.claveFuente, p);
    const omitidos = new Map<string, { itemId: string; loteId: string; fila: number }>();
    for (const i of items) {
      const p = i.claveFuente && porFuente.get(i.claveFuente);
      if (p) omitidos.set(i.id, { itemId: p.id, loteId: p.loteId, fila: p.fila });
    }
    return { items, omitidos };
  }

  /** Ejecuta las filas con los servicios canónicos. Cada fila en su savepoint: un error no contamina a las demás. */
  private async ejecutar(tx: Tx, a: Actor, lote: LoteConItems, items: ImportacionItem[], omitidos: Map<string, { itemId: string; loteId: string; fila: number }>, ensayo = false) {
    const resultados: Resultado[] = [];
    for (const [n, item] of items.entries()) {
      const r = new Recibo();
      const sp = `fila_${n}`;
      await tx.$executeRawUnsafe(`SAVEPOINT ${sp}`);
      try {
        const omitido = omitidos.get(item.id);
        let entidadId: string | null = null;
        if (omitido) r.omitir('item', omitido.itemId, `Registro fuente ya aplicado en otro lote (fila ${omitido.fila})`);
        else {
          entidadId = lote.tipo === 'PLANILLA_MENSUAL'
            ? await this.aplicarPlanilla(tx, a, item.dni!, item.datos as unknown as ItemAnalizado['datos'], lote.archivoNombre, r)
            : await this.aplicarConstancia(tx, a, item.dni!, item.datos as unknown as DatosConstancia, r);
          for (const c of r.cambios) {
            // Los IDs y sellos de altas simuladas no forman parte de la huella del plan.
            if (c.entidad === 'item' || (ensayo && c.operacion === 'CREATE')) continue;
            const fila = await LEER[c.entidad](tx, c.entidadId) as { revision?: number } | null;
            c.huella = huella(fila);
            if (c.entidad === 'periodo') c.revision = fila?.revision;
          }
        }
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${sp}`);
        resultados.push({ item, ok: true, entidadId, recibo: r, ...(omitido ? { omitido } : {}) });
      } catch (e) {
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${sp}`);
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${sp}`);
        resultados.push({ item, ok: false, error: mensajeError(e), recibo: new Recibo() });
      }
    }
    return resultados;
  }

  /** Estado observado que invalida el plan si cambia: cierres de la institución (estado y revisión). */
  private async observado(tx: Tx, a: Actor) {
    await tx.$queryRaw`SELECT 1 FROM instituciones WHERE id=${a.institucionId} FOR SHARE`;
    return tx.cierreMensual.findMany({ where: { institucionId: a.institucionId }, select: { anio: true, mes: true, estado: true, revision: true }, orderBy: [{ anio: 'asc' }, { mes: 'asc' }] });
  }

  /** Huella del plan: filas y versiones, operaciones (sin los IDs nuevos), errores, registros reutilizados y cierres. */
  private huellaPlan(lote: LoteConItems, items: ImportacionItem[], res: Resultado[], cierres: unknown) {
    return huella({
      lote: lote.id, version: lote.version, mapeo: lote.mapeoId,
      items: items.map((i) => [i.id, i.version, i.estado]),
      resultados: res.map((r) => ({ item: r.item.id, ok: r.ok, error: r.error ?? null,
        cambios: r.recibo.cambios.map((c) => [c.entidad, c.operacion, c.operacion === 'SKIP' ? c.entidadId : null, c.operacion === 'SKIP' ? c.huella ?? null : null, c.rango ?? null]) })),
      cierres,
    });
  }

  private requiereAutorizacion(lote: ImportacionLote) {
    const anio = Number(lote.periodoFuente?.slice(0, 4));
    return !!anio && anio < hoy().getUTCFullYear();
  }

  private resumirPlan(lote: LoteConItems, items: ImportacionItem[], res: Resultado[], cierres: { anio: number; mes: number; estado: string }[], h: string) {
    const cuenta = (r: Resultado, entidad: Entidad, op: 'CREATE' | 'SKIP') => r.recibo.cambios.filter((c) => c.entidad === entidad && c.operacion === op).length;
    const rangos = res.flatMap((r) => r.recibo.cambios.filter((c) => c.rango).map((c) => c.rango!));
    const desde = rangos.map((x) => x[0]).sort()[0] ?? null;
    const abierto = rangos.some((x) => !x[1]);
    const hasta = abierto ? null : rangos.map((x) => x[1]!).sort().reverse()[0] ?? null;
    const mesDe = (c: { anio: number; mes: number }) => `${c.anio}-${String(c.mes).padStart(2, '0')}`;
    const afectados = (c: { anio: number; mes: number }) => rangos.some(([d, h]) => mesDe(c) >= d.slice(0, 7) && (!h || mesDe(c) <= h.slice(0, 7)));
    return {
      huella: h, lote: lote.id, version: lote.version, mapeoId: lote.mapeoId, legado: lote.legado, periodoFuente: lote.periodoFuente,
      requiereAutorizacion: this.requiereAutorizacion(lote), limiteAtomico: LIMITE_ATOMICO,
      filas: res.map((r) => ({
        id: r.item.id, fila: r.item.fila, version: r.item.version,
        accion: !r.ok ? 'ERROR' : r.omitido ? 'OMITIR' : r.recibo.cambios.some((c) => c.operacion === 'CREATE') ? 'CREAR' : 'SIN_CAMBIOS',
        error: r.error ?? null, omitido: r.omitido ?? null,
        docenteNuevo: cuenta(r, 'docente', 'CREATE') > 0, designaciones: cuenta(r, 'designacion', 'CREATE'), periodos: cuenta(r, 'periodo', 'CREATE'),
        reutilizados: r.recibo.cambios.filter((c) => c.operacion === 'SKIP').length,
        catalogo: r.recibo.cambios.filter((c) => ['cargo', 'carrera', 'espacio'].includes(c.entidad) && c.operacion === 'CREATE').length,
      })),
      totales: {
        filas: items.length, crear: res.filter((r) => r.ok && !r.omitido && r.recibo.cambios.some((c) => c.operacion === 'CREATE')).length,
        sinCambios: res.filter((r) => r.ok && !r.omitido && !r.recibo.cambios.some((c) => c.operacion === 'CREATE')).length,
        omitidas: res.filter((r) => r.omitido).length, errores: res.filter((r) => !r.ok).length,
        docentesNuevos: res.reduce((t, r) => t + cuenta(r, 'docente', 'CREATE'), 0),
        designacionesNuevas: res.reduce((t, r) => t + cuenta(r, 'designacion', 'CREATE'), 0),
        periodosNuevos: res.reduce((t, r) => t + cuenta(r, 'periodo', 'CREATE'), 0),
        catalogoNuevo: res.reduce((t, r) => t + r.recibo.cambios.filter((c) => ['cargo', 'carrera', 'espacio'].includes(c.entidad) && c.operacion === 'CREATE').length, 0),
        pendientes: lote.items.filter((i) => i.estado === 'CONFLICTO').length,
      },
      alcance: { desde, hasta },
      mesesCerrados: cierres.filter((c) => c.estado === 'CERRADO' && afectados(c)).map(mesDe),
      resumenesMensuales: lote.tipo === 'PLANILLA_MENSUAL' ? 'Los totales mensuales de la planilla no generan asistencias diarias' : null,
    };
  }

  /** Cada confirmación cubre un bloque. La huella también vincula el resto de candidatos y sus versiones. */
  async plan(a: Actor, loteId: string) {
    const lote = await this.obtener(a, loteId);
    const { items, omitidos } = await this.candidatos(this.prisma, a, lote);
    const bloque = items.slice(0, LIMITE_ATOMICO);
    const ENSAYO = Symbol('ensayo');
    let salida: ReturnType<ImportacionService['resumirPlan']> | undefined;
    const t0 = Date.now();
    try {
      await this.prisma.$transaction(async (tx) => {
        const res = await this.ejecutar(tx, a, lote, bloque, omitidos, true);
        const cierres = await this.observado(tx, a);
        salida = this.resumirPlan(lote, bloque, res, cierres, this.huellaPlan(lote, items, res, cierres));
        throw ENSAYO;
      }, { timeout: 120_000, maxWait: 10_000 });
    } catch (e) { if (e !== ENSAYO) throw e; }
    this.logger.log(JSON.stringify({ evento: 'importacion.plan', lote: lote.id, filas: items.length, errores: salida!.totales.errores, ms: Date.now() - t0 }));
    return { ...salida!, restantes: items.length - bloque.length };
  }

  private async respuesta(a: Actor, ap: ImportacionAplicacion) {
    const r = (ap.resultado ?? {}) as { aplicados?: number; errores?: { fila: number; error: string }[]; pendientes?: number };
    return { aplicacion: this.publica(ap), aplicados: r.aplicados ?? 0, errores: r.errores ?? [], pendientes: r.pendientes ?? 0, lote: await this.obtener(a, ap.loteId) };
  }

  private publica(ap: ImportacionAplicacion) {
    const { clave: _c, ...resto } = ap;
    return resto;
  }

  /**
   * Aplica el plan aprobado. Clave idempotente: repetirla devuelve el resultado original (también tras un corte entre
   * el commit y la respuesta). Modo atómico (predeterminado): una transacción; si una fila falla no queda ningún cambio.
   * Modo parcial: autorizado con motivo, una unidad por fila y recibo por fila; reanudable con la misma clave.
   */
  async aplicar(a: Actor, loteId: string, dto: AplicacionImportacionDto) {
    const previa = await this.prisma.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
    if (previa) {
      if (previa.loteId !== loteId || previa.tipo !== 'APLICACION' || previa.planHuella !== dto.planHuella) throw new ConflictException('Esa clave ya se usó para otra operación');
      return previa.estado === 'APLICANDO' ? this.continuarParcial(a, previa) : this.respuesta(a, previa);
    }
    try {
      return await this.aplicarNueva(a, loteId, dto);
    } catch (e) {
      // SPEC-005B: si la misma operación se confirmó mientras tanto (reintento tras un corte), se devuelve su recibo.
      if (!(e instanceof ConflictException)) throw e;
      const otra = await this.prisma.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
      if (otra && otra.loteId === loteId && otra.tipo === 'APLICACION' && otra.planHuella === dto.planHuella && otra.estado !== 'ERROR')
        return otra.estado === 'APLICANDO' ? this.continuarParcial(a, otra) : this.respuesta(a, otra);
      throw e;
    }
  }

  private async aplicarNueva(a: Actor, loteId: string, dto: AplicacionImportacionDto) {
    const lote = await this.obtener(a, loteId);
    if (lote.legado) throw new ConflictException('Lote anterior a SPEC-005 (legado, sin mapeo ni recibos): vuelva a analizar la fuente');
    if (!['ANALIZADO', 'PARCIAL'].includes(lote.estado)) throw new ConflictException('La importación ya fue aplicada, compensada o descartada');
    const modo = dto.modo ?? 'ATOMICO';
    if (modo === 'PARCIAL' && (dto.motivo?.trim().length ?? 0) < 5) throw new BadRequestException('El modo parcial requiere autorización explícita con motivo');
    if (this.requiereAutorizacion(lote) && (dto.autorizacion?.trim().length ?? 0) < 5)
      throw new ConflictException(`La fuente es de ${lote.periodoFuente}: no se aplica como histórico sin autorización acreditada`);
    const { items, omitidos } = await this.candidatos(this.prisma, a, lote);
    if (!items.length) throw new ConflictException('No hay filas listas para aplicar');
    if (modo === 'ATOMICO' && items.length > LIMITE_ATOMICO) throw new ConflictException(`El lote supera ${LIMITE_ATOMICO} filas: divídalo o use el modo parcial autorizado`);
    return modo === 'ATOMICO' ? this.aplicarAtomico(a, lote, items, omitidos, dto) : this.iniciarParcial(a, lote, dto);
  }

  private async aplicarAtomico(a: Actor, lote: LoteConItems, items: ImportacionItem[], omitidos: Map<string, { itemId: string; loteId: string; fila: number }>, dto: AplicacionImportacionDto) {
    const t0 = Date.now();
    const FALLO = Symbol('fallo');
    const fallo: { errores: Resultado[] } = { errores: [] };
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'importacion:' + lote.id},0))`;
        // SPEC-005B: un reintento con la misma clave que esperó el lock recupera la operación ya confirmada.
        const ya = await this.mismaOperacion(tx, a, lote.id, dto);
        if (ya) return ya.id;
        const actual = await tx.importacionLote.findUniqueOrThrow({ where: { id: lote.id } });
        if (actual.version !== lote.version || !['ANALIZADO', 'PARCIAL'].includes(actual.estado)) throw new ConflictException(PLAN_OBSOLETO);
        const ap = await tx.importacionAplicacion.create({ data: {
          institucionId: a.institucionId, loteId: lote.id, tipo: 'APLICACION', modo: 'ATOMICO', clave: dto.clave, planHuella: dto.planHuella,
          estado: 'APLICANDO', motivo: dto.motivo?.trim() || null, autorizacion: dto.autorizacion?.trim() || null, actorId: a.usuarioId,
        } });
        const res = await this.ejecutar(tx, a, lote, items, omitidos);
        const cierres = await this.observado(tx, a);
        if (this.huellaPlan(lote, items, res, cierres) !== dto.planHuella) throw new ConflictException(PLAN_OBSOLETO);
        fallo.errores = res.filter((r) => !r.ok);
        if (fallo.errores.length) throw FALLO;
        await this.registrarResultados(tx, ap.id, res);
        const pendientes = await this.cerrarLote(tx, lote.id, false);
        const resultado = { aplicados: res.filter((r) => !r.omitido).length, omitidos: res.filter((r) => r.omitido).length, errores: [], pendientes,
          cambios: res.reduce((t, r) => t + r.recibo.cambios.length, 0) };
        await tx.importacionAplicacion.update({ where: { id: ap.id }, data: { estado: 'APLICADO', resultado, fin: new Date() } });
        await this.auditoria.registrar(a, 'APLICAR_IMPORTACION', 'importacion', lote.id, null, { aplicacion: ap.id, modo: 'ATOMICO', ...resultado }, tx);
        return ap.id;
      }, { timeout: 120_000, maxWait: 10_000 });
    } catch (e) {
      if (e === FALLO) {
        const errores = fallo.errores.map((r) => ({ fila: r.item.fila, error: r.error! }));
        await this.registrarFallo(a, lote, dto, fallo.errores);
        this.logger.warn(JSON.stringify({ evento: 'importacion.aplicar', lote: lote.id, modo: 'ATOMICO', estado: 'ERROR', errores: errores.length, ms: Date.now() - t0 }));
        throw new ConflictException({ message: `No se aplicó ningún cambio: ${errores.length} fila(s) con error. Corríjalas o descártelas y vuelva a validar`, errores });
      }
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const otra = await this.prisma.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
        if (otra && otra.loteId === lote.id && otra.planHuella === dto.planHuella) return this.respuesta(a, otra);
      }
      throw e;
    }
    const ap = await this.prisma.importacionAplicacion.findUniqueOrThrow({ where: { id } });
    this.logger.log(JSON.stringify({ evento: 'importacion.aplicar', lote: lote.id, modo: 'ATOMICO', estado: ap.estado, ms: Date.now() - t0 }));
    return this.respuesta(a, ap);
  }

  /** Recibos por entidad y estado final de cada fila (con guarda de versión de la fila). */
  private async registrarResultados(tx: Tx, aplicacionId: string, res: Resultado[]) {
    const cambios = res.filter((r) => r.ok).flatMap((r) => r.recibo.cambios.map((c) => ({
      aplicacionId, itemId: r.item.id, entidad: c.entidad, entidadId: c.entidadId, operacion: c.operacion, revision: c.revision ?? null,
      valores: { huella: c.huella ?? null, ...(c.rango ? { rango: c.rango } : {}) }, mensaje: c.mensaje ?? null,
    })));
    if (cambios.length) await tx.importacionCambio.createMany({ data: cambios });
    for (const r of res.filter((x) => x.ok)) {
      const data = r.omitido
        ? { estado: 'DESCARTADO' as const, problemas: { push: `Registro fuente ya aplicado en otro lote (fila ${r.omitido.fila})` } }
        : { estado: 'APLICADO' as const, entidadId: r.entidadId ?? null };
      const n = await tx.importacionItem.updateMany({ where: { id: r.item.id, version: r.item.version, estado: r.item.estado }, data });
      if (!n.count) throw new ConflictException(PLAN_OBSOLETO);
    }
  }

  /** Estado del lote: nunca APLICADO si quedan filas con error o pendientes. Devuelve las filas pendientes. */
  private async cerrarLote(tx: Tx, loteId: string, conFallos: boolean) {
    const pendientes = await tx.importacionItem.count({ where: { loteId, estado: { in: ['NUEVO', 'EXISTENTE', 'CONFLICTO'] } } });
    await tx.importacionLote.update({ where: { id: loteId }, data: {
      estado: conFallos ? 'PARCIAL' : pendientes ? 'ANALIZADO' : 'APLICADO', aplicadoEn: new Date(), version: { increment: 1 } } });
    return pendientes;
  }

  /** Fallo de filas: no hubo cambios operativos. Las filas pasan a conciliación y el intento queda registrado. */
  private async registrarFallo(a: Actor, lote: LoteConItems, dto: AplicacionImportacionDto, errores: Resultado[]) {
    try {
      await this.prisma.$transaction(async (tx) => {
        for (const r of errores) {
          const n = await tx.importacionItem.updateMany({ where: { id: r.item.id, version: r.item.version, estado: r.item.estado },
            data: { estado: 'CONFLICTO', problemas: { push: r.error! } } });
          if (n.count) await registrarCaso(tx, a, { itemId: r.item.id, fuente: `item:${r.item.id}:${r.item.version}`, clase: claseDe(r.error!) });
        }
        await tx.importacionAplicacion.create({ data: {
          institucionId: a.institucionId, loteId: lote.id, tipo: 'APLICACION', modo: dto.modo ?? 'ATOMICO', clave: dto.clave, planHuella: dto.planHuella,
          estado: 'ERROR', motivo: dto.motivo?.trim() || null, autorizacion: dto.autorizacion?.trim() || null, actorId: a.usuarioId, fin: new Date(),
          resultado: { aplicados: 0, errores: errores.map((r) => ({ fila: r.item.fila, error: r.error })), pendientes: errores.length },
        } });
        await this.auditoria.registrar(a, 'APLICAR_IMPORTACION_FALLIDA', 'importacion', lote.id, null, { errores: errores.length }, tx);
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
  }

  private async iniciarParcial(a: Actor, lote: LoteConItems, dto: AplicacionImportacionDto) {
    const plan = await this.plan(a, lote.id);
    if (plan.huella !== dto.planHuella) throw new ConflictException(PLAN_OBSOLETO);
    let ap: ImportacionAplicacion;
    try {
      ap = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'importacion:' + lote.id},0))`;
        const ya = await this.mismaOperacion(tx, a, lote.id, dto);
        if (ya) return ya;
        const actual = await tx.importacionLote.findUniqueOrThrow({ where: { id: lote.id } });
        if (actual.version !== lote.version || !['ANALIZADO', 'PARCIAL'].includes(actual.estado)) throw new ConflictException(PLAN_OBSOLETO);
        await tx.importacionLote.update({ where: { id: lote.id }, data: { estado: 'APLICANDO', version: { increment: 1 } } });
        const creada = await tx.importacionAplicacion.create({ data: {
          institucionId: a.institucionId, loteId: lote.id, tipo: 'APLICACION', modo: 'PARCIAL', clave: dto.clave, planHuella: dto.planHuella,
          estado: 'APLICANDO', motivo: dto.motivo!.trim(), autorizacion: dto.autorizacion?.trim() || null, actorId: a.usuarioId,
          // Persistir la selección antes de la primera escritura. Un reintento nunca toma filas del bloque siguiente.
          resultado: { seleccion: plan.filas.map(f => f.id) },
        } });
        await this.auditoria.registrar(a, 'APLICAR_IMPORTACION_PARCIAL', 'importacion', lote.id, null, { aplicacion: creada.id, motivo: dto.motivo }, tx);
        return creada;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const otra = await this.prisma.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
        if (otra && otra.loteId === lote.id && otra.planHuella === dto.planHuella) return otra.estado === 'APLICANDO' ? this.continuarParcial(a, otra) : this.respuesta(a, otra);
      }
      throw e;
    }
    return ap.estado === 'APLICANDO' ? this.continuarParcial(a, ap) : this.respuesta(a, ap);
  }

  /**
   * SPEC-005B · Operación ya registrada con esta clave (leída bajo el lock del lote). Misma clave con otro lote, tipo o
   * huella es un conflicto: nunca se devuelve el recibo de otra operación ni se repiten sus efectos.
   */
  private async mismaOperacion(tx: Tx, a: Actor, loteId: string, dto: AplicacionImportacionDto) {
    const ya = await tx.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
    if (ya && (ya.loteId !== loteId || ya.tipo !== 'APLICACION' || ya.planHuella !== dto.planHuella)) throw new ConflictException('Esa clave ya se usó para otra operación');
    return ya;
  }

  /** Procesa (o reanuda) una aplicación parcial: una transacción por fila, recibo CONFLICT para cada fila fallida. */
  private async continuarParcial(a: Actor, ap: ImportacionAplicacion) {
    const t0 = Date.now();
    const lote = await this.obtener(a, ap.loteId);
    const { items, omitidos } = await this.candidatos(this.prisma, a, lote);
    // Las operaciones iniciadas antes de la paginación aprobaban todas las filas del lote.
    const ids = (ap.resultado as { seleccion?: string[] } | null)?.seleccion;
    const seleccion = ids && new Set(ids);
    for (const item of items) {
      if (seleccion && !seleccion.has(item.id)) continue;
      let error: string | null = null;
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'importacion:' + lote.id},0))`;
          const vigente = await tx.importacionAplicacion.findUniqueOrThrow({ where: { id: ap.id } });
          const fila = await tx.importacionItem.findUniqueOrThrow({ where: { id: item.id } });
          // Otro proceso ya la tomó (reanudación concurrente): no se repite.
          if (vigente.estado !== 'APLICANDO' || fila.version !== item.version || !['NUEVO', 'EXISTENTE'].includes(fila.estado)) return;
          const [r] = await this.ejecutar(tx, a, lote, [fila], omitidos);
          if (!r.ok) { error = r.error!; return; }
          await this.registrarResultados(tx, ap.id, [r]);
        }, { timeout: 60_000, maxWait: 10_000 });
      } catch (e) { error = mensajeError(e); }
      if (error) {
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'importacion:' + lote.id},0))`;
          const n = await tx.importacionItem.updateMany({ where: { id: item.id, version: item.version, estado: item.estado },
            data: { estado: 'CONFLICTO', problemas: { push: error! } } });
          if (!n.count) return;
          await tx.importacionCambio.create({ data: { aplicacionId: ap.id, itemId: item.id, entidad: 'item', entidadId: item.id, operacion: 'CONFLICT', mensaje: error } });
          await registrarCaso(tx, a, { itemId: item.id, fuente: `item:${item.id}:${item.version}`, clase: claseDe(error!) });
        });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'importacion:' + lote.id},0))`;
      const vigente = await tx.importacionAplicacion.findUniqueOrThrow({ where: { id: ap.id } });
      if (vigente.estado !== 'APLICANDO') return;
      const recibos = await tx.importacionCambio.findMany({ where: { aplicacionId: ap.id }, select: { itemId: true, operacion: true, mensaje: true, item: { select: { fila: true, estado: true } } } });
      const fallidas = recibos.filter((c) => c.operacion === 'CONFLICT');
      const aplicadas = new Set(recibos.filter((c) => c.operacion !== 'CONFLICT' && c.item?.estado === 'APLICADO').map((c) => c.itemId));
      const omitidas = new Set(recibos.filter((c) => c.operacion === 'SKIP' && c.item?.estado === 'DESCARTADO').map((c) => c.itemId));
      const faltanBloques = !!seleccion && items.some(i => !seleccion.has(i.id));
      const pendientes = await this.cerrarLote(tx, lote.id, fallidas.length > 0 || faltanBloques);
      const resultado = { aplicados: aplicadas.size, omitidos: omitidas.size, errores: fallidas.map((c) => ({ fila: c.item?.fila, error: c.mensaje })), pendientes,
        cambios: recibos.length };
      await tx.importacionAplicacion.update({ where: { id: ap.id }, data: { estado: fallidas.length || faltanBloques ? 'PARCIAL' : 'APLICADO', resultado, fin: new Date() } });
      await this.auditoria.registrar(a, 'APLICAR_IMPORTACION', 'importacion', lote.id, null, { aplicacion: ap.id, modo: 'PARCIAL', aplicados: aplicadas.size, errores: fallidas.length }, tx);
    });
    const final = await this.prisma.importacionAplicacion.findUniqueOrThrow({ where: { id: ap.id } });
    this.logger.log(JSON.stringify({ evento: 'importacion.aplicar', lote: lote.id, modo: 'PARCIAL', estado: final.estado, ms: Date.now() - t0 }));
    return this.respuesta(a, final);
  }

  // ───────── Historial, recibos y errores ─────────

  async aplicaciones(a: Actor, loteId: string) {
    await this.obtener(a, loteId);
    const lista = await this.prisma.importacionAplicacion.findMany({ where: { loteId, institucionId: a.institucionId }, orderBy: { inicio: 'asc' },
      include: { _count: { select: { cambios: true } }, compensacion: { select: { id: true, estado: true, fin: true, motivo: true } } } });
    return lista.map((x) => this.publica(x as ImportacionAplicacion));
  }

  async cambios(a: Actor, aplicacionId: string, filtro: { pagina?: number; operacion?: string; entidad?: string }) {
    const ap = await this.prisma.importacionAplicacion.findFirst({ where: { id: aplicacionId, institucionId: a.institucionId } });
    if (!ap) throw new NotFoundException('Aplicación no encontrada');
    const where: Prisma.ImportacionCambioWhereInput = { aplicacionId, ...(filtro.operacion ? { operacion: filtro.operacion } : {}), ...(filtro.entidad ? { entidad: filtro.entidad } : {}) };
    const pagina = Math.max(1, Math.floor(filtro.pagina ?? 1));
    const [total, items] = await Promise.all([
      this.prisma.importacionCambio.count({ where }),
      this.prisma.importacionCambio.findMany({ where, orderBy: [{ fecha: 'asc' }, { id: 'asc' }], skip: (pagina - 1) * 100, take: 100,
        include: { item: { select: { fila: true } } } }),
    ]);
    return { aplicacion: this.publica(ap), total, pagina, items };
  }

  /** Errores y avisos de las filas, exportables a Excel sin fórmulas (texto literal). */
  async erroresExcel(a: Actor, loteId: string, estado?: string) {
    const lote = await this.obtener(a, loteId);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Errores');
    ws.addRow(['Fila', 'Estado', 'DNI', 'Nombre', 'Tipo', 'Detalle']).font = { bold: true };
    for (const i of lote.items.filter((x) => !estado || x.estado === estado)) {
      const d = i.datos as { nombreCompleto?: string; avisos?: string[]; constancia?: { apellidoNombre?: string } | null; archivo?: string };
      const nombre = d.nombreCompleto ?? d.constancia?.apellidoNombre ?? d.archivo ?? '';
      for (const p of i.problemas) ws.addRow([String(i.fila), i.estado, i.dni ?? '', nombre, 'Problema', p]);
      for (const p of d.avisos ?? []) ws.addRow([String(i.fila), i.estado, i.dni ?? '', nombre, 'Aviso', p]);
    }
    ws.columns.forEach((c) => { c.width = 24; });
    blindarHoja(ws);
    return { nombre: `errores-importacion-${lote.id.slice(0, 8)}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
  }

  // ───────── Compensación (SPEC-005 · IMP-005) ─────────

  /** Vista previa: qué se elimina, qué se conserva y qué conflictos lo impiden (cambios posteriores o dependencias). */
  async compensacionPrevia(a: Actor, aplicacionId: string, db: Db = this.prisma) {
    const ap = await db.importacionAplicacion.findFirst({ where: { id: aplicacionId, institucionId: a.institucionId }, include: { compensacion: true } });
    if (!ap) throw new NotFoundException('Aplicación no encontrada');
    if (ap.tipo !== 'APLICACION' || !['APLICADO', 'PARCIAL'].includes(ap.estado)) throw new ConflictException('Solo se compensa una aplicación efectiva');
    const cambios = await db.importacionCambio.findMany({ where: { aplicacionId, operacion: 'CREATE' }, orderBy: { fecha: 'asc' } });
    const ids = (e: Entidad) => cambios.filter((c) => c.entidad === e).map((c) => c.entidadId!);
    const periodos = new Set(ids('periodo')), designaciones = new Set(ids('designacion'));
    const cierres = await db.cierreMensual.findMany({ where: { institucionId: a.institucionId, estado: 'CERRADO' }, select: { anio: true, mes: true } });
    const entidades: { entidad: string; entidadId: string; itemId: string | null; accion: 'ELIMINAR' | 'CONSERVAR'; motivo: string | null; conflicto: string | null }[] = [];
    const huellaDe = (c: { valores: Prisma.JsonValue }) => (c.valores as { huella?: string } | null)?.huella ?? null;
    for (const c of cambios) {
      const base = { entidad: c.entidad, entidadId: c.entidadId!, itemId: c.itemId };
      if (['cargo', 'carrera', 'espacio'].includes(c.entidad)) {
        entidades.push({ ...base, accion: 'CONSERVAR', motivo: 'Catálogo reutilizable: se conserva', conflicto: null });
        continue;
      }
      const fila = await LEER[c.entidad as Exclude<Entidad, 'item'>](db as Tx, c.entidadId!);
      let conflicto: string | null = null;
      if (!fila) conflicto = 'El registro ya no existe';
      else if (huella(fila) !== huellaDe(c)) conflicto = 'Modificado después de la importación: requiere rectificación manual acreditada';
      else if (c.entidad === 'periodo') {
        const p = await db.periodoDesignacion.findUniqueOrThrow({ where: { id: c.entidadId! }, include: { _count: { select: { asistencias: true, incidencias: true, revisiones: true } } } });
        const mes = (x: { anio: number; mes: number }) => `${x.anio}-${String(x.mes).padStart(2, '0')}`;
        const cerrado = cierres.map(mes).sort().find((m) => m >= p.alta.toISOString().slice(0, 7) && (!p.baja || m <= p.baja.toISOString().slice(0, 7)));
        if (p.revision !== 1 || p._count.revisiones) conflicto = 'Período rectificado después de la importación';
        else if (p._count.asistencias || p._count.incidencias) conflicto = 'El período tiene asistencias o casos de conciliación';
        else if (cerrado) conflicto = `El mes ${cerrado} está cerrado: solicite la reapertura`;
      } else if (c.entidad === 'designacion') {
        const g = await db.designacion.findUniqueOrThrow({ where: { id: c.entidadId! }, include: { periodos: { select: { id: true } },
          _count: { select: { horarios: true, ediciones: true, solicitudes: true, reemplazos: true, asistencias: true } } } });
        if (g.periodos.some((p) => !periodos.has(p.id))) conflicto = 'La designación tiene períodos agregados después';
        else if (Object.values(g._count).some((n) => n > 0)) conflicto = 'La designación tiene licencias, reemplazos, horarios o asistencias';
      } else if (c.entidad === 'docente') {
        const d = await db.docente.findUniqueOrThrow({ where: { id: c.entidadId! }, include: { designaciones: { select: { id: true } }, usuario: { select: { id: true } },
          _count: { select: { actas: true, contactos: true, domicilios: true, documentos: true, solicitudes: true, reemplazosComoTitular: true, suplencias: true,
            asistencias: true, saldos: true, novedades: true, documentosEmitidos: true, emisiones: true, excepcionesCarga: true } } } });
        if (d.usuario) conflicto = 'El agente tiene usuario';
        else if (d.designaciones.some((g) => !designaciones.has(g.id))) conflicto = 'El agente tiene designaciones cargadas después';
        else if (Object.values(d._count).some((n) => n > 0)) conflicto = 'El agente tiene licencias, documentos, constancias u otros registros';
      }
      entidades.push({ ...base, accion: 'ELIMINAR', motivo: null, conflicto });
    }
    const conflictos = entidades.filter((e) => e.conflicto);
    return {
      aplicacion: this.publica(ap), compensada: ap.compensacion ? this.publica(ap.compensacion) : null,
      entidades, conflictos: conflictos.length,
      totales: { eliminar: entidades.filter((e) => e.accion === 'ELIMINAR').length, conservar: entidades.filter((e) => e.accion === 'CONSERVAR').length },
      huella: huella({ aplicacion: ap.id, entidades }),
    };
  }

  /** Compensación: operación nueva y auditada (motivo, actor, clave). Atómica, con el guard de cierre; nunca sobrescribe. */
  async compensar(a: Actor, aplicacionId: string, dto: CompensacionImportacionDto) {
    const previa = await this.prisma.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
    if (previa) {
      if (previa.compensaId !== aplicacionId) throw new ConflictException('Esa clave ya se usó para otra operación');
      return { compensacion: this.publica(previa), lote: await this.obtener(a, previa.loteId) };
    }
    const t0 = Date.now();
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const ap = await tx.importacionAplicacion.findFirst({ where: { id: aplicacionId, institucionId: a.institucionId } });
        if (!ap) throw new NotFoundException('Aplicación no encontrada');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'importacion:' + ap.loteId},0))`;
        // SPEC-005B: la misma clave que esperó el lock devuelve la compensación ya confirmada (sin repetirla).
        const ya = await tx.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
        if (ya) { if (ya.compensaId !== aplicacionId) throw new ConflictException('Esa clave ya se usó para otra operación'); return ya.id; }
        // Orden de bloqueo canónico: docentes antes que la institución.
        const docentes = await tx.importacionCambio.findMany({ where: { aplicacionId, entidad: { in: ['docente', 'designacion'] } }, select: { entidad: true, entidadId: true } });
        const ids = new Set<string>();
        for (const c of docentes) {
          if (c.entidad === 'docente') ids.add(c.entidadId!);
          else { const g = await tx.designacion.findUnique({ where: { id: c.entidadId! }, select: { docenteId: true } }); if (g) ids.add(g.docenteId); }
        }
        for (const d of [...ids].sort()) await tx.$queryRaw`SELECT id FROM docentes WHERE id=${d} FOR UPDATE`;
        const vista = await this.compensacionPrevia(a, aplicacionId, tx);
        if (vista.compensada) throw new ConflictException('La aplicación ya fue compensada');
        if (vista.huella !== dto.huella) throw new ConflictException('La vista previa de la compensación cambió. Vuelva a revisarla');
        if (vista.conflictos) throw new ConflictException({ message: 'Hay cambios posteriores o dependencias: no se sobrescribe. Use la rectificación manual acreditada', conflictos: vista.entidades.filter((e) => e.conflicto) });
        const comp = await tx.importacionAplicacion.create({ data: {
          institucionId: a.institucionId, loteId: ap.loteId, tipo: 'COMPENSACION', modo: 'ATOMICO', clave: dto.clave, planHuella: vista.huella,
          estado: 'APLICANDO', motivo: dto.motivo.trim(), actorId: a.usuarioId, compensaId: ap.id,
        } });
        const eliminar = vista.entidades.filter((e) => e.accion === 'ELIMINAR');
        const filas = [...new Set((await tx.importacionCambio.findMany({ where: { aplicacionId, itemId: { not: null }, operacion: { in: ['CREATE', 'SKIP'] } }, select: { itemId: true } })).map((c) => c.itemId!))];
        await tx.importacionCambio.createMany({ data: [
          ...eliminar.map((e) => ({ aplicacionId: comp.id, itemId: e.itemId, entidad: e.entidad, entidadId: e.entidadId, operacion: 'DELETE' })),
          ...filas.map((itemId) => ({ aplicacionId: comp.id, itemId, entidad: 'item', entidadId: itemId, operacion: 'DELETE', mensaje: 'Fila compensada' })),
        ] });
        const de = (entidad: string) => eliminar.filter((e) => e.entidad === entidad).map((e) => e.entidadId);
        // Orden inverso de dependencias: períodos → designaciones → agentes. Los triggers verifican la autorización y los cierres.
        await tx.periodoDesignacion.deleteMany({ where: { id: { in: de('periodo') } } });
        await tx.designacion.deleteMany({ where: { id: { in: de('designacion') } } });
        await tx.docente.deleteMany({ where: { id: { in: de('docente') } } });
        for (const itemId of filas) {
          const n = await tx.importacionItem.updateMany({ where: { id: itemId, estado: 'APLICADO' }, data: { estado: 'COMPENSADO' } });
          if (!n.count) {
            const actual = await tx.importacionItem.findUniqueOrThrow({ where: { id: itemId } });
            if (actual.estado !== 'DESCARTADO') throw new ConflictException('Una fila cambió durante la compensación');
          }
        }
        const efectivas = await tx.importacionAplicacion.count({ where: { loteId: ap.loteId, tipo: 'APLICACION', estado: { in: ['APLICADO', 'PARCIAL'] }, compensacion: null, id: { not: ap.id } } });
        const pendientes = await tx.importacionItem.count({ where: { loteId: ap.loteId, estado: { in: ['NUEVO', 'EXISTENTE', 'CONFLICTO', 'APLICADO'] } } });
        await tx.importacionLote.update({ where: { id: ap.loteId }, data: { estado: efectivas || pendientes ? 'ANALIZADO' : 'COMPENSADO', version: { increment: 1 } } });
        const resultado = { eliminados: eliminar.length, conservados: vista.totales.conservar, filas: filas.length,
          porEntidad: Object.fromEntries(['periodo', 'designacion', 'docente'].map((e) => [e, de(e).length])) };
        await tx.importacionAplicacion.update({ where: { id: comp.id }, data: { estado: 'APLICADO', resultado, fin: new Date() } });
        await this.auditoria.registrar(a, 'COMPENSAR_IMPORTACION', 'importacion', ap.loteId, { aplicacion: ap.id }, { compensacion: comp.id, motivo: dto.motivo, ...resultado }, tx);
        return comp.id;
      }, { timeout: 120_000, maxWait: 10_000 });
      const comp = await this.prisma.importacionAplicacion.findUniqueOrThrow({ where: { id } });
      this.logger.log(JSON.stringify({ evento: 'importacion.compensar', aplicacion: aplicacionId, ms: Date.now() - t0 }));
      return { compensacion: this.publica(comp), lote: await this.obtener(a, comp.loteId) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const otra = await this.prisma.importacionAplicacion.findUnique({ where: { institucionId_clave: { institucionId: a.institucionId, clave: dto.clave } } });
        if (otra?.compensaId === aplicacionId) return { compensacion: this.publica(otra), lote: await this.obtener(a, otra.loteId) };
        throw new ConflictException('La aplicación ya fue compensada');
      }
      const texto = (e as Error)?.message ?? '';
      if (/MES_CERRADO|Historia protegida|Foreign key|violates foreign key/i.test(texto) || (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003'))
        throw new ConflictException(`No se compensó: ${mensajeError(e)}`);
      throw e;
    }
  }

  async descartarLote(a: Actor, loteId: string) {
    const lote = await this.obtener(a, loteId);
    if (!['ANALIZADO', 'PARCIAL'].includes(lote.estado)) throw new ConflictException('La importación ya fue aplicada, compensada o descartada');
    await this.prisma.$transaction([
      this.prisma.importacionItem.updateMany({ where: { loteId, estado: { in: ['NUEVO', 'EXISTENTE', 'CONFLICTO'] } }, data: { estado: 'DESCARTADO' } }),
      this.prisma.importacionLote.update({ where: { id: loteId }, data: { estado: 'DESCARTADO' } }),
    ]);
    await this.auditoria.registrar(a, 'DESCARTAR_IMPORTACION', 'importacion', loteId, null, null);
    return this.obtener(a, loteId);
  }

  private async docente(tx: Tx, a: Actor, dni: string, apellido: string, nombre: string, fechaIngreso: Date, origen: string, r: Recibo) {
    const existente = await tx.docente.findFirst({ where: { institucionId: a.institucionId, dni } });
    if (existente) {
      if (claveNombre(existente.apellido+' '+existente.nombre)!==claveNombre(apellido+' '+nombre))
        throw new ConflictException('La identidad cambió. Revise la fila');
      r.omitir('docente', existente.id, 'Agente existente (DNI acreditado)');
      return existente;
    }
    const legajoOcupado = await tx.docente.findFirst({ where: { institucionId: a.institucionId, legajo: dni } });
    const d = await tx.docente.create({
      data: {
        institucionId: a.institucionId, legajo: legajoOcupado ? `IMP-${dni}` : dni, dni, apellido: apellido || '(sin apellido)', nombre: nombre || '(sin nombre)', fechaIngreso,
        observaciones: `Importado desde ${origen}. Completar CUIL, sexo y domicilio.`,
      },
    });
    await this.auditoria.registrar(a, 'IMPORTAR', 'docente', d.id, null, { origen }, tx);
    r.crear('docente', d.id);
    return d;
  }

  private async carrera(tx: Tx, a: Actor, sigla: string | null, r: Recibo) {
    if (!sigla) return null;
    const s = sigla.toUpperCase();
    const hit = await tx.carrera.findFirst({ where: { institucionId: a.institucionId, sigla: s } });
    if (hit) return hit;
    // Carrera desconocida: se crea con la sigla como nombre para completarla en Estructura (figura en el plan y el recibo).
    const c = await tx.carrera.create({ data: { institucionId: a.institucionId, sigla: s, nombre: s } });
    r.crear('carrera', c.id);
    return c;
  }

  private async cargo(tx: Tx, a: Actor, d: { seccion: 'CARGOS' | 'HORAS'; unidad: string }, r: Recibo) {
    if (d.seccion === 'HORAS') {
      const hc = await tx.cargo.findFirst({ where: { institucionId: a.institucionId, OR: [{ codigoOficial: '166' }, { tipo: 'HORAS_CATEDRA' }] }, orderBy: { codigoOficial: 'asc' } });
      if (hc) return hc;
      const nuevo = await tx.cargo.create({ data: { institucionId: a.institucionId, codigo: 'HC', nombre: 'Horas cátedra', tipo: 'HORAS_CATEDRA', codigoOficial: '166' } });
      r.crear('cargo', nuevo.id);
      return nuevo;
    }
    const cargos = await tx.cargo.findMany({ where: { institucionId: a.institucionId, tipo: 'CARGO' } });
    const k = sinTildes(d.unidad);
    const hit = cargos.find((c) => sinTildes(c.nombre) === k);
    if (hit) return hit;
    const nuevo = await tx.cargo.create({ data: { institucionId: a.institucionId, codigo: await this.codigoLibre(tx, a, 'cargo', k), nombre: d.unidad, tipo: 'CARGO' } });
    r.crear('cargo', nuevo.id);
    return nuevo;
  }

  /** Código único (hasta 20 caracteres) a partir de un texto. */
  private async codigoLibre(tx: Tx, a: Actor, entidad: 'cargo' | 'espacio', texto: string) {
    const base = sinTildes(texto).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase().slice(0, 16) || 'X';
    // SPEC-006 · CAL-002 (H-013): una sola consulta por prefijo. Antes era una consulta por intento: con materias que
    // comparten los 16 caracteres del prefijo, el plan de una planilla crecía en forma cuadrática (500 filas > 120 s → 500).
    // Mismo resultado que el sondeo secuencial: el primer código libre en el orden base, base-1, base-2, …
    const where = { institucionId: a.institucionId, codigo: { startsWith: base } };
    const usados = new Set((entidad === 'cargo'
      ? await tx.cargo.findMany({ where, select: { codigo: true } })
      : await tx.espacioCurricular.findMany({ where, select: { codigo: true } })).map((x) => x.codigo));
    // Mantener los códigos existentes. A partir del milésimo sufijo, A00…ZZZ sigue cabiendo en 20 caracteres.
    for (let n = 0; n < 1000 + 26 * 36 ** 2; n++) {
      const sufijo = n < 1000 ? String(n) : (10 * 36 ** 2 + n - 1000).toString(36).toUpperCase();
      const codigo = n ? `${base}-${sufijo}` : base;
      if (!usados.has(codigo)) return codigo;
    }
    throw new Error('No se pudo generar un código único');
  }

  /** Unidad curricular por nombre, carrera, año y división: una materia homónima de otro plan o comisión es otra unidad. */
  private async espacio(tx: Tx, a: Actor, nombre: string, carreraId: string | null, anio: number | null, division: string | null, sigla: string | null, r: Recibo) {
    const hit = await tx.espacioCurricular.findFirst({
      where: { institucionId: a.institucionId, nombre: { equals: nombre, mode: 'insensitive' }, carreraId, anioCarrera: anio, division },
    });
    if (hit) return hit;
    const codigo = await this.codigoLibre(tx, a, 'espacio', `${sigla ?? 'UC'}-${anio ?? ''}${division ?? ''}-${nombre}`);
    const e = await tx.espacioCurricular.create({ data: { institucionId: a.institucionId, codigo, nombre, carreraId, anioCarrera: anio, division } });
    r.crear('espacio', e.id);
    return e;
  }

  private async aplicarPlanilla(tx: Tx, a: Actor, dni: string, datos: ItemAnalizado['datos'], origen: string, r: Recibo) {
    const nuevas = datos.designaciones.filter((d) => !d.existente);
    const fechas = nuevas.map((d) => d.fechaDesde).filter((f): f is string => !!f).sort();
    if(!nuevas.length && datos.docenteId) {
      const existente = await tx.docente.findFirstOrThrow({where:{id:datos.docenteId,institucionId:a.institucionId,dni}});
      r.omitir('docente', existente.id, 'Agente existente; sus designaciones ya estaban cargadas');
      return existente.id;
    }
    if(!fechas.length || fechas.length!==nuevas.length) throw new ConflictException('Faltan fechas de alta');
    const docente = await this.docente(tx,a,dni,datos.apellido,datos.nombre,fechaCivil(fechas[0]),origen,r);
    await bloquearDocente(tx,a,docente.id);
    for (const d of nuevas) {
      const carrera = await this.carrera(tx, a, d.carrera, r);
      const cargo = await this.cargo(tx, a, d, r);
      const espacio = d.seccion === 'HORAS' ? await this.espacio(tx, a, d.unidad, carrera?.id ?? null, d.anio, d.division, carrera?.sigla ?? null, r) : null;
      if (!d.fechaDesde) throw new BadRequestException('Confirme la fecha de alta antes de aplicar');
      const fechaDesde = fechaCivil(d.fechaDesde);
      if(await tx.designacion.findFirst({where:{docenteId:docente.id,cargoId:cargo.id,espacioCurricularId:espacio?.id??null,
        periodos:{some:{OR:[{baja:null},{baja:{gte:fechaDesde}}]}}}}))
        throw new ConflictException('Posible asignación duplicada. Revise el historial');
      const g = await tx.designacion.create({
        data: {
          docenteId: docente.id, cargoId: cargo.id, espacioCurricularId: espacio?.id, situacionRevista: d.revista as SituacionRevista,
          horasCatedra: d.seccion === 'HORAS' ? d.horas : null, fechaDesde, resolucion: d.disposicion || null, instrumentoNumero: d.numeroDisposicion,

        },
      });
      r.crear('designacion', g.id);
      const p = await guardarPeriodo(tx,this.auditoria,a,g,{alta:fechaDesde,baja:null,revista:g.situacionRevista,horas:g.horasCatedra,dispAlta:g.instrumentoNumero??g.resolucion,origen});
      r.crear('periodo', p.id, [d.fechaDesde, null]);
      await this.auditoria.registrar(a, 'IMPORTAR', 'designacion', g.id, null, { docente: docente.id, origen, fila: d.fila }, tx);
    }
    return docente.id;
  }

  private async aplicarConstancia(tx: Tx, a: Actor, dni: string, datos: DatosConstancia, r: Recibo) {
    const c = datos.constancia!;
    const altas = c.cargos.flatMap((x) => x.periodos.map((p) => p.alta)).sort();
    const nombre = separarNombre(c.apellidoNombre ?? '');
    if(!altas.length) throw new ConflictException('Faltan fechas de alta');
    const docente = await this.docente(tx,a,dni,nombre.apellido,nombre.nombre,fechaCivil(altas[0]),datos.archivo,r);
    await bloquearDocente(tx,a,docente.id);
    const existentes = await tx.designacion.findMany({ where: { docenteId: docente.id }, include: { espacio: true, cargo: true, periodos: true } });
    for (const cargo of c.cargos) {
      if (!cargo.periodos.length || !cargo.revista) continue;
      const sigla = cargo.carreraTexto ? datos.carreras[cargo.carreraTexto] ?? null : null;
      const carrera = await this.carrera(tx, a, sigla, r);
      const candidatas = existentes.filter((d) =>
        d.periodos.some(p=>p.revista===cargo.revista) &&
        sinTildes(d.espacio?.nombre ?? d.cargo.nombre) === sinTildes(cargo.materia) &&
        (d.espacio?.carreraId ?? null) === (carrera?.id ?? null));
      if (candidatas.length>1) throw new ConflictException('Hay varias designaciones posibles. Concilie la constancia');
      const coincide=candidatas[0];
      if (coincide) r.omitir('designacion', coincide.id, 'Designación existente');
      const designacion = coincide ?? await this.crearDesdeConstancia(tx, a, docente.id, cargo, carrera, datos.archivo, r);
      const yaCargadas = new Set((coincide?.periodos ?? []).map((p) => p.alta.toISOString().slice(0, 10)));
      for (const p of cargo.periodos) {
        if (yaCargadas.has(p.alta)) {
          const previa=coincide.periodos.find(x=>x.alta.toISOString().slice(0,10)===p.alta)!;
          if ((previa.baja?.toISOString().slice(0,10)??null)!==(p.baja??null) || previa.horas!==cargo.horas || previa.revista!==cargo.revista ||
              (p.dispAlta && p.dispAlta!==previa.dispAlta) || (p.dispBaja && p.dispBaja!==previa.dispBaja))
            throw new ConflictException('Período existente con atributos diferentes. Requiere conciliación');
          r.omitir('periodo', previa.id, 'Período ya cargado con los mismos datos');
          continue;
        }
        const nuevo = await guardarPeriodo(tx,this.auditoria,a,designacion,{
            revista:cargo.revista, horas:cargo.horas, alta: parseFecha(p.alta), baja: p.baja ? parseFecha(p.baja) : null, dispAlta: p.dispAlta, dispBaja: p.dispBaja,
            hastaPrimeraObligacion: p.hastaPrimeraObligacion, origen: datos.archivo,
        });
        r.crear('periodo', nuevo.id, [p.alta, p.baja ?? null]);
      }
    }
    return docente.id;
  }

  private async crearDesdeConstancia(tx: Tx, a: Actor, docenteId: string, c: CargoConstancia, carrera: { id: string; sigla: string } | null, origen: string, r: Recibo) {
    const esHoras = c.horas !== null;
    const cargo = await this.cargo(tx, a, { seccion: esHoras ? 'HORAS' : 'CARGOS', unidad: c.materia }, r);
    const espacio = esHoras ? await this.espacio(tx, a, c.materia, carrera?.id ?? null, c.anio, null, carrera?.sigla ?? null, r) : null;
    const primero = c.periodos[0], ultimo = c.periodos[c.periodos.length - 1];
    const abierta = !ultimo.baja || ultimo.baja >= hoy().toISOString().slice(0, 10);
    const d = await tx.designacion.create({
      data: {
        docenteId, cargoId: cargo.id, espacioCurricularId: espacio?.id, situacionRevista: c.revista!, horasCatedra: esHoras ? c.horas : null,
        fechaDesde: parseFecha(primero.alta), fechaHasta: ultimo.baja ? parseFecha(ultimo.baja) : null, activa: abierta, resolucion: primero.dispAlta, instrumentoNumero: primero.dispAlta,
      },
    });
    await this.auditoria.registrar(a, 'IMPORTAR', 'designacion', d.id, null, { docente: docenteId, origen }, tx);
    r.crear('designacion', d.id);
    return d;
  }
}
