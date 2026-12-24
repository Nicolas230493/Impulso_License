import { esEnsayo } from './vigencia-catalogo';
import { parsearRegla } from '../nomenclador/regla.schema';
import { bloquearDocente } from '../cargos/vigencia';
import { cruza, alCorte } from '../cargos/vigencia';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional, UnprocessableEntityException } from '@nestjs/common';
import { TareasService } from '../tareas/tareas.service';
import { TAREAS, ZONA_TAREAS } from '../tareas/calendario-tareas';
import { Cron } from '@nestjs/schedule';
import { Prisma, SolicitudLicencia } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { ArchivosService, ArchivoSubido } from '../archivos/archivos.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { Actor, tienePermiso } from '../../common/actor';
import { P } from '../../common/permisos';
import { diasCorridos, formatoISO, hoy, parseFecha, sumarDias } from '../../common/fechas';
import { ReglasLicenciaService, reglaVigente, ResultadoSolicitud } from '../nomenclador/reglas-licencia.service';
import { DisposicionesService } from './disposiciones.service';
import { escribirCondicionado, exigirVersion, SolicitudesService } from './solicitudes.service';
import { InstrumentoDto, InterrupcionDto, NovedadRrhhDto, ReencuadreDto, TramoDto } from './solicitudes.dto';
import { cifrarTexto } from '../../common/cifrado';
import { resumenTramos } from '../secretaria/tramite';

type Tx = Prisma.TransactionClient;
type SolicitudConDesignaciones = SolicitudLicencia & { designaciones: { designacionId: string; varianteId: string | null }[] };

/** Destino de una solicitud al terminar el circuito interno (spec, "Circuito de tramitación y autoridades"). */
export function destinoAlFinalizar(regla: { dictamenRM: boolean; autoridad: string | null }, tieneDictamen: boolean): 'PENDIENTE_DICTAMEN' | 'ELEVADA' | 'AUTORIZADA' {
  if (regla.dictamenRM && !tieneDictamen) return 'PENDIENTE_DICTAMEN';
  return regla.autoridad === 'DIRECTOR' ? 'AUTORIZADA' : 'ELEVADA';
}

/** Art. 350: al cesar un interino o suplente, ¿qué pasa con cada licencia? */
export function efectoDelCese(s: { estado: string; subsisteAlCese: boolean; otrasDesignaciones: number }): 'SUBSISTE' | 'QUITAR_DESIGNACION' | 'ANULAR' | 'CANCELAR' {
  if (s.subsisteAlCese) return 'SUBSISTE';
  if (s.otrasDesignaciones > 0) return 'QUITAR_DESIGNACION';
  return s.estado === 'BORRADOR' ? 'ANULAR' : 'CANCELAR';
}

const AUTORIDAD: Record<string, string> = {
  SUPERVISOR: 'Supervisión', SUPERIOR_INMEDIATO: 'el superior inmediato', DIRECTOR_REGIONAL: 'la Dirección Regional', SUBSECRETARIO: 'la Subsecretaría',
  MINISTRO: 'el Ministerio', BIENESTAR: 'la Dirección de Bienestar Educativo', JUNTA: 'la Junta de Clasificación',
};

@Injectable()
export class CircuitoService {
  private log = new Logger('Circuito');

  constructor(
    private prisma: PrismaService,
    private auditoria: AuditoriaService,
    private archivos: ArchivosService,
    private notificaciones: NotificacionesService,
    private solicitudes: SolicitudesService,
    private reglas: ReglasLicenciaService,
    private disposiciones: DisposicionesService,
    @Optional() private tareas?: TareasService,
  ) {
    tareas?.registrar('vencimiento-dictamen', () => this.vencimientosDeDictamen());
  }

  @Cron(TAREAS['vencimiento-dictamen'].cron, { timeZone: ZONA_TAREAS }) cronDictamen() { return this.tareas?.programada('vencimiento-dictamen'); }

  private async cargar(tx: Tx, a: Actor, id: string) {
    return this.solicitudes.cargarParaModificar(tx, a, id);
  }

  /** Revalida con el motor antes de otorgar (spec: "y otra vez al autorizarla"). */
  private async revalidar(tx: Tx, a: Actor, s: SolicitudConDesignaciones): Promise<ResultadoSolicitud> {
    const ev = await this.solicitudes.evaluarExistente(tx, a, s);
    if (ev.bloqueantes.length) throw new UnprocessableEntityException({ message: 'La solicitud ya no cumple los requisitos del nomenclador', errores: ev.bloqueantes });
    if (ev.excepcionables.length && !s.excepcionMotivo)
      throw new UnprocessableEntityException({ message: 'Supera topes o requisitos: requiere una excepción (licencias.excepcion) antes de otorgarla', errores: ev.excepcionables });
    return ev;
  }

