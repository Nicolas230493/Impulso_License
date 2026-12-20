import { claseDe, registrarCaso } from '../../cargos/incidencias';
import { fechaCivil, guardarPeriodo, bloquearDocente } from '../../cargos/vigencia';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { Prisma, SituacionRevista } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditoriaService } from '../../auditoria/auditoria.service';
import { ArchivoSubido } from '../../archivos/archivos.service';
import { Actor } from '../../../common/actor';
import { hoy, parseFecha } from '../../../common/fechas';
import { ZipInseguroError } from '../../../common/zip-seguro';
import { normalizarDni } from '../normalizacion';
import { claveNombre, analizarPlanilla, DesignacionImportada, DocenteExistente, ItemAnalizado } from './analisis';
import { leerPlanillaMensual, separarNombre, sinTildes } from './planilla-mensual';
import { CargoConstancia, claveCarrera, ConstanciaLeida, interpretarConstancia, leerDocx } from './constancia';
import { CorreccionItemDto } from '../secretaria.dto';

type Tx = Prisma.TransactionClient;

const FIRMA_ZIP = [0x50, 0x4b, 0x03, 0x04];
const FIRMA_DOC97 = [0xd0, 0xcf, 0x11, 0xe0]; // Word 97-2003 (OLE)
const esZip = (b: Buffer) => FIRMA_ZIP.every((x, i) => b[i] === x);


interface DatosConstancia { archivo: string; constancia: ConstanciaLeida | null; docenteId?: string; carreras: Record<string, string | null> }

/**
 * Importación inicial desde la documentación de Secretaría (fase 1 del spec): planilla mensual y constancias.
 * Analizar guarda el lote y las incidencias sin generar altas laborales. Aplicar crea lo que no tiene conflictos; los
 * conflictos quedan pendientes hasta corregirlos o descartarlos. Cada registro creado guarda el archivo de origen.
 */
