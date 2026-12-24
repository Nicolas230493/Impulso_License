import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Institucion, Prisma, RevisionDocumental } from '@prisma/client';
import { Actor, tienePermiso } from '../../../common/actor';
import { P } from '../../../common/permisos';
import { PrismaService } from '../../../prisma/prisma.service';
import { bloquearCalendario } from '../../asistencias/calendario';
import { AuditoriaService } from '../../auditoria/auditoria.service';
import { fechaCivil } from '../../cargos/vigencia';
import { huella } from '../../cierres/cierres.service';
import { claveArticulo } from '../normalizacion';
import { DecisionDocumentalDto, PrepararRevisionDto } from './emisiones.dto';

export type Tipo = PrepararRevisionDto['tipo'];
export const PLANTILLA_IL = 'il-v3';
export const PLANTILLA_CONSTANCIA = 'servicios-v3';
export const PLANTILLA_DISPOSICION = 'disposicion-v1';
export function contrato(tipo: Tipo) {
  if (tipo === 'DISPOSICION') return { plantilla: PLANTILLA_DISPOSICION, reglas: 'regla-congelada/serie-institucion-motivo-anio/v1' };
  return tipo === 'CONSTANCIA'
    ? { plantilla: PLANTILLA_CONSTANCIA, reglas: 'periodos-al-corte/serie-institucion-tipo-anio/v1' }
    : { plantilla: PLANTILLA_IL, reglas: 'mes-inicio/designacion/tramos-estables/serie-institucion-tipo-anio/sin-novedades/v1' };
}

export const identidad = (i: Institucion) => huella([i.id, i.nombre, i.codigo, i.jurisdiccion, i.tipoGestion, i.cuof, i.cue, i.localidad, i.tituloAutoridad, i.nombreAutoridad]);
export const vigente = (r: Pick<RevisionDocumental,'desde'|'hasta'>, fecha: Date) => r.desde <= fecha && (!r.hasta || fecha <= r.hasta);
export const referencia = (r: RevisionDocumental) => ({
  revisionId: r.id, articuloId: r.articuloId, desde: r.desde, hasta: r.hasta, sintetica: r.sintetica,
  fuente: fuentePublica(r), plantilla: r.plantilla, reglas: r.reglas, identidad: r.identidad,
});

function fuentePublica(r: RevisionDocumental) {
  const { titulo, autoridad, referencia, version, seccion, ambito } = r.fuente as Prisma.JsonObject;
  return { titulo, autoridad, referencia, version, seccion, ambito };
}

// Las pruebas integrales usan exclusivamente la base desechable marcada por el laboratorio DB-008.
async function laboratorio(tx: Prisma.TransactionClient) {
  const { NODE_ENV, LAB_DB, LAB_MARCA } = process.env;
  if (NODE_ENV !== 'test' || !/^spec001_test_\d{1,6}$/.test(LAB_DB ?? '') || !/^[a-f0-9]{48}$/.test(LAB_MARCA ?? '')) return false;
  const [db] = await tx.$queryRaw<{nombre:string; marca:string}[]>`SELECT current_database() AS nombre,
    shobj_description(d.oid,'pg_database') AS marca FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba
    WHERE d.datname=current_database() AND r.rolname=current_user AND current_user='lic_test'
    AND NOT (rolsuper OR rolcreatedb OR rolcreaterole)`;
  return db?.nombre === LAB_DB && db.marca === LAB_MARCA;
}

// Guardar las dimensiones revisadas. Un importador puede actualizar una variante sin cambiar su ID.
const seleccionVariante = {
  id:true, codigo:true, encuadreLegal:true, revistas:true,
  motivo:{ select:{regimenId:true, agrupacion:true, planillaIL:true} },
} as const;
type Variante = Prisma.VarianteLicenciaGetPayload<{select:typeof seleccionVariante}>;
function firmaVariante(v: Variante) {
  return huella([v.id, v.codigo, v.encuadreLegal, [...v.revistas].sort(),
    v.motivo.regimenId, v.motivo.agrupacion, v.motivo.planillaIL]);
}