  /** Último paso del circuito interno aprobado: autoriza, espera dictamen o eleva a la autoridad externa. */
  async finalizarCircuito(tx: Tx, a: Actor, s: SolicitudConDesignaciones, comentario: string) {
    if (!s.motivoId) return this.solicitudes.cambiarEstado(tx, a, s, 'AUTORIZADA', comentario);
    const ev = await this.revalidar(tx, a, s);
    const dictamen = await tx.instrumentoLegal.findFirst({ where: { solicitudId: s.id, tipo: 'DICTAMEN', favorable: { not: false } } });
    return this.avanzar(tx, a, s, destinoAlFinalizar(ev.regla, !!dictamen), comentario, ev);
  }

  private async avanzar(tx: Tx, a: Actor, s: SolicitudConDesignaciones, destino: 'PENDIENTE_DICTAMEN' | 'ELEVADA' | 'AUTORIZADA', comentario: string, ev: ResultadoSolicitud) {
    const docente = await tx.docente.findUniqueOrThrow({ where: { id: s.docenteId } });
    if (destino === 'PENDIENTE_DICTAMEN') {
      const r = await this.solicitudes.cambiarEstado(tx, a, s, 'PENDIENTE_DICTAMEN', `${comentario} Espera el dictamen de Reconocimientos Médicos.`);
      await this.notificaciones.notificar(await this.notificaciones.usuariosConPermiso(a.institucionId, P.LICENCIAS_REVISAR, tx), {
        tipo: 'PASO_PENDIENTE', titulo: `Solicitud ${s.numero}: falta el dictamen de Reconocimientos Médicos`,
        mensaje: `${docente.apellido}, ${docente.nombre}. Cargue el dictamen para continuar.`, entidad: 'solicitud', entidadId: s.id,
      }, tx);
      return r;
    }
    if (destino === 'ELEVADA') {
      const a2 = ev.regla.autoridad ? AUTORIDAD[ev.regla.autoridad] ?? ev.regla.autoridad : 'la autoridad competente';
      const r = await this.solicitudes.cambiarEstado(tx, a, s, 'ELEVADA', `${comentario} Elevada a ${a2}: queda pendiente su instrumento legal.`);
      await this.notificaciones.notificar([await this.notificaciones.usuarioDeDocente(s.docenteId, tx), s.solicitanteId], {
        tipo: 'SOLICITUD_ELEVADA', titulo: `Solicitud ${s.numero} elevada`, mensaje: `La otorga ${a2}. Se le avisará cuando se registre la resolución.`, entidad: 'solicitud', entidadId: s.id,
      }, tx);
      return r;
    }
    const tipo = await tx.tipoLicencia.findUniqueOrThrow({ where:{id:s.tipoLicenciaId}, include:{regimen:true} });
    if (tipo.regimen.codigo === 'DEMO-008') {
      if (!esEnsayo(tipo.regimen.codigo)) throw new ForbiddenException('El ensayo requiere la demo aislada');
      // Misma resolución, historial y saldo. El ejercicio nunca numera una disposición.
      return this.solicitudes.cambiarEstado(tx,a,s,'AUTORIZADA',comentario+' DEMO · NO OFICIAL');
    }
    const r = await this.solicitudes.cambiarEstado(tx, a, s, 'AUTORIZADA', comentario);
    const disp = await this.disposiciones.emitir(tx, a, s.id);
    await this.notificaciones.notificar([await this.notificaciones.usuarioDeDocente(s.docenteId, tx), s.solicitanteId], {
      tipo: 'SOLICITUD_AUTORIZADA', titulo: `Solicitud ${s.numero} autorizada`,
      mensaje: `Licencia autorizada del ${formatoISO(s.fechaDesde)} al ${formatoISO(s.fechaHasta)}. Disposición N.º ${disp.numero}.`, entidad: 'solicitud', entidadId: s.id,
    }, tx);
    return r;
  }