@Injectable()
export class ImportacionService {
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService) {}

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
    if (!esZip(file.buffer)) throw new BadRequestException('El archivo no es un Excel (.xlsx). Si es .xls, guárdelo como .xlsx.');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    let leida;
    try {
      leida = await leerPlanillaMensual(file.buffer);
    } catch (e) {
      if (e instanceof ZipInseguroError) throw new BadRequestException(`El Excel fue rechazado por seguridad: ${e.message}`);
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
    return this.guardarLote(a, 'PLANILLA_MENSUAL', file.originalname, sha256, { ...resumen, encabezado: leida.encabezado }, items.map((i) => ({ ...i, datos: i.datos as unknown as Prisma.InputJsonValue })));
  }

  private async guardarLote(a: Actor, tipo: 'PLANILLA_MENSUAL' | 'CONSTANCIA_SERVICIOS', nombre: string, sha256: string, resumen: object,
    items: { fila: number; dni: string | null; estado: ItemAnalizado['estado'] | 'DESCARTADO'; problemas: string[]; datos: Prisma.InputJsonValue }[]) {
    const lote = await this.prisma.$transaction(async tx=>{
      const clave=[a.institucionId,tipo,sha256].join('/');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clave},0))`;
      const anterior=await tx.importacionLote.findFirst({where:{institucionId:a.institucionId,tipo,sha256},
        orderBy:{createdAt:'desc'},select:{id:true}});
      if(anterior) return anterior;
      const creado=await tx.importacionLote.create({
      include:{items:true},
      data: {
        institucionId: a.institucionId, tipo, archivoNombre: nombre.slice(0, 255), sha256, resumen: resumen as Prisma.InputJsonValue, creadoPorId: a.usuarioId,
        items: { create: items.map((i) => ({ fila: i.fila, dni: i.dni, estado: i.estado, problemas: i.problemas, datos: i.datos })) },
      },
    });
      for(const [indice,fila] of creado.items.sort((x,y)=>x.fila-y.fila||String(x.dni).localeCompare(String(y.dni))).entries()) {
        for(const clase of new Set(fila.problemas.map(claseDe))) {
          await registrarCaso(tx,a,{clase,fuente:`${tipo}:${sha256}:${fila.fila}:${indice}`,itemId:fila.id});
        }
      }
      return creado;
    },{timeout:30000});
    await this.auditoria.registrar(a, 'ANALIZAR_IMPORTACION', 'importacion', lote.id, null, { tipo, archivo: nombre, resumen });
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
      if (FIRMA_DOC97.every((x, j) => f.buffer[j] === x) || /\.doc$/i.test(f.originalname)) {
        items.push({ ...base, estado: 'CONFLICTO', problemas: ['Formato Word 97-2003 (.doc): ábralo en Word y guárdelo como .docx'], datos: { archivo: f.originalname, constancia: null, carreras: {} } });
        return;
      }
      let c: ConstanciaLeida;
      try {
        if (!esZip(f.buffer)) throw new Error('El archivo no es un documento de Word (.docx)');
        c = interpretarConstancia(leerDocx(f.buffer));
      } catch (e) {
        items.push({ ...base, estado: 'CONFLICTO', problemas: [e instanceof ZipInseguroError ? `Rechazado por seguridad: ${e.message}` : (e as Error).message], datos: { archivo: f.originalname, constancia: null, carreras: {} } });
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
      items.push({ fila: i + 1, dni: c.dni, estado: problemas.length ? 'CONFLICTO' : docente ? 'EXISTENTE' : 'NUEVO', problemas, datos: datos as unknown as Prisma.InputJsonValue });
    });
    const resumen = {
      archivos: files.length, ignorados, constancias: items.length,
      nuevos: items.filter((i) => i.estado === 'NUEVO').length, existentes: items.filter((i) => i.estado === 'EXISTENTE').length,
      conflictos: items.filter((i) => i.estado === 'CONFLICTO').length,
      periodos: items.reduce((t, i) => t + ((i.datos as unknown as DatosConstancia).constancia?.cargos.reduce((s, c) => s + c.periodos.length, 0) ?? 0), 0),
    };
    return this.guardarLote(a, 'CONSTANCIA_SERVICIOS', files.length === 1 ? files[0].originalname : `${files.length} constancias`, hash.digest('hex'), resumen, items);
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

  // ───────── Aplicación ─────────

  async aplicar(a: Actor, loteId: string) {
    const lote = await this.obtener(a, loteId);
    if (lote.estado !== 'ANALIZADO') throw new ConflictException('La importación ya fue aplicada o descartada');
    const pendientes = lote.items.filter((i) => i.estado === 'NUEVO' || i.estado === 'EXISTENTE');

    const errores: { fila: number; error: string }[] = [];
    let aplicados = 0;
    for (const item of pendientes) {
      try {
        await this.prisma.$transaction(async (tx) => {
          // Bloquear y comprobar la versión sin cerrar la fila antes de conocer su entidad.
          const tomada=await tx.importacionItem.updateMany({where:{id:item.id,estado:item.estado,version:item.version},data:{estado:item.estado}});
          if(!tomada.count)throw new ConflictException('La fila ya fue procesada');
          const entidadId = lote.tipo === 'PLANILLA_MENSUAL'
            ? await this.aplicarPlanilla(tx, a, item.dni!, item.datos as unknown as ItemAnalizado['datos'], lote.archivoNombre)
            : await this.aplicarConstancia(tx, a, item.dni!, item.datos as unknown as DatosConstancia);
          await tx.importacionItem.update({ where: { id: item.id }, data: { estado: 'APLICADO', entidadId } });
        });
        aplicados++;
      } catch (e) {
        if(e instanceof ConflictException && !e.message.includes('ya fue procesada')){
          await this.prisma.$transaction(async tx=>{
            const r=await tx.importacionItem.updateMany({where:{id:item.id,version:item.version,estado:item.estado},
              data:{estado:'CONFLICTO',problemas:{push:e.message}}});
            if(r.count) await registrarCaso(tx,a,{itemId:item.id,fuente:'item:'+item.id,clase:claseDe(e.message)});
          });
        }
        errores.push({ fila: item.fila, error: e instanceof BadRequestException || e instanceof ConflictException ? e.message : "Revise vigencias, horas y referencias de la fila" });
      }
    }
    const restantes = await this.prisma.importacionItem.count({ where: { loteId, estado: { in: ['NUEVO', 'EXISTENTE', 'CONFLICTO'] } } });
    await this.prisma.importacionLote.update({ where: { id: loteId }, data: { estado: restantes ? 'ANALIZADO' : 'APLICADO', aplicadoEn: new Date() } });
    await this.auditoria.registrar(a, 'APLICAR_IMPORTACION', 'importacion', loteId, null, { aplicados, errores: errores.length, pendientes: restantes });
    return { aplicados, errores, pendientes: restantes, lote: await this.obtener(a, loteId) };
  }

  async descartarLote(a: Actor, loteId: string) {
    const lote = await this.obtener(a, loteId);
    if (lote.estado !== 'ANALIZADO') throw new ConflictException('La importación ya fue aplicada o descartada');
    await this.prisma.$transaction([
      this.prisma.importacionItem.updateMany({ where: { loteId, estado: { in: ['NUEVO', 'EXISTENTE', 'CONFLICTO'] } }, data: { estado: 'DESCARTADO' } }),
      this.prisma.importacionLote.update({ where: { id: loteId }, data: { estado: 'DESCARTADO' } }),
    ]);
    await this.auditoria.registrar(a, 'DESCARTAR_IMPORTACION', 'importacion', loteId, null, null);
    return this.obtener(a, loteId);
  }

  private async docente(tx: Tx, a: Actor, dni: string, apellido: string, nombre: string, fechaIngreso: Date, origen: string) {
    const existente = await tx.docente.findFirst({ where: { institucionId: a.institucionId, dni } });
    if (existente) {
      if (claveNombre(existente.apellido+' '+existente.nombre)!==claveNombre(apellido+' '+nombre))
        throw new ConflictException('La identidad cambió. Revise la fila');
      return existente;
    }
    const legajoOcupado = await tx.docente.findFirst({ where: { institucionId: a.institucionId, legajo: dni } });
    const d = await tx.docente.create({
      data: {
        institucionId: a.institucionId, legajo: legajoOcupado ? `IMP-${dni}` : dni, dni, apellido: apellido || '(sin apellido)', nombre: nombre || '(sin nombre)', fechaIngreso,
        observaciones: `Importado desde ${origen}. Completar CUIL, sexo y domicilio.`,
      },
    });
    await this.auditoria.registrar(a, 'IMPORTAR', 'docente', d.id, null, { dni, origen }, tx);
    return d;
  }

  private async carrera(tx: Tx, a: Actor, sigla: string | null) {
    if (!sigla) return null;
    const s = sigla.toUpperCase();
    return (await tx.carrera.findFirst({ where: { institucionId: a.institucionId, sigla: s } }))
      // Carrera desconocida: se crea con la sigla como nombre para completarla en Estructura.
      ?? tx.carrera.create({ data: { institucionId: a.institucionId, sigla: s, nombre: s } });
  }

  private async cargo(tx: Tx, a: Actor, d: { seccion: 'CARGOS' | 'HORAS'; unidad: string }) {
    if (d.seccion === 'HORAS') {
      const hc = await tx.cargo.findFirst({ where: { institucionId: a.institucionId, OR: [{ codigoOficial: '166' }, { tipo: 'HORAS_CATEDRA' }] }, orderBy: { codigoOficial: 'asc' } });
      return hc ?? tx.cargo.create({ data: { institucionId: a.institucionId, codigo: 'HC', nombre: 'Horas cátedra', tipo: 'HORAS_CATEDRA', codigoOficial: '166' } });
    }
    const cargos = await tx.cargo.findMany({ where: { institucionId: a.institucionId, tipo: 'CARGO' } });
    const k = sinTildes(d.unidad);
    const hit = cargos.find((c) => sinTildes(c.nombre) === k);
    if (hit) return hit;
    return tx.cargo.create({ data: { institucionId: a.institucionId, codigo: await this.codigoLibre(tx, a, 'cargo', k), nombre: d.unidad, tipo: 'CARGO' } });
  }

  /** Código único (hasta 20 caracteres) a partir de un texto. */
  private async codigoLibre(tx: Tx, a: Actor, entidad: 'cargo' | 'espacio', texto: string) {
    const base = sinTildes(texto).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase().slice(0, 16) || 'X';
    for (let n = 0; n < 1000; n++) {
      const codigo = n ? `${base.slice(0, 16)}-${n}` : base;
      const existe = entidad === 'cargo'
        ? await tx.cargo.findFirst({ where: { institucionId: a.institucionId, codigo } })
        : await tx.espacioCurricular.findFirst({ where: { institucionId: a.institucionId, codigo } });
      if (!existe) return codigo;
    }
    throw new Error('No se pudo generar un código único');
  }

  private async espacio(tx: Tx, a: Actor, nombre: string, carreraId: string | null, anio: number | null, division: string | null, sigla: string | null) {
    const hit = await tx.espacioCurricular.findFirst({
      where: { institucionId: a.institucionId, nombre: { equals: nombre, mode: 'insensitive' }, carreraId, anioCarrera: anio, division },
    });
    if (hit) return hit;
    const codigo = await this.codigoLibre(tx, a, 'espacio', `${sigla ?? 'UC'}-${anio ?? ''}${division ?? ''}-${nombre}`);
    return tx.espacioCurricular.create({ data: { institucionId: a.institucionId, codigo, nombre, carreraId, anioCarrera: anio, division } });
  }

  private async aplicarPlanilla(tx: Tx, a: Actor, dni: string, datos: ItemAnalizado['datos'], origen: string) {
    const nuevas = datos.designaciones.filter((d) => !d.existente);
    const fechas = nuevas.map((d) => d.fechaDesde).filter((f): f is string => !!f).sort();
    if(!nuevas.length && datos.docenteId)
      return (await tx.docente.findFirstOrThrow({where:{id:datos.docenteId,institucionId:a.institucionId,dni}})).id;
    if(!fechas.length || fechas.length!==nuevas.length) throw new ConflictException('Faltan fechas de alta');
    const docente = await this.docente(tx,a,dni,datos.apellido,datos.nombre,fechaCivil(fechas[0]),origen);
    await bloquearDocente(tx,a,docente.id);
    for (const d of nuevas) {
      const carrera = await this.carrera(tx, a, d.carrera);
      const cargo = await this.cargo(tx, a, d);
      const espacio = d.seccion === 'HORAS' ? await this.espacio(tx, a, d.unidad, carrera?.id ?? null, d.anio, d.division, carrera?.sigla ?? null) : null;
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
      await guardarPeriodo(tx,this.auditoria,a,g,{alta:fechaDesde,baja:null,revista:g.situacionRevista,horas:g.horasCatedra,dispAlta:g.instrumentoNumero??g.resolucion,origen});
      await this.auditoria.registrar(a, 'IMPORTAR', 'designacion', g.id, null, { docente: docente.id, origen, fila: d.fila }, tx);
    }
    return docente.id;
  }

  private async aplicarConstancia(tx: Tx, a: Actor, dni: string, datos: DatosConstancia) {
    const c = datos.constancia!;
    const altas = c.cargos.flatMap((x) => x.periodos.map((p) => p.alta)).sort();
    const nombre = separarNombre(c.apellidoNombre ?? '');
    if(!altas.length) throw new ConflictException('Faltan fechas de alta');
    const docente = await this.docente(tx,a,dni,nombre.apellido,nombre.nombre,fechaCivil(altas[0]),datos.archivo);
    await bloquearDocente(tx,a,docente.id);
    const existentes = await tx.designacion.findMany({ where: { docenteId: docente.id }, include: { espacio: true, cargo: true, periodos: true } });
    for (const cargo of c.cargos) {
      if (!cargo.periodos.length || !cargo.revista) continue;
      const sigla = cargo.carreraTexto ? datos.carreras[cargo.carreraTexto] ?? null : null;
      const carrera = await this.carrera(tx, a, sigla);
      const candidatas = existentes.filter((d) =>
        d.periodos.some(p=>p.revista===cargo.revista) &&
        sinTildes(d.espacio?.nombre ?? d.cargo.nombre) === sinTildes(cargo.materia) &&
        (d.espacio?.carreraId ?? null) === (carrera?.id ?? null));
      if (candidatas.length>1) throw new ConflictException('Hay varias designaciones posibles. Concilie la constancia');
      const coincide=candidatas[0];
      const designacion = coincide ?? await this.crearDesdeConstancia(tx, a, docente.id, cargo, carrera, datos.archivo);
      const yaCargadas = new Set((coincide?.periodos ?? []).map((p) => p.alta.toISOString().slice(0, 10)));
      for (const p of cargo.periodos) {
        if (yaCargadas.has(p.alta)) {
          const previa=coincide.periodos.find(x=>x.alta.toISOString().slice(0,10)===p.alta)!;
          if ((previa.baja?.toISOString().slice(0,10)??null)!==(p.baja??null) || previa.horas!==cargo.horas || previa.revista!==cargo.revista ||
              (p.dispAlta && p.dispAlta!==previa.dispAlta) || (p.dispBaja && p.dispBaja!==previa.dispBaja))
            throw new ConflictException('Período existente con atributos diferentes. Requiere conciliación');
          continue;
        }
        await guardarPeriodo(tx,this.auditoria,a,designacion,{
            revista:cargo.revista, horas:cargo.horas, alta: parseFecha(p.alta), baja: p.baja ? parseFecha(p.baja) : null, dispAlta: p.dispAlta, dispBaja: p.dispBaja,
            hastaPrimeraObligacion: p.hastaPrimeraObligacion, origen: datos.archivo,
        });
      }
    }
    return docente.id;
  }

  private async crearDesdeConstancia(tx: Tx, a: Actor, docenteId: string, c: CargoConstancia, carrera: { id: string; sigla: string } | null, origen: string) {
    const esHoras = c.horas !== null;
    const cargo = await this.cargo(tx, a, { seccion: esHoras ? 'HORAS' : 'CARGOS', unidad: c.materia });
    const espacio = esHoras ? await this.espacio(tx, a, c.materia, carrera?.id ?? null, c.anio, null, carrera?.sigla ?? null) : null;
    const primero = c.periodos[0], ultimo = c.periodos[c.periodos.length - 1];
    const abierta = !ultimo.baja || ultimo.baja >= hoy().toISOString().slice(0, 10);
    const d = await tx.designacion.create({
      data: {
        docenteId, cargoId: cargo.id, espacioCurricularId: espacio?.id, situacionRevista: c.revista!, horasCatedra: esHoras ? c.horas : null,
        fechaDesde: parseFecha(primero.alta), fechaHasta: ultimo.baja ? parseFecha(ultimo.baja) : null, activa: abierta, resolucion: primero.dispAlta, instrumentoNumero: primero.dispAlta,
      },
    });
    await this.auditoria.registrar(a, 'IMPORTAR', 'designacion', d.id, null, { docente: docenteId, origen }, tx);
    return d;
  }
}
