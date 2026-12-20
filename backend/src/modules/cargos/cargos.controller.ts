import { ConciliacionService, DecisionHistoria } from './conciliacion.service';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { CargosService } from './cargos.service';
import { EdicionDto, ExcepcionDto, BajaDesignacionDto, LicenciaAutomaticaDto, CargoDto, CursoDto, DesignacionDto, EspacioDto, PeriodoDesignacionDto } from './cargos.dto';
import { Actor, ActorActual } from '../../common/actor';
import { RequierePermisos } from '../../common/decoradores';
import { CircuitoService } from '../licencias/circuito.service';
import { ExponeEntidad } from '../../common/sensitive/sensitive.module';
import { P } from '../../common/permisos';

@Controller()
@ExponeEntidad('solicitud')
export class CargosController {
  constructor(private svc: CargosService, private circuito: CircuitoService, private casos: ConciliacionService) {}

  @Get('conciliacion') @RequierePermisos(P.DOCENTES_GESTIONAR)
  bandeja(@ActorActual() a: Actor,@Query('estado') estado?:string,@Query('clase') clase?:string,@Query('pagina') pagina?:string) {
    return this.casos.listar(a,estado,clase,pagina?Number(pagina):1);
  }
  @Get('conciliacion/diagnostico') @RequierePermisos(P.DOCENTES_GESTIONAR)
  diagnostico(@ActorActual() a:Actor,@Query('cursor',new ParseUUIDPipe({optional:true})) cursor?:string) {
    return this.casos.diagnostico(a,false,cursor);
  }
  @Post('conciliacion/diagnostico') @RequierePermisos(P.DOCENTES_GESTIONAR)
  detectar(@ActorActual() a:Actor,@Query('cursor',new ParseUUIDPipe({optional:true})) cursor?:string) {
    return this.casos.diagnostico(a,true,cursor);
  }
  @Post('conciliacion/:id/decision') @RequierePermisos(P.DOCENTES_GESTIONAR)
  decidir(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() dto:DecisionHistoria) {
    return this.casos.decidir(a,id,dto);
  }

  @Get('cargos') cargos(@ActorActual() a: Actor) { return this.svc.listarCargos(a); }
  @Post('cargos') @RequierePermisos(P.CARGOS_GESTIONAR)
  crearCargo(@ActorActual() a: Actor, @Body() dto: CargoDto) { return this.svc.guardarCargo(a, dto); }
  @Put('cargos/:id') @RequierePermisos(P.CARGOS_GESTIONAR)
  editarCargo(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CargoDto) { return this.svc.guardarCargo(a, dto, id); }

  @Get('cursos') cursos(@ActorActual() a: Actor, @Query('ciclo') ciclo?: string) { return this.svc.listarCursos(a, ciclo ? Number(ciclo) : undefined); }
  @Post('cursos') @RequierePermisos(P.CARGOS_GESTIONAR)
  crearCurso(@ActorActual() a: Actor, @Body() dto: CursoDto) { return this.svc.guardarCurso(a, dto); }
  @Put('cursos/:id') @RequierePermisos(P.CARGOS_GESTIONAR)
  editarCurso(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CursoDto) { return this.svc.guardarCurso(a, dto, id); }

  @Get('espacios-curriculares') espacios(@ActorActual() a: Actor) { return this.svc.listarEspacios(a); }
  @Post('espacios-curriculares') @RequierePermisos(P.CARGOS_GESTIONAR)
  crearEspacio(@ActorActual() a: Actor, @Body() dto: EspacioDto) { return this.svc.guardarEspacio(a, dto); }
  @Put('espacios-curriculares/:id') @RequierePermisos(P.CARGOS_GESTIONAR)
  editarEspacio(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EspacioDto) { return this.svc.guardarEspacio(a, dto, id); }

  @Get('designaciones')
  @RequierePermisos(P.DOCENTES_VER, P.REEMPLAZOS_GESTIONAR, P.ASISTENCIA_REGISTRAR, P.LICENCIAS_CARGAR)
  designaciones(@ActorActual() a: Actor, @Query('docenteId', new ParseUUIDPipe({optional:true})) docenteId?: string, @Query('activas') activas?: string, @Query('corte') corte?: string) {
    return this.svc.listarDesignaciones(a, docenteId, activas === 'true',corte);
  }
  @Post('designaciones') @RequierePermisos(P.CARGOS_GESTIONAR)
  crearDesignacion(@ActorActual() a: Actor, @Body() dto: DesignacionDto) { return this.svc.crearDesignacion(a, dto); }
  @Post('designaciones/:id/horarios') @RequierePermisos(P.CARGOS_GESTIONAR)
  horario(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() dto:EdicionDto){
    return this.svc.horario(a,id,dto);
  }
  @Put('designaciones/:id') @RequierePermisos(P.CARGOS_GESTIONAR)
  editarDesignacion(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DesignacionDto) {
    return this.svc.actualizarDesignacion(a, id, dto);
  }
  @Post('designaciones/:id/baja') @RequierePermisos(P.CARGOS_GESTIONAR)
  baja(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BajaDesignacionDto) {
    return this.svc.darDeBaja(a, id, dto.fechaHasta, dto.motivoCese);
  }
  /** Licencia automática 2.11 sobre otra designación del docente (arts. 319, 333 e y 342 e). */
  @Post('designaciones/:id/licencia-automatica') @RequierePermisos(P.CARGOS_GESTIONAR)
  licenciaAutomatica(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LicenciaAutomaticaDto) {
    return this.circuito.licenciaAutomatica(a, id, dto.designacionAfectadaId);
  }

  /** Períodos de servicio de la designación (constancia de servicios: altas y bajas con sus disposiciones). */
  @Post('designaciones/:id/periodos') @RequierePermisos(P.CARGOS_GESTIONAR)
  agregarPeriodo(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PeriodoDesignacionDto) { return this.svc.agregarPeriodo(a, id, dto); }
  @Put('designaciones/:id/periodos/:periodoId') @RequierePermisos(P.CARGOS_GESTIONAR)
  rectificar(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Param('periodoId',ParseUUIDPipe) periodo:string,@Body() dto:PeriodoDesignacionDto){
    return this.svc.agregarPeriodo(a,id,dto,periodo);
  }
  @Get('designaciones/carga/:id') @RequierePermisos(P.DOCENTES_VER,P.CARGOS_GESTIONAR)
  carga(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Query('desde') desde:string,@Query('hasta') hasta?:string){
    return this.svc.cargaDocente(a,id,desde,hasta);
  }
  @Post('designaciones/excepciones/:id') @RequierePermisos(P.CARGOS_GESTIONAR,P.CARGA_EXCEPCION)
  excepcion(@ActorActual() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ExcepcionDto){
    return this.svc.excepcion(a,id,dto);
  }
  @Delete('designaciones/:id/periodos/:periodoId') @HttpCode(204) @RequierePermisos(P.CARGOS_GESTIONAR)
  eliminarPeriodo(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Param('periodoId', ParseUUIDPipe) periodoId: string) {
    return this.svc.eliminarPeriodo(a, id, periodoId);
  }
}