export async function puertaDocumental(tx: Prisma.TransactionClient, inst: Institucion, tipo: Tipo, desde: Date, hasta: Date) {
  const version = contrato(tipo);
  const vigentes = await tx.revisionDocumental.findMany({ where: {
    institucionId: inst.id, tipo, ...version, identidad: identidad(inst), siguiente: null,
    estado: { in: ['ACTIVA','SUSTITUIDA'] }, desde: { lte: hasta }, OR: [{ hasta: null }, { hasta: { gte: desde } }],
    sintetica: process.env.NODE_ENV !== 'production',
  }, include: { articulo: { include: {
    regla: { select: { variante:{select:seleccionVariante}, varianteId: true, version: true, vigenciaDesde: true, vigenciaHasta: true } },
    regimen: { select: { vigenteDesde: true, vigenteHasta: true } },
  } } }, orderBy: { id: 'asc' } });
  const plantillas = vigentes.filter(r => !r.articuloId && vigente(r, desde) && vigente(r, hasta));
  const articulos = vigentes.flatMap(r => {
    const a = r.articulo;
    if (!a?.regla || !a.regimen || a.institucionId !== inst.id || a.planilla !== tipo) return [];
    if ((r.fuente as Prisma.JsonObject).variante !== firmaVariante(a.regla.variante)) return [];
    const inicio = new Date(Math.max(+r.desde, +a.vigenciaDesde, +a.regla.vigenciaDesde, +a.regimen.vigenteDesde));
    const fin = new Date(Math.min(...[r.hasta, a.vigenciaHasta, a.regla.vigenciaHasta, a.regimen.vigenteHasta, hasta]
      .flatMap(f => f ? [+f] : [])));
    return inicio <= fin && fin >= desde ? [{ revision: r, articulo: a, desde: inicio, hasta: fin }] : [];
  });
  const bloqueos: string[] = [];
  if (!inst.nombre.trim() || !inst.cuof?.trim() || !inst.tituloAutoridad?.trim() || !inst.nombreAutoridad?.trim())
    bloqueos.push('Identidad, oficina o autoridad institucional incompleta');
  if (plantillas.length !== 1) bloqueos.push(plantillas.length ? 'Plantillas en conflicto' : 'Falta acreditar la plantilla, la serie y las reglas de presentación para el período');
  if ((tipo === 'IL1' || tipo === 'IL2') && !articulos.length) bloqueos.push('Falta catálogo vigente con fuente acreditada');
  const muestra = await laboratorio(tx);
  if (!muestra && process.env.NODE_ENV !== 'production') bloqueos.push('Entorno de desarrollo. Solo se permiten borradores');
  const plantilla = plantillas.length === 1 ? referencia(plantillas[0]) : null;
  return { articulos, puerta: { ...version, bloqueos, muestra, evidencia: plantilla,
    versionesCatalogo: articulos.map(r => r.revision.id), habilitada: !muestra && !bloqueos.length } };
}

const transiciones: Record<DecisionDocumentalDto['estado'], { permiso: string; desde: string[] }> = {
  REVISADA: { permiso: P.DOCUMENTOS_REVISAR, desde: ['PENDIENTE_REVISION'] },
  OBSERVADA: { permiso: P.DOCUMENTOS_REVISAR, desde: ['PENDIENTE_REVISION','REVISADA','ACREDITADA'] },
  ACREDITADA: { permiso: P.DOCUMENTOS_ACREDITAR, desde: ['REVISADA'] },
  ACTIVA: { permiso: P.DOCUMENTOS_ACTIVAR, desde: ['ACREDITADA'] },
  SUSTITUIDA: { permiso: P.DOCUMENTOS_ACTIVAR, desde: ['ACTIVA'] },
};