  /** Dictamen de Reconocimientos Médicos o resolución de la autoridad externa. */
  async registrarInstrumento(a: Actor, id: string, dto: InstrumentoDto, file?: ArchivoSubido) {
    if (dto.tipo === 'DISPOSICION') throw new BadRequestException('Las disposiciones las numera el sistema al autorizar');
    const preparado = file ? await this.archivos.preparar(a, file) : null;
    const resultado = await this.prisma.$transaction(async (tx) => {
      const s = await this.cargar(tx, a, id);
      await bloquearDocente(tx,a,s.docenteId);
      if (this.solicitudes.esPropia(a, s)) throw new ForbiddenException('No puede registrar instrumentos de una solicitud propia');
      exigirVersion(s, dto.version);
      if (dto.tipo === 'RESOLUCION' && s.estado !== 'ELEVADA') throw new ConflictException('La resolución se registra cuando la solicitud está elevada');
      if (dto.tipo === 'DICTAMEN' && !['PENDIENTE', 'EN_REVISION', 'PENDIENTE_DICTAMEN', 'ELEVADA', 'AUTORIZADA'].includes(s.estado))
        throw new ConflictException('No se puede registrar el dictamen en el estado actual');
      const favorable = dto.favorable !== false;
      const archivo = preparado ? await this.archivos.registrar(a, preparado, true, tx) : null;
      const inst = await tx.instrumentoLegal.create({
        data: {
          institucionId: a.institucionId, solicitudId: s.id, tipo: dto.tipo, numero: dto.numero, fecha: parseFecha(dto.fecha), emisor: dto.emisor,
          favorable, observaciones: dto.observaciones, archivoId: archivo?.id, registradoPorId: a.usuarioId,
        },
      });
      if (dto.tipo === 'DICTAMEN') await this.registrarSR01(tx, a, s, inst.id, dto);
      await this.auditoria.registrar(a, `REGISTRAR_${dto.tipo}`, 'solicitud', s.id, null, { instrumento: inst.id, numero: dto.numero, favorable }, tx);
      const etiqueta = dto.tipo === 'DICTAMEN' ? `Dictamen de Reconocimientos Médicos N.º ${dto.numero}` : `Resolución N.º ${dto.numero} (${dto.emisor})`;
      let nueva: SolicitudLicencia | null = null;
      if (!favorable && ['PENDIENTE_DICTAMEN', 'ELEVADA'].includes(s.estado)) {
        nueva = await this.solicitudes.cambiarEstado(tx, a, s, 'RECHAZADA', `${etiqueta}: desfavorable.`);
      } else if (favorable && s.estado === 'PENDIENTE_DICTAMEN') {
        const ev = await this.revalidar(tx, a, s);
        nueva = await this.avanzar(tx, a, s, destinoAlFinalizar(ev.regla, true), `${etiqueta}: favorable.`, ev);
      } else if (favorable && s.estado === 'ELEVADA') {
        // La autoridad externa otorga: la escuela registra su instrumento (no emite disposición propia).
        await this.revalidar(tx, a, s);
        nueva = await this.solicitudes.cambiarEstado(tx, a, s, 'AUTORIZADA', `${etiqueta}: otorgada.`);
      }
      if (nueva && ['AUTORIZADA', 'RECHAZADA'].includes(nueva.estado))
        await this.notificaciones.notificar([await this.notificaciones.usuarioDeDocente(s.docenteId, tx), s.solicitanteId], {
          tipo: nueva.estado === 'AUTORIZADA' ? 'SOLICITUD_AUTORIZADA' : 'SOLICITUD_RECHAZADA', titulo: `Solicitud ${s.numero} ${nueva.estado === 'AUTORIZADA' ? 'autorizada' : 'rechazada'}`,
          mensaje: etiqueta, entidad: 'solicitud', entidadId: s.id,
        }, tx);
      return { instrumento: inst, solicitud: nueva ?? s, archivoId: archivo?.id ?? null, docenteId: s.docenteId };
    });
    if (preparado && resultado.archivoId) {
      await this.archivos.persistir(preparado, () => this.prisma.$transaction([
        this.prisma.instrumentoLegal.update({ where: { id: resultado.instrumento.id }, data: { archivoId: null } }),
        this.prisma.archivo.delete({ where: { id: resultado.archivoId! } }),
      ]));
    }
    await this.reglas.recalcularSaldos(a, resultado.docenteId, new Date(), this.prisma, false).catch(() => undefined);
    return resultado.instrumento;
  }

