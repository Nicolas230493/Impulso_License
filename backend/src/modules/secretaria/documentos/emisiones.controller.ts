import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, BadRequestException } from '@nestjs/common';
import { Response } from 'express';
import { Actor, ActorActual } from '../../../common/actor';
import { RequierePermisos } from '../../../common/decoradores';
import { P } from '../../../common/permisos';
import { ExponeEntidad } from '../../../common/sensitive/sensitive.module';
import { AcreditacionService } from './acreditacion.service';
import { EmisionesService } from './emisiones.service';
import { AnulacionDto, PrepararRevisionDto, DecisionDocumentalDto, EmisionConstanciaDto, EmisionILDto } from './emisiones.dto';

const planillaIL = (p: string) => {
  const k = p.toUpperCase().replace('-0', '').replace('-', '');
  if (k !== 'IL1' && k !== 'IL2') throw new BadRequestException('Planilla inexistente: use il1 o il2');
  return k as 'IL1' | 'IL2';
};
const entero = (v?: string) => (v == null || v === '' ? undefined : Number.isInteger(Number(v)) ? Number(v) : (() => { throw new BadRequestException('Filtro numérico inválido'); })());

/** SPEC-004 · Emisiones oficiales con folio, historial, descarga verificada, rectificación, anulación y catálogo IL. */
@Controller('secretaria')
@ExponeEntidad('solicitud')
export class EmisionesController {
  constructor(private emisiones: EmisionesService, private acreditacion: AcreditacionService) {}

  @Get('emisiones')
  listar(@ActorActual() a: Actor, @Query('tipo') tipo?: string, @Query('anio') anio?: string, @Query('mes') mes?: string,
    @Query('docenteId', new ParseUUIDPipe({ optional: true })) docenteId?: string) {
    return this.emisiones.listar(a, { tipo, anio: entero(anio), mes: entero(mes), docenteId });
  }

  @Post('emisiones/il/:planilla') @RequierePermisos(P.DOCUMENTOS_EMITIR)
  emitirIL(@ActorActual() a: Actor, @Param('planilla') planilla: string, @Body() dto: EmisionILDto) {
    return this.emisiones.emitirIL(a, planillaIL(planilla), dto.anio, dto.mes, dto);
  }

  @Post('emisiones/constancia/:docenteId') @RequierePermisos(P.DOCUMENTOS_EMITIR)
  emitirConstancia(@ActorActual() a: Actor, @Param('docenteId', ParseUUIDPipe) docenteId: string, @Body() dto: EmisionConstanciaDto) {
    return this.emisiones.emitirConstancia(a, docenteId, dto.fecha, dto.corte, dto);
  }

  @Get('emisiones/:id') detalle(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.emisiones.detalle(a, id); }

  @Get('emisiones/:id/archivo')
  async descargar(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { nombre, buffer, sha256 } = await this.emisiones.descargar(a, id);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Documento-Sha256': sha256 });
    res.send(buffer);
  }

  @Post('emisiones/:id/reintentar') @HttpCode(200) @RequierePermisos(P.DOCUMENTOS_EMITIR)
  reintentar(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.emisiones.reintentar(a, id); }

  @Post('emisiones/:id/anular') @HttpCode(200) @RequierePermisos(P.DOCUMENTOS_EMITIR)
  anular(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnulacionDto) { return this.emisiones.anular(a, id, dto.motivo); }

  @Get('catalogo-il') catalogo(@ActorActual() a: Actor, @Query('planilla') planilla?: string) { return this.emisiones.catalogo(a, planilla); }

  @Get('acreditaciones')
  historial(@ActorActual() a: Actor, @Query('tipo') tipo?: string) { return this.acreditacion.historial(a, tipo); }

  @Get('acreditaciones/contexto/:tipo') @RequierePermisos(P.DOCUMENTOS_PREPARAR)
  contexto(@ActorActual() a: Actor, @Param('tipo') tipo: PrepararRevisionDto['tipo']) {
    return this.acreditacion.contexto(a, tipo);
  }

  @Post('acreditaciones') @RequierePermisos(P.DOCUMENTOS_PREPARAR)
  preparar(@ActorActual() a: Actor, @Body() dto: PrepararRevisionDto) { return this.acreditacion.preparar(a, dto); }

  @Post('acreditaciones/:id/decisiones')
  decidir(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDocumentalDto) {
    return this.acreditacion.decidir(a, id, dto);
  }

  @Get('documentos/constancia/:id/control') @RequierePermisos(P.DOCUMENTOS_EMITIR)
  control(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Query('corte') corte?: string) {
    return this.emisiones.controlConstancia(a, id, corte);
  }
}
