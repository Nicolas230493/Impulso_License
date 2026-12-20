import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UploadedFile, UploadedFiles } from '@nestjs/common';
import { Response } from 'express';
import { Actor, ActorActual } from '../../common/actor';
import { RequierePermisos } from '../../common/decoradores';
import { P } from '../../common/permisos';
import { ExponeEntidad } from '../../common/sensitive/sensitive.module';
import { hoy } from '../../common/fechas';
import { SubirArchivo, SubirArchivos } from '../archivos/upload';
import { ArchivoSubido } from '../archivos/archivos.service';
import { EstructuraService } from './estructura.service';
import { ImportacionService } from './importacion/importacion.service';
import { DocumentosService, ADJUNTOS_ELEVACION } from './documentos/documentos.service';
import { ActasService } from './actas.service';
import {
  AplicacionImportacionDto, CalendarioEscolarDto, CarreraDto, CompensacionImportacionDto, ConstanciaServiciosDto, CorreccionItemDto, DiaNoLaborableDto, EnvioActaDto, GenerarActasDto, InformeDocenteDto, NotaElevacionDto, SedeDto,
} from './secretaria.dto';

const MIME = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

function enviar(res: Response, { nombre, buffer }: { nombre: string; buffer: Buffer }) {
  const tipo = nombre.endsWith('.xlsx') ? MIME.xlsx : MIME.pdf;
  res.set({ 'Content-Type': tipo, 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "sandbox; default-src 'none'" });
  res.send(buffer);
}

const mesActual = () => ({ anio: hoy().getUTCFullYear(), mes: hoy().getUTCMonth() + 1 });
const planillaIL = (p: string) => {
  const k = p.toUpperCase().replace('-0', '').replace('-', '');
  if (k !== 'IL1' && k !== 'IL2') throw new BadRequestException('Planilla inexistente: use il1 o il2');
  return k as 'IL1' | 'IL2';
};

/**
 * Adecuación a la documentación de Secretaría: estructura del IES, importación inicial, documentos oficiales,
 * actas de inasistencia y tablero del trámite. Los documentos leen solicitudes: el controlador está marcado.
 */
@Controller('secretaria')
@ExponeEntidad('solicitud')
export class SecretariaController {
  constructor(private estructura: EstructuraService, private importacion: ImportacionService, private documentos: DocumentosService, private actas: ActasService) {}

  // ── Estructura ──
  @Get('sedes') sedes(@ActorActual() a: Actor) { return this.estructura.listarSedes(a); }
  @Post('sedes') @RequierePermisos(P.CARGOS_GESTIONAR) crearSede(@ActorActual() a: Actor, @Body() dto: SedeDto) { return this.estructura.guardarSede(a, dto); }
  @Put('sedes/:id') @RequierePermisos(P.CARGOS_GESTIONAR)
  editarSede(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SedeDto) { return this.estructura.guardarSede(a, dto, id); }

  @Get('carreras') carreras(@ActorActual() a: Actor) { return this.estructura.listarCarreras(a); }
  @Post('carreras') @RequierePermisos(P.CARGOS_GESTIONAR) crearCarrera(@ActorActual() a: Actor, @Body() dto: CarreraDto) { return this.estructura.guardarCarrera(a, dto); }
  @Put('carreras/:id') @RequierePermisos(P.CARGOS_GESTIONAR)
  editarCarrera(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CarreraDto) { return this.estructura.guardarCarrera(a, dto, id); }

  @Get('calendario') calendario(@ActorActual() a: Actor, @Query('anio') anio?: string) { return this.estructura.calendario(a, Number(anio) || mesActual().anio); }
  @Put('calendario') @RequierePermisos(P.INSTITUCION_GESTIONAR)
  guardarCalendario(@ActorActual() a: Actor, @Body() dto: CalendarioEscolarDto) { return this.estructura.guardarCalendario(a, dto); }
  @Post('no-laborables') @RequierePermisos(P.INSTITUCION_GESTIONAR)
  noLaborable(@ActorActual() a: Actor, @Body() dto: DiaNoLaborableDto) { return this.estructura.agregarNoLaborable(a, dto); }