  /**
   * Formulario SR-01: el número del dictamen es el del SR-01 (el "R.M." del libro). El período que otorga
   * Reconocimientos Médicos se guarda aparte del que otorga la escuela (los dos van en el IL-01).
   */
  private async registrarSR01(tx: Tx, a: Actor, s: SolicitudLicencia, instrumentoId: string, dto: InstrumentoDto) {
    const desde = dto.desde ? parseFecha(dto.desde) : s.fechaDesde;
    const hasta = dto.hasta ? parseFecha(dto.hasta) : s.fechaHasta;
    if (hasta < desde) throw new BadRequestException('En el SR-01, la fecha hasta no puede ser anterior a la fecha desde');
    const familiar = dto.familiarNombre || dto.familiarParentesco || dto.familiarInternacion
      ? { nombre: dto.familiarNombre ?? null, parentesco: dto.familiarParentesco ?? null, internacion: dto.familiarInternacion ?? null } : null;
    if (familiar && !this.solicitudes.clave) throw new BadRequestException('Los datos del familiar requieren CLAVE_CIFRADO en la configuración del servidor');
    const repetido = await tx.reconocimientoMedico.findFirst({ where: { institucionId: a.institucionId, numeroSR01: dto.numero } });
    if (repetido) throw new ConflictException(`El SR-01 N.º ${dto.numero} ya está registrado en otra licencia`);
    await tx.reconocimientoMedico.create({
      data: {
        institucionId: a.institucionId, solicitudId: s.id, instrumentoId, numeroSR01: dto.numero, fechaReconocimiento: parseFecha(dto.fecha),
        fechaSolicitud: dto.fechaSolicitud ? parseFecha(dto.fechaSolicitud) : null, tipoLicencia: dto.tipoLicenciaRM, auditor: dto.auditor,
        desde, hasta, diasCorridos: diasCorridos(desde, hasta),
        familiarCifrado: familiar ? cifrarTexto(JSON.stringify(familiar), this.solicitudes.clave!) : null,
      },
    });
  }

