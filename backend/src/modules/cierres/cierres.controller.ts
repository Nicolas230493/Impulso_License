import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Actor, ActorActual } from '../../common/actor';
import { RequierePermisos } from '../../common/decoradores';
import { P } from '../../common/permisos';
import { ExponeEntidad } from '../../common/sensitive/sensitive.module';
import { AnioDto, CerrarDto, PeriodoDto, ReabrirDto } from './cierres.dto';
import { CierresService } from './cierres.service';

/** SPEC-003: cierre y reapertura mensual. No hay DELETE ni cambio de estado genérico. */
@Controller('cierres')
@ExponeEntidad('solicitud') // el resumen cita licencias: segunda barrera de la política de datos sensibles
export class CierresController {
  constructor(private svc: CierresService) {}

  @Get() @RequierePermisos(P.CIERRES_VER, P.CIERRES_CERRAR, P.CIERRES_REABRIR)
  listar(@ActorActual() a: Actor, @Query() q: AnioDto) { return this.svc.listar(a, q.anio); }

  @Post('preflight') @HttpCode(200) @RequierePermisos(P.CIERRES_VER, P.CIERRES_CERRAR)
  preflight(@ActorActual() a: Actor, @Body() dto: PeriodoDto) { return this.svc.preflight(a, dto.anio, dto.mes); }

  @Post('cerrar') @RequierePermisos(P.CIERRES_CERRAR)
  cerrar(@ActorActual() a: Actor, @Body() dto: CerrarDto) {
    if (!dto.anio || !dto.mes) throw new BadRequestException('Indique año y mes');
    return this.svc.cerrar(a, dto);
  }

  @Get(':id') @RequierePermisos(P.CIERRES_VER, P.CIERRES_CERRAR, P.CIERRES_REABRIR)
  detalle(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.svc.detalle(a, id); }

  @Get(':id/revisiones/:revision/diferencias') @RequierePermisos(P.CIERRES_VER, P.CIERRES_CERRAR, P.CIERRES_REABRIR)
  diferencias(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Param('revision', ParseIntPipe) revision: number) {
    return this.svc.diferencias(a, id, revision);
  }

  @Post(':id/reabrir') @RequierePermisos(P.CIERRES_REABRIR)
  reabrir(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReabrirDto) { return this.svc.reabrir(a, id, dto); }

  @Post(':id/recerrar') @RequierePermisos(P.CIERRES_CERRAR)
  recerrar(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CerrarDto) { return this.svc.cerrar(a, dto, id); }
}