  @Get('siglas') siglas(@ActorActual() a: Actor) { return this.estructura.siglas(a); }

  @Get('tablero') @RequierePermisos(P.LICENCIAS_REVISAR, P.LICENCIAS_VER_TODAS)
  tablero(@ActorActual() a: Actor) { return this.estructura.tablero(a); }

  // ── Importación inicial ──
  @Get('importaciones') @RequierePermisos(P.DOCENTES_GESTIONAR)
  importaciones(@ActorActual() a: Actor) { return this.importacion.listar(a); }
  @Get('importaciones/mapeos') @RequierePermisos(P.DOCENTES_GESTIONAR)
  mapeos() { return this.importacion.mapeos(); }
  @Get('importaciones/aplicaciones/:aid/cambios') @RequierePermisos(P.DOCENTES_GESTIONAR)
  cambiosImportacion(@ActorActual() a: Actor, @Param('aid', ParseUUIDPipe) aid: string, @Query('pagina') pagina?: string,
    @Query('operacion') operacion?: string, @Query('entidad') entidad?: string) {
    return this.importacion.cambios(a, aid, { pagina: Number(pagina) || 1, operacion, entidad });
  }
  @Get('importaciones/aplicaciones/:aid/compensacion') @RequierePermisos(P.IMPORTACION_COMPENSAR)
  compensacionPrevia(@ActorActual() a: Actor, @Param('aid', ParseUUIDPipe) aid: string) { return this.importacion.compensacionPrevia(a, aid); }
  @Post('importaciones/aplicaciones/:aid/compensar') @HttpCode(200) @RequierePermisos(P.IMPORTACION_COMPENSAR)
  compensar(@ActorActual() a: Actor, @Param('aid', ParseUUIDPipe) aid: string, @Body() dto: CompensacionImportacionDto) { return this.importacion.compensar(a, aid, dto); }
  @Get('importaciones/:id') @RequierePermisos(P.DOCENTES_GESTIONAR)
  importacionDetalle(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.importacion.obtener(a, id); }
  @Post('importaciones/planilla-mensual') @HttpCode(200) @RequierePermisos(P.DOCENTES_GESTIONAR) @SubirArchivo()
  importarPlanilla(@ActorActual() a: Actor, @UploadedFile() file?: ArchivoSubido) { return this.importacion.analizarPlanilla(a, file); }
  @Post('importaciones/constancias') @HttpCode(200) @RequierePermisos(P.DOCENTES_GESTIONAR) @SubirArchivos()
  importarConstancias(@ActorActual() a: Actor, @UploadedFiles() files?: ArchivoSubido[]) { return this.importacion.analizarConstancias(a, files); }
  @Patch('importaciones/:id/items/:itemId') @RequierePermisos(P.DOCENTES_GESTIONAR)
  corregirItem(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Body() dto: CorreccionItemDto) {
    return this.importacion.corregir(a, id, itemId, dto);
  }
  @Get('importaciones/:id/plan') @RequierePermisos(P.DOCENTES_GESTIONAR)
  planImportacion(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.importacion.plan(a, id); }
  @Get('importaciones/:id/aplicaciones') @RequierePermisos(P.DOCENTES_GESTIONAR)
  aplicacionesImportacion(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.importacion.aplicaciones(a, id); }
  @Get('importaciones/:id/errores') @RequierePermisos(P.DOCENTES_GESTIONAR)
  async erroresImportacion(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response, @Query('estado') estado?: string) {
    enviar(res, await this.importacion.erroresExcel(a, id, estado));
  }
  @Post('importaciones/:id/aplicar') @HttpCode(200) @RequierePermisos(P.IMPORTACION_APLICAR)
  aplicar(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AplicacionImportacionDto) { return this.importacion.aplicar(a, id, dto); }
  @Post('importaciones/:id/descartar') @HttpCode(200) @RequierePermisos(P.DOCENTES_GESTIONAR)
  descartar(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.importacion.descartarLote(a, id); }

