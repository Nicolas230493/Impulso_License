import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { EventoDto, calendario, guardarEvento } from './calendario';
import { ConsultaDto, ConsultaObligacionesDto, ConsultaPlanillaDto, LoteDto, RectificarDto } from './asistencias.dto';
import { Param, ParseUUIDPipe, Patch, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { AsistenciasService } from './asistencias.service';
import { NovedadDto, PlanillaAsistenciaDto } from './asistencias.dto';
import { Actor, ActorActual } from '../../common/actor';
import { RequierePermisos } from '../../common/decoradores';
import { P } from '../../common/permisos';

@Controller()
export class AsistenciasController {
  constructor(private svc: AsistenciasService, private db:PrismaService,private auditoria:AuditoriaService) {}

  @Get('asistencias/obligaciones') @RequierePermisos(P.ASISTENCIA_VER,P.ASISTENCIA_REGISTRAR)
  obligaciones(@ActorActual() a:Actor,@Query() q:ConsultaObligacionesDto){return this.svc.consultar(a,q)}
  @Get('asistencias/resumen') @RequierePermisos(P.ASISTENCIA_VER,P.ASISTENCIA_REGISTRAR)
  resumen(@ActorActual() a:Actor,@Query() q:ConsultaDto){return this.svc.consultar(a,q,'resumen')}
  @Get('asistencias/conflictos') @RequierePermisos(P.ASISTENCIA_VER,P.ASISTENCIA_REGISTRAR)
  conflictos(@ActorActual() a:Actor,@Query() q:ConsultaDto){return this.svc.consultar(a,q,'conflictos')}
  @Get('asistencias/:id/historial') @RequierePermisos(P.ASISTENCIA_VER,P.ASISTENCIA_REGISTRAR)
  historial(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string){return this.svc.historial(a,id)}
  @Post('asistencias/lote') @RequierePermisos(P.ASISTENCIA_REGISTRAR)
  lote(@ActorActual() a:Actor,@Body() dto:LoteDto){return this.svc.lote(a,dto)}
  @Post('asistencias/:id/rectificar') @RequierePermisos(P.ASISTENCIA_RECTIFICAR)
  rectificar(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() dto:RectificarDto){
    return this.svc.rectificar(a,id,dto);
  }

  @Get('calendario') @RequierePermisos(P.INSTITUCION_GESTIONAR,P.ASISTENCIA_VER,P.ASISTENCIA_REGISTRAR)
  calendario(@ActorActual() a:Actor,@Query() q:ConsultaDto){return calendario(this.db,a,q.desde,q.hasta,q.sedeId)}
  @Post('calendario/impacto') @RequierePermisos(P.INSTITUCION_GESTIONAR)
  impacto(@ActorActual() a:Actor,@Body() dto:EventoDto,@Query('id') id?:string){return guardarEvento(this.db,this.auditoria,a,dto,id,true)}
  @Post('calendario') @RequierePermisos(P.INSTITUCION_GESTIONAR)
  alta(@ActorActual() a:Actor,@Body() dto:EventoDto){return guardarEvento(this.db,this.auditoria,a,dto)}
  @Patch('calendario/:id') @RequierePermisos(P.INSTITUCION_GESTIONAR)
  modificar(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() dto:EventoDto){
    return guardarEvento(this.db,this.auditoria,a,dto,id);
  }

  @Get('asistencias') @RequierePermisos(P.ASISTENCIA_VER, P.ASISTENCIA_REGISTRAR)
  planilla(@ActorActual() a: Actor, @Query() q: ConsultaPlanillaDto) { return this.svc.planilla(a, q.fecha, q.pagina); }
  @Post('asistencias') @RequierePermisos(P.ASISTENCIA_REGISTRAR)
  registrar(@ActorActual() a: Actor, @Body() dto: PlanillaAsistenciaDto) { return this.svc.registrar(a, dto); }

  @Get('novedades') @RequierePermisos(P.ASISTENCIA_VER, P.ASISTENCIA_REGISTRAR)
  novedades(@ActorActual() a: Actor, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('docenteId') docenteId?: string) {
    return this.svc.listarNovedades(a, desde, hasta, docenteId);
  }
  @Post('novedades') @RequierePermisos(P.ASISTENCIA_REGISTRAR)
  crearNovedad(@ActorActual() a: Actor, @Body() dto: NovedadDto) { return this.svc.crearNovedad(a, dto); }
}