  /**
   * Largo tratamiento en tramos (de unos 30 días): cada tramo es una solicitud enlazada a la licencia madre, con su
   * propio SR-01 y su disposición. Nace como borrador al día siguiente del tramo anterior.
   */
  async agregarTramo(a: Actor, id: string, dto: TramoDto) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.solicitudLicencia.findFirst({ where: { id, institucionId: a.institucionId }, include: { designaciones: true, motivoNomenclador: true } });
      if (!s) throw new NotFoundException('Solicitud no encontrada');
      if (s.motivoNomenclador?.codigo !== '1.2') throw new ConflictException('Los tramos son de licencias por largo tratamiento (1.2)');
      if (!['AUTORIZADA', 'FINALIZADA'].includes(s.estado)) throw new ConflictException('El tramo anterior debe estar autorizado');
      exigirVersion(s, dto.version);
      const madreId = s.solicitudPadreId && s.tramo ? s.solicitudPadreId : s.id;
      const ultimo = await tx.solicitudLicencia.findFirst({
        where: { OR: [{ id: madreId }, { solicitudPadreId: madreId, tramo: { not: null } }], estado: { notIn: ['ANULADA', 'RECHAZADA'] } },
        orderBy: { fechaHasta: 'desc' },
      });
      if (ultimo && ultimo.id !== s.id) throw new ConflictException(`El último tramo es ${ultimo.numero}: agregue el siguiente desde ese tramo`);
      if (s.id === madreId && !s.tramo) await tx.solicitudLicencia.update({ where: { id: s.id }, data: { tramo: 1 } });
      const desde = sumarDias(s.fechaHasta, 1);
      const hasta = dto.fechaHasta ? parseFecha(dto.fechaHasta) : sumarDias(desde, 29);
      if (hasta < desde) throw new BadRequestException('El fin del tramo debe ser posterior a su inicio');
      const nuevo = await this.solicitudes.crear(a, {
        docenteId: s.docenteId, motivoId: s.motivoId!, designacionIds: s.designaciones.map((d) => d.designacionId),
        variantes: s.designaciones.filter((d) => d.varianteId).map((d) => ({ designacionId: d.designacionId, varianteId: d.varianteId! })),
        fechaDesde: formatoISO(desde), fechaHasta: formatoISO(hasta), motivo: s.motivo ?? undefined,
      }, tx, { derivada: true });
      const numeroTramo = (s.tramo ?? 1) + 1;
      await tx.solicitudLicencia.update({ where: { id: nuevo.id }, data: { solicitudPadreId: madreId, tramo: numeroTramo, solicitanteId: s.solicitanteId } });
      await this.auditoria.registrar(a, 'AGREGAR_TRAMO', 'solicitud', madreId, null, { tramo: numeroTramo, nueva: nuevo.id }, tx);
      return { ...nuevo, tramo: numeroTramo, solicitudPadreId: madreId };
    });
  }

  /** Tramos de un largo tratamiento con el acumulado y el tramo de haberes vigente (art. 309 b 2). */
  async tramos(a: Actor, id: string) {
    const s = await this.prisma.solicitudLicencia.findFirst({ where: { id, institucionId: a.institucionId }, select: { id: true, solicitudPadreId: true, tramo: true, docenteId: true, motivoNomenclador: { select: { codigo: true } } } });
    if (!s) throw new NotFoundException('Solicitud no encontrada');
    if (s.motivoNomenclador?.codigo !== '1.2') throw new ConflictException('Los tramos son de licencias por largo tratamiento (1.2)');
    const madreId = s.solicitudPadreId && s.tramo ? s.solicitudPadreId : s.id;
    const filas = await this.prisma.solicitudLicencia.findMany({
      where: { OR: [{ id: madreId }, { solicitudPadreId: madreId, tramo: { not: null } }] },
      include: { instrumentos: { where: { tipo: { in: ['DICTAMEN', 'DISPOSICION'] } } } },
      orderBy: { fechaDesde: 'asc' },
    });
    // Largos tratamientos anteriores del docente que no son de esta serie: también acumulan (discontinuos).
    const previos = await this.prisma.solicitudLicencia.aggregate({
      where: { docenteId: s.docenteId, motivoNomenclador: { codigo: '1.2' }, estado: { in: ['AUTORIZADA', 'FINALIZADA', 'INTERRUMPIDA'] }, id: { notIn: filas.map((f) => f.id) }, fechaHasta: { lt: filas[0].fechaDesde } },
      _sum: { diasComputados: true },
    });
    return resumenTramos(filas.map((f) => ({
      id: f.id, numero: f.numero, tramo: f.tramo ?? (f.id === madreId ? 1 : null), desde: f.fechaDesde, hasta: f.fechaHasta, dias: f.diasComputados, estado: f.estado,
      sr01: f.instrumentos.find((i) => i.tipo === 'DICTAMEN')?.numero ?? null, disposicion: f.instrumentos.find((i) => i.tipo === 'DISPOSICION')?.numero ?? null,
    })), previos._sum.diasComputados ?? 0);
  }

  /**
   * Arts. 313 b y c: sin dictamen dentro de las 24 h del reintegro, las faltas requieren revisión y se avisa a
   * Secretaría. Corre todos los días a las 8.
   */
  async vencimientosDeDictamen(fecha = hoy()) {
    const limite = sumarDias(fecha, -2); // reintegro = día siguiente al fin; + 24 h
    const candidatas = await this.prisma.solicitudLicencia.findMany({
      where: {
        motivoId: { not: null }, dictamenVencido: false, fechaHasta: { lte: limite },
        estado: { in: ['PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN'] },
        instrumentos: { none: { tipo: 'DICTAMEN' } },
      },
      include: { designaciones:true, docente:true },
    });
    let vencidas = 0;
    for (const s of candidatas) {
      const varianteId = s.designaciones.find((d) => d.varianteId)?.varianteId;
      const vig = varianteId ? await reglaVigente(this.prisma, varianteId, s.fechaDesde) : null;
      if (!vig?.regla.dictamenRM) continue;
      await this.prisma.$transaction(async (tx) => {
        const r = await tx.solicitudLicencia.updateMany({ where: { id: s.id, version: s.version, dictamenVencido: false }, data: { dictamenVencido: true, version: { increment: 1 } } });
        if (!r.count) return;
        // El vencimiento administrativo no es evidencia de ausencia en cada franja.
        await tx.incidencia.createMany({data:[{institucionId:s.institucionId,solicitudId:s.id,
          huella:'dictamen:'+s.id,clase:'DICTAMEN_VENCIDO',fuente:'dictamen:'+s.id}],skipDuplicates:true});
        await tx.historialEstado.create({ data: { solicitudId: s.id, estadoAnterior: s.estado, estadoNuevo: s.estado, usuarioId: 'sistema', comentario: 'Venció el plazo para el dictamen de Reconocimientos Médicos: las faltas requieren revisión (art. 313).' } });
        await this.notificaciones.notificar(await this.notificaciones.usuariosConPermiso(s.institucionId, P.LICENCIAS_REVISAR, tx), {
          tipo: 'DICTAMEN_VENCIDO', titulo: `Sin dictamen: ${s.docente.apellido}, ${s.docente.nombre} (${s.numero})`,
          mensaje: `Pasaron 24 h del reintegro sin dictamen de Reconocimientos Médicos. Las faltas del ${formatoISO(s.fechaDesde)} al ${formatoISO(s.fechaHasta)} requieren revisión por franja.`,
          entidad: 'solicitud', entidadId: s.id,
        }, tx);
        await this.auditoria.registrar({ institucionId: s.institucionId }, 'DICTAMEN_VENCIDO', 'solicitud', s.id, null, { revisionAsistencia: true }, tx);
        vencidas++;
      });
    }
    if (vencidas) this.log.log(`Dictámenes vencidos: ${vencidas}`);
    return vencidas;
  }

  /** Art. 350: al dar de baja la designación de un interino, transitorio o suplente se cancelan sus licencias en curso. */
  async cancelarPorCese(tx: Tx, a: Actor, designacionId: string, fechaCese: Date, motivoCese?: string) {
    const designacion = await tx.designacion.findUniqueOrThrow({ where: { id: designacionId } });
    if (designacion.situacionRevista === 'TITULAR') return [];
    const afectadas = await tx.solicitudLicencia.findMany({
      where: {
        institucionId: a.institucionId, designaciones: { some: { designacionId } }, fechaHasta: { gte: fechaCese },
        estado: { in: ['BORRADOR', 'PENDIENTE', 'EN_REVISION', 'OBSERVADA', 'PENDIENTE_DICTAMEN', 'ELEVADA', 'AUTORIZADA'] },
      },
      include: { designaciones: { include: { designacion: {include:{periodos:true}} } } },
    });
    const resultado: { solicitudId: string; efecto: string }[] = [];
    for (const s of afectadas) {
      const vinculo = s.designaciones.find((d) => d.designacionId === designacionId);
      const varianteId = vinculo?.varianteId;
      // La regla congelada al presentar decide si subsiste al cese; sin ella, la vigente al inicio.
      const congelada = vinculo?.reglaId ? await tx.reglaVariante.findUnique({ where: { id: vinculo.reglaId } }) : null;
      const vig = congelada ? { regla: parsearRegla(congelada.definicion) } : varianteId ? await reglaVigente(tx, varianteId, s.fechaDesde) : null;
      const otras = s.designaciones.filter((d) => d.designacionId !== designacionId && d.designacion.periodos.some(p=>cruza(p,fechaCese,fechaCese))).length;
      const efecto = efectoDelCese({ estado: s.estado, subsisteAlCese: !!vig?.regla.subsisteAlCese, otrasDesignaciones: otras });
      const nota = `Cese de la designación${motivoCese ? ` (${motivoCese})` : ''} el ${formatoISO(fechaCese)}`;
      if (efecto === 'SUBSISTE') {
        await tx.historialEstado.create({ data: { solicitudId: s.id, estadoAnterior: s.estado, estadoNuevo: s.estado, usuarioId: a.usuarioId, comentario: `${nota}: la licencia continúa hasta su fin (arts. 331 d y f, 340 d y f).` } });
      } else if (efecto === 'QUITAR_DESIGNACION') {
        await escribirCondicionado(tx, s, [s.estado]);
        await tx.solicitudDesignacion.delete({ where: { solicitudId_designacionId: { solicitudId: s.id, designacionId } } });
        await tx.historialEstado.create({ data: { solicitudId: s.id, estadoAnterior: s.estado, estadoNuevo: s.estado, usuarioId: a.usuarioId, comentario: `${nota}: se quita esa designación de la licencia (art. 350).` } });
      } else {
        const fin = fechaCese < s.fechaDesde ? s.fechaDesde : fechaCese;
        const dias = fechaCese < s.fechaDesde ? 0 : Math.min(s.diasComputados, diasCorridos(s.fechaDesde, fin));
        await this.solicitudes.cambiarEstado(tx, a, s, efecto === 'ANULAR' ? 'ANULADA' : 'CANCELADA_CESE', `${nota}: licencia cancelada (art. 350).`, { fechaHasta: fin, diasComputados: dias });
        await this.notificaciones.notificar([await this.notificaciones.usuarioDeDocente(s.docenteId, tx)], {
          tipo: 'LICENCIA_CANCELADA', titulo: `Licencia ${s.numero} cancelada por cese`, mensaje: `${nota}. La licencia se cancela según el art. 350.`, entidad: 'solicitud', entidadId: s.id,
        }, tx);
      }
      resultado.push({ solicitudId: s.id, efecto });
    }
    return resultado;
  }

  /** Art. 315: la anual se interrumpe por enfermedad, maternidad o razones de servicio y se retoma después. */
  async interrumpir(a: Actor, id: string, dto: InterrupcionDto) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.solicitudLicencia.findFirst({ where: { id, institucionId: a.institucionId }, include: { designaciones: true, motivoNomenclador: true } });
      if (!s) throw new NotFoundException('Solicitud no encontrada');
      if (s.estado !== 'AUTORIZADA' || s.motivoNomenclador?.codigo !== '2.1') throw new ConflictException('Solo se interrumpe una licencia anual autorizada');
      exigirVersion(s, dto.version);
      const fecha = parseFecha(dto.fecha);
      if (fecha <= s.fechaDesde || fecha > s.fechaHasta) throw new BadRequestException('La fecha de interrupción debe estar dentro de la licencia (después del primer día)');
      const causa = { ENFERMEDAD: 'enfermedad', MATERNIDAD: 'maternidad', RAZONES_DE_SERVICIO: 'razones de servicio' }[dto.causa];
      const finUsado = sumarDias(fecha, -1);
      const r = await this.solicitudes.cambiarEstado(tx, a, s, 'INTERRUMPIDA', `Interrumpida desde el ${formatoISO(fecha)} por ${causa} (art. 315).${dto.observaciones ? ` ${dto.observaciones}` : ''}`,
        { fechaHasta: finUsado, diasComputados: diasCorridos(s.fechaDesde, finUsado) });
      // La interrupción lleva su propio número en el libro de disposiciones.
      await this.disposiciones.emitir(tx, a, s.id, `Interrupción de la licencia desde el ${formatoISO(fecha)} por ${causa} (art. 315)`);
      // El resto queda como borrador para retomarlo: hay que ajustar las fechas cuando se reanude.
      const resto = await this.solicitudes.crear(a, {
        docenteId: s.docenteId, motivoId: s.motivoId!, designacionIds: s.designaciones.map((d) => d.designacionId),
        variantes: s.designaciones.filter((d) => d.varianteId).map((d) => ({ designacionId: d.designacionId, varianteId: d.varianteId! })),
        fechaDesde: formatoISO(fecha), fechaHasta: formatoISO(s.fechaHasta), motivo: `Resto de la licencia anual ${s.numero} interrumpida por ${causa}. Ajuste las fechas al retomarla.`,
      }, tx, { derivada: true });
      await tx.solicitudLicencia.update({ where: { id: resto.id }, data: { solicitudPadreId: s.id } });
      await this.auditoria.registrar(a, 'INTERRUMPIR_ANUAL', 'solicitud', s.id, { fechaHasta: formatoISO(s.fechaHasta) }, { fechaHasta: formatoISO(finUsado), causa: dto.causa, resto: resto.id }, tx);
      return { solicitud: r, resto };
    });
  }

  /** Art. 316: una enfermedad común pasa a largo tratamiento sin agotar los 45 días. */
  async reencuadrar(a: Actor, id: string, dto: ReencuadreDto) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.solicitudLicencia.findFirst({ where: { id, institucionId: a.institucionId }, include: { designaciones: true, motivoNomenclador: true } });
      if (!s) throw new NotFoundException('Solicitud no encontrada');
      if (s.motivoNomenclador?.codigo !== '1.1' || !['EN_REVISION', 'PENDIENTE_DICTAMEN', 'AUTORIZADA'].includes(s.estado))
        throw new ConflictException('Solo se reencuadra una enfermedad común en revisión, con dictamen pendiente o autorizada');
      if (this.solicitudes.esPropia(a, s)) throw new ForbiddenException('No puede reencuadrar una solicitud propia');
      exigirVersion(s, dto.version);
      const largo = await tx.motivoLicencia.findFirst({ where: { codigo: '1.2', activo: true, regimenId: s.motivoNomenclador.regimenId } });
      if (!largo) throw new UnprocessableEntityException('El régimen no tiene el motivo 1.2 (largo tratamiento)');
      await this.solicitudes.cambiarEstado(tx, a, s, 'REENCUADRADA', `Reencuadrada como largo tratamiento (art. 316).${dto.observaciones ? ` ${dto.observaciones}` : ''}`);
      const nueva = await this.solicitudes.crear(a, {
        docenteId: s.docenteId, motivoId: largo.id, designacionIds: s.designaciones.map((d) => d.designacionId), variantes: dto.variantes,
        fechaDesde: formatoISO(s.fechaDesde), fechaHasta: formatoISO(s.fechaHasta), motivo: s.motivo ?? undefined,
      }, tx, { derivada: true });
      await tx.solicitudLicencia.update({ where: { id: nueva.id }, data: { solicitudPadreId: s.id, solicitanteId: s.solicitanteId } });
      await this.auditoria.registrar(a, 'REENCUADRAR', 'solicitud', s.id, null, { nueva: nueva.id }, tx);
      return { solicitud: await tx.solicitudLicencia.findUniqueOrThrow({ where: { id } }), nueva };
    });
  }

  /** Licencia automática 2.11 (ascenso de jerarquía o incompatibilidad por subrogancia) desde la nueva designación. */
  async licenciaAutomatica(a: Actor, designacionNuevaId: string, designacionAfectadaId: string) {
    return this.prisma.$transaction(async (tx) => {
      const vinculada=await tx.designacion.findFirst({where:{id:designacionNuevaId,docente:{institucionId:a.institucionId}},select:{docenteId:true}});
      if(!vinculada) throw new NotFoundException('Designación no encontrada');
      await bloquearDocente(tx,a,vinculada.docenteId);
      const [origen, afectada] = await Promise.all([
        tx.designacion.findFirst({ where: { id: designacionNuevaId, docente: { institucionId: a.institucionId } },include:{periodos:true} }),
        tx.designacion.findFirst({ where: { id: designacionAfectadaId, docente: { institucionId: a.institucionId } } }),
      ]);
      if (!origen || !afectada) throw new NotFoundException('Designación no encontrada');
      const nueva=alCorte(origen,hoy());
      if (!nueva.activa) throw new BadRequestException('La nueva designación no está vigente hoy');
      if (nueva.docenteId !== afectada.docenteId || nueva.id === afectada.id) throw new BadRequestException('Las designaciones deben ser del mismo docente y distintas');
      const motivo = await tx.motivoLicencia.findFirst({ where: { codigo: '2.11', activo: true, regimen: { institucionId: a.institucionId } } });
      if (!motivo) throw new UnprocessableEntityException('El régimen no tiene el motivo 2.11 del nomenclador');
      const hasta = nueva.fechaHasta ?? new Date(Date.UTC(nueva.fechaDesde.getUTCFullYear(), 11, 31));
      return this.solicitudes.crearDirecta(tx, a, {
        docenteId: nueva.docenteId, motivoId: motivo.id, designacionIds: [afectada.id], desde: nueva.fechaDesde, hasta, origen: 'AUTOMATICA',
        comentario: `Generada desde la designación ${nueva.resolucion ? `(${nueva.resolucion}) ` : ''}del ${formatoISO(nueva.fechaDesde)} (arts. 319, 333 e y 342 e).`,
      });
    });
  }

  /** Sanciones y movimientos provisorios: los registra RR.HH. con su instrumento legal; no consumen topes. */
  async registrarNovedad(a: Actor, dto: NovedadRrhhDto) {
    return this.prisma.$transaction(async (tx) => {
      const motivo = await tx.motivoLicencia.findFirst({ where: { id: dto.motivoId, regimen: { institucionId: a.institucionId } } });
      if (!motivo) throw new NotFoundException('Motivo inexistente');
      if (motivo.agrupacion < 4) throw new BadRequestException('Las licencias y permisos se piden como solicitud');
      const s = await this.solicitudes.crearDirecta(tx, a, {
        docenteId: dto.docenteId, motivoId: dto.motivoId, designacionIds: dto.designacionIds, variantes: dto.variantes,
        desde: parseFecha(dto.fechaDesde), hasta: parseFecha(dto.fechaHasta), origen: 'NOVEDAD_RRHH', motivo: dto.observaciones,
        comentario: `Novedad de RR.HH. registrada con ${dto.instrumentoNumero} (${dto.instrumentoEmisor}).`,
      });
      await tx.instrumentoLegal.create({
        data: {
          institucionId: a.institucionId, solicitudId: s.id, tipo: 'RESOLUCION', numero: dto.instrumentoNumero, fecha: parseFecha(dto.instrumentoFecha),
          emisor: dto.instrumentoEmisor, favorable: true, registradoPorId: a.usuarioId,
        },
      });
      return s;
    });
  }

  /** ¿El actor puede registrar instrumentos? (Secretaría o quien interviene en el circuito.) */
  static puedeRegistrar(a: Actor) {
    return tienePermiso(a, P.LICENCIAS_REVISAR) || tienePermiso(a, P.AUTORIZACIONES_DECIDIR);
  }
}