  // ── Documentos ──
  @Get('documentos/il/:planilla') @RequierePermisos(P.REPORTES_VER)
  il(@ActorActual() a: Actor, @Param('planilla') planilla: string, @Query('anio') anio?: string, @Query('mes') mes?: string) {
    return this.documentos.il(a, planillaIL(planilla), Number(anio ?? mesActual().anio), Number(mes ?? mesActual().mes));
  }
  @Get('documentos/il/:planilla/pdf') @RequierePermisos(P.REPORTES_VER)
  async ilPdf(@ActorActual() a: Actor, @Param('planilla') planilla: string, @Res() res: Response, @Query('anio') anio?: string, @Query('mes') mes?: string) {
    enviar(res, await this.documentos.ilPdf(a, planillaIL(planilla), Number(anio ?? mesActual().anio), Number(mes ?? mesActual().mes)));
  }
  @Get('documentos/planilla-mensual/tramos') @RequierePermisos(P.REPORTES_VER)
  tramos(@ActorActual() a:Actor,@Query('anio') anio:string,@Query('mes') mes:string,@Query('pagina') pagina='1'){
    return this.documentos.tramosMensuales(a,Number(anio),Number(mes),Number(pagina));
  }
  @Get('documentos/planilla-mensual') @RequierePermisos(P.REPORTES_VER)
  async planillaMensual(@ActorActual() a: Actor, @Res() res: Response, @Query('anio') anio?: string, @Query('mes') mes?: string) {
    enviar(res, await this.documentos.planillaMensual(a, Number(anio) || mesActual().anio, Number(mes) || mesActual().mes));
  }
  @Get('documentos/docentes/:id/planilla-personal')
  async planillaPersonal(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response, @Query('anio') anio?: string) {
    enviar(res, await this.documentos.planillaPersonal(a, id, Number(anio) || mesActual().anio));
  }
  @Get('documentos/docentes/:id/constancias')
  comparar(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Query('corte') corte:string,@Query('pagina') pagina='1'){
    return this.documentos.compararConstancias(a,id,corte,Number(pagina));
  }
  @Post('documentos/docentes/:id/constancia') @HttpCode(200)
  async constancia(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConstanciaServiciosDto, @Res() res: Response) {
    enviar(res, await this.documentos.constancia(a, id, dto));
  }
  @Post('documentos/docentes/:id/informe-licencias') @HttpCode(200) @RequierePermisos(P.LICENCIAS_VER_TODAS)
  async informeDocente(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: InformeDocenteDto, @Res() res: Response) {
    enviar(res, await this.documentos.informeDocente(a, id, dto));
  }
  @Get('documentos/adjuntos-elevacion') adjuntosElevacion() { return ADJUNTOS_ELEVACION; }
  @Post('documentos/solicitudes/:id/nota-elevacion') @HttpCode(200) @RequierePermisos(P.LICENCIAS_REVISAR)
  async notaElevacion(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NotaElevacionDto, @Res() res: Response) {
    enviar(res, await this.documentos.notaElevacion(a, id, dto));
  }

  // ── Actas de inasistencia ──
  @Get('actas') @RequierePermisos(P.ASISTENCIA_VER, P.ASISTENCIA_REGISTRAR)
  listarActas(@ActorActual() a: Actor, @Query('pendientes') pendientes?: string) { return this.actas.listar(a, pendientes === 'true'); }
  @Post('actas/generar') @HttpCode(200) @RequierePermisos(P.ASISTENCIA_REGISTRAR)
  generarActas(@ActorActual() a: Actor, @Body() dto: GenerarActasDto) { return this.actas.generarPara(a, undefined, dto.plazoDias); }
  @Post('actas/:id/envio') @HttpCode(200) @RequierePermisos(P.ASISTENCIA_REGISTRAR)
  envioActa(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EnvioActaDto) { return this.actas.registrarEnvio(a, id, dto); }
  @Get('actas/:id/pdf') @RequierePermisos(P.ASISTENCIA_VER, P.ASISTENCIA_REGISTRAR)
  async actaPdf(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) { enviar(res, await this.actas.pdf(a, id)); }
}