@Injectable()
export class AcreditacionService {
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService) {}

  async preparar(a: Actor, d: PrepararRevisionDto) {
    if (!tienePermiso(a, P.DOCUMENTOS_PREPARAR)) throw new ForbiddenException();
    const { titulo, autoridad, referencia, version, seccion, ambito, procedencia, tipo } = d;
    const fuente: Record<string,string> = { titulo, autoridad, referencia, version, seccion, ambito, procedencia };
    if (Object.values(fuente).some(s => !s?.trim() || /https?:\/\//i.test(s)) || !d.desde || !(d.fundamento?.trim().length >= 5))
      throw new BadRequestException('Se requieren fuente, versión, sección, procedencia privada, vigencia y fundamento');
    if (/^(?:[a-z]+:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(procedencia.trim()))
      throw new BadRequestException('Use una referencia privada sin URL ni ruta del servidor');
    const modelo = contrato(tipo);
    if (d.plantilla !== modelo.plantilla || d.reglas !== modelo.reglas)
      throw new BadRequestException('La plantilla o las reglas no coinciden con la versión implementada');
    const desde = fechaCivil(d.desde), hasta = d.hasta ? fechaCivil(d.hasta) : null;
    if (hasta && hasta < desde) throw new BadRequestException('Vigencia invertida');
    const esArticulo = [d.reglaId,d.escalafon,d.codigo,d.articulo].some(v => v != null);
    if (esArticulo && (tipo === 'CONSTANCIA' || !d.reglaId || !d.escalafon || !d.codigo?.trim() || !claveArticulo(d.articulo)))
      throw new BadRequestException('Indique regla, escalafón, código y artículo de la referencia');
    return this.prisma.$transaction(async tx => {
      await bloquearCalendario(tx, a.institucionId, true);
      const i = await tx.institucion.findUniqueOrThrow({ where: { id: a.institucionId } });
      let articuloId: string | null = null;
      if (esArticulo) {
        const regla = await tx.reglaVariante.findFirst({ where: { id: d.reglaId, variante: { codigo: d.codigo, motivo: {
          planillaIL: tipo === 'DISPOSICION' ? undefined : tipo as 'IL1'|'IL2', regimen: { institucionId: i.id } } } },
          include: { variante: { include: { motivo: { include: { regimen: true } } } } } });
        if (!regla || tipo !== 'DISPOSICION' && !(tipo === 'IL1' ? [1] : [2,3,4]).includes(regla.variante.motivo.agrupacion)) throw new BadRequestException('Código, regla o planilla fuera del régimen institucional');
        fuente.variante = firmaVariante(regla.variante);
        const regimen = regla.variante.motivo.regimen;
        if (desde < regla.vigenciaDesde || desde < regimen.vigenteDesde ||
            [regla.vigenciaHasta,regimen.vigenteHasta].some(fin => fin && (!hasta || hasta > fin)))
          throw new BadRequestException('Vigencia incompatible con el régimen o la regla');
        const ambitoIL = { institucionId: i.id, planilla: tipo, codigo: d.codigo!, regimenId: regimen.id, escalafon: d.escalafon! };
        if (await tx.articuloIL.findFirst({ where: { ...ambitoIL, revisiones: { none: { estado: 'OBSERVADA' } }, vigenciaDesde: hasta ? { lte: hasta } : undefined,
          OR: [{vigenciaHasta:null},{vigenciaHasta:{gte:desde}}] } }))
          throw new ConflictException('Vigencia superpuesta para ese código, régimen y escalafón');
        // El campo histórico acreditadoPorId identifica al proponente. Solo la cadena de decisiones acredita.
        const ultima = await tx.articuloIL.aggregate({ where: ambitoIL, _max: { version: true } });
        const art = await tx.articuloIL.create({ data: { ...ambitoIL, version: (ultima._max.version ?? 0) + 1, articulo: d.articulo!.trim(), reglaId: regla.id,
          vigenciaDesde: desde, vigenciaHasta: hasta, fuente: referencia, acreditadoPorId: a.usuarioId } });
        articuloId = art.id;
      }
      const r = await tx.revisionDocumental.create({ data: { ...modelo, tipo, articuloId, institucionId: i.id,
        identidad: identidad(i), desde, hasta, fuente, estado: 'PENDIENTE_REVISION', actorId: a.usuarioId,
        fundamento: d.fundamento.trim(), sintetica: process.env.NODE_ENV !== 'production' } });
      await this.auditoria.registrar(a, 'PREPARAR_DOCUMENTO', 'revision_documental', r.id, null, { tipo, articuloId, estado:r.estado }, tx);
      return r;
    });
  }

  async decidir(a: Actor, id: string, d: DecisionDocumentalDto) {
    const paso = transiciones[d.estado];
    if (!paso || !tienePermiso(a, paso.permiso)) throw new ForbiddenException();
    if (!(d.fundamento?.trim().length >= 5)) throw new BadRequestException('Indique fundamento y evidencia de la decisión');
    return this.prisma.$transaction(async tx => {
      await bloquearCalendario(tx, a.institucionId, true);
      const previa = await tx.revisionDocumental.findFirst({ where: { id, institucionId: a.institucionId }, include: { siguiente:true, institucion:true } });
      if (!previa) throw new NotFoundException('Revisión inexistente');
      if (previa.siguiente || !paso.desde.includes(previa.estado)) throw new ConflictException('Estado obsoleto o transición no permitida');
      const { institucionId, tipo, articuloId, plantilla, reglas, identidad: firma, desde, fuente, sintetica } = previa;
      if (sintetica !== (process.env.NODE_ENV !== 'production')) throw new ConflictException('La revisión pertenece a otro entorno');
      if (d.estado !== 'SUSTITUIDA' && d.estado !== 'OBSERVADA' && (firma !== identidad(previa.institucion)
        || plantilla !== contrato(tipo as Tipo).plantilla || reglas !== contrato(tipo as Tipo).reglas))
        throw new ConflictException('Cambió la identidad institucional. Revise la evidencia');
      if (d.estado === 'ACREDITADA' && a.usuarioId === previa.actorId)
        throw new ForbiddenException('La acreditación requiere un responsable distinto del revisor');
      if (articuloId && (d.estado === 'ACREDITADA' || d.estado === 'ACTIVA')) {
        const art = await tx.articuloIL.findFirst({ where: { id:articuloId, institucionId },
          include:{ regla:{include:{variante:{select:seleccionVariante}}}, regimen:true } });
        if (!art?.regla || !art.regimen || (fuente as Prisma.JsonObject).variante !== firmaVariante(art.regla.variante) ||
          desde < art.regla.vigenciaDesde || desde < art.regimen.vigenteDesde ||
          [art.regla.vigenciaHasta,art.regimen.vigenteHasta].some(fin => fin && (!previa.hasta || previa.hasta > fin)))
          throw new ConflictException('Cambió la regla o el régimen. Revise la evidencia');
      }
      if (d.estado === 'ACTIVA' && !articuloId) {
        const otra = await tx.revisionDocumental.findFirst({ where: { institucionId, tipo, articuloId: null, siguiente:null, sintetica,
          estado:{in:['ACTIVA','SUSTITUIDA']}, desde: previa.hasta ? {lte:previa.hasta} : undefined,
          OR:[{hasta:null},{hasta:{gte:desde}}] } });
        if (otra) throw new ConflictException('Hay otra plantilla vigente para ese período');
      }
      let hasta = previa.hasta;
      if (d.estado === 'SUSTITUIDA') {
        if (!d.hasta) throw new BadRequestException('Falta la última fecha de vigencia');
        const fin = fechaCivil(d.hasta);
        if (fin < desde || (hasta && fin > hasta)) throw new BadRequestException('Fecha de sustitución inválida');
        hasta = fin;
      } else if (d.hasta) throw new BadRequestException('La decisión no altera la vigencia');
      const r = await tx.revisionDocumental.create({ data: { institucionId, tipo, articuloId, plantilla, reglas, identidad:firma,
        desde, hasta, fuente: fuente as Prisma.InputJsonValue, sintetica, estado:d.estado, actorId:a.usuarioId,
        fundamento:d.fundamento.trim(), anteriorId:id } });
      if (articuloId && d.estado === 'SUSTITUIDA' && hasta && (!previa.hasta || hasta < previa.hasta))
        await tx.articuloIL.update({ where: { id: articuloId }, data: { vigenciaHasta: hasta } });
      await this.auditoria.registrar(a, 'REVISION_DOCUMENTAL', 'revision_documental', r.id, { id, estado:previa.estado },
        { tipo, estado:d.estado, articuloId, hasta }, tx);
      return r;
    });
  }

  async contexto(a: Actor, tipo: Tipo) {
    if (!tienePermiso(a,P.DOCUMENTOS_PREPARAR)) throw new ForbiddenException();
    if (!['IL1','IL2','CONSTANCIA','DISPOSICION'].includes(tipo)) throw new BadRequestException('Tipo documental inválido');
    const reglas = tipo === 'CONSTANCIA' ? [] : await this.prisma.reglaVariante.findMany({
      where: { variante:{ motivo:{ planillaIL:tipo === 'DISPOSICION' ? undefined : tipo, regimen:{ institucionId:a.institucionId } } } },
      select:{ id:true, version:true, vigenciaDesde:true, vigenciaHasta:true,
        variante:{ select:{ codigo:true, encuadreLegal:true, revistas:true, motivo:{ select:{ regimen:{select:{codigo:true}} } } } } },
      orderBy:[{ variante:{codigo:'asc'} },{version:'desc'}],
    });
    return { contrato:contrato(tipo), reglas };
  }

  historial(a: Actor, tipo?: string) {
    if (![P.DOCUMENTOS_CATALOGO,P.DOCUMENTOS_PREPARAR,P.DOCUMENTOS_REVISAR,P.DOCUMENTOS_ACREDITAR,P.DOCUMENTOS_ACTIVAR]
      .some(p => tienePermiso(a,p))) throw new ForbiddenException();
    return this.prisma.revisionDocumental.findMany({ where: { institucionId:a.institucionId, tipo }, include: { articulo: true, siguiente: { select: { id:true } } }, orderBy: {fecha:'desc'} });
  }
}
