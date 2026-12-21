# Permisos por ruta (generado por `node backend/test/rutas006.cjs --md` desde los controladores compilados, 20/12/2026)

«autenticado» = sin permiso declarado; el servicio valida titularidad, permiso interno o ámbito (probado en `seguridad006`).

| Método | Ruta | Acceso | Handler |
|---|---|---|---|
| GET | `/api/archivos/:id` | autenticado (control en el servicio) | ArchivosController.descargar |
| GET | `/api/asistencias` | asistencia.ver ∨ asistencia.registrar | AsistenciasController.planilla |
| POST | `/api/asistencias` | asistencia.registrar | AsistenciasController.registrar |
| GET | `/api/asistencias/:id/historial` | asistencia.ver ∨ asistencia.registrar | AsistenciasController.historial |
| POST | `/api/asistencias/:id/rectificar` | asistencia.rectificar | AsistenciasController.rectificar |
| GET | `/api/asistencias/conflictos` | asistencia.ver ∨ asistencia.registrar | AsistenciasController.conflictos |
| POST | `/api/asistencias/lote` | asistencia.registrar | AsistenciasController.lote |
| GET | `/api/asistencias/obligaciones` | asistencia.ver ∨ asistencia.registrar | AsistenciasController.obligaciones |
| GET | `/api/asistencias/resumen` | asistencia.ver ∨ asistencia.registrar | AsistenciasController.resumen |
| GET | `/api/auditoria` | auditoria.ver | AuditoriaController.listar |
| POST | `/api/auth/2fa/activar` | autenticado (control en el servicio) | AuthController.activarTotp |
| POST | `/api/auth/2fa/desactivar` | autenticado (control en el servicio) | AuthController.desactivarTotp |
| POST | `/api/auth/2fa/iniciar` | autenticado (control en el servicio) | AuthController.iniciarTotp |
| POST | `/api/auth/cambiar-password` | autenticado (control en el servicio) | AuthController.cambiarPassword |
| POST | `/api/auth/login` | **PÚBLICA** | AuthController.login |
| POST | `/api/auth/login/2fa` | **PÚBLICA** | AuthController.loginSegundoFactor |
| POST | `/api/auth/logout` | **PÚBLICA** | AuthController.logout |
| POST | `/api/auth/logout-global` | autenticado (control en el servicio) | AuthController.logoutGlobal |
| GET | `/api/auth/me` | autenticado (control en el servicio) | AuthController.me |
| POST | `/api/auth/refresh` | **PÚBLICA** | AuthController.refresh |
| GET | `/api/autorizaciones/bandeja` | licencias.revisar ∨ autorizaciones.decidir | AutorizacionesController.bandeja |
| GET | `/api/calendario` | institucion.gestionar ∨ asistencia.ver ∨ asistencia.registrar | AsistenciasController.calendario |
| POST | `/api/calendario` | institucion.gestionar | AsistenciasController.alta |
| PATCH | `/api/calendario/:id` | institucion.gestionar | AsistenciasController.modificar |
| POST | `/api/calendario/impacto` | institucion.gestionar | AsistenciasController.impacto |
| GET | `/api/cargos` | autenticado (control en el servicio) | CargosController.cargos |
| POST | `/api/cargos` | cargos.gestionar | CargosController.crearCargo |
| PUT | `/api/cargos/:id` | cargos.gestionar | CargosController.editarCargo |
| GET | `/api/cierres` | cierres.ver ∨ cierres.cerrar ∨ cierres.reabrir | CierresController.listar |
| GET | `/api/cierres/:id` | cierres.ver ∨ cierres.cerrar ∨ cierres.reabrir | CierresController.detalle |
| POST | `/api/cierres/:id/reabrir` | cierres.reabrir | CierresController.reabrir |
| POST | `/api/cierres/:id/recerrar` | cierres.cerrar | CierresController.recerrar |
| GET | `/api/cierres/:id/revisiones/:revision/diferencias` | cierres.ver ∨ cierres.cerrar ∨ cierres.reabrir | CierresController.diferencias |
| POST | `/api/cierres/cerrar` | cierres.cerrar | CierresController.cerrar |
| POST | `/api/cierres/preflight` | cierres.ver ∨ cierres.cerrar | CierresController.preflight |
| GET | `/api/circuitos` | circuitos.gestionar ∨ catalogo.gestionar | AutorizacionesController.circuitos |
| POST | `/api/circuitos` | circuitos.gestionar | AutorizacionesController.crear |
| PUT | `/api/circuitos/:id` | circuitos.gestionar | AutorizacionesController.editar |
| GET | `/api/conciliacion` | docentes.gestionar | CargosController.bandeja |
| POST | `/api/conciliacion/:id/decision` | docentes.gestionar | CargosController.decidir |
| GET | `/api/conciliacion/diagnostico` | docentes.gestionar | CargosController.diagnostico |
| POST | `/api/conciliacion/diagnostico` | docentes.gestionar | CargosController.detectar |
| GET | `/api/cursos` | autenticado (control en el servicio) | CargosController.cursos |
| POST | `/api/cursos` | cargos.gestionar | CargosController.crearCurso |
| PUT | `/api/cursos/:id` | cargos.gestionar | CargosController.editarCurso |
| GET | `/api/designaciones` | docentes.ver ∨ reemplazos.gestionar ∨ asistencia.registrar ∨ licencias.cargar | CargosController.designaciones |
| POST | `/api/designaciones` | cargos.gestionar | CargosController.crearDesignacion |
| PUT | `/api/designaciones/:id` | cargos.gestionar | CargosController.editarDesignacion |
| POST | `/api/designaciones/:id/baja` | cargos.gestionar | CargosController.baja |
| POST | `/api/designaciones/:id/horarios` | cargos.gestionar | CargosController.horario |
| POST | `/api/designaciones/:id/licencia-automatica` | cargos.gestionar | CargosController.licenciaAutomatica |
| POST | `/api/designaciones/:id/periodos` | cargos.gestionar | CargosController.agregarPeriodo |
| DELETE | `/api/designaciones/:id/periodos/:periodoId` | cargos.gestionar | CargosController.eliminarPeriodo |
| PUT | `/api/designaciones/:id/periodos/:periodoId` | cargos.gestionar | CargosController.rectificar |
| GET | `/api/designaciones/carga/:id` | docentes.ver ∨ cargos.gestionar | CargosController.carga |
| POST | `/api/designaciones/excepciones/:id` | cargos.gestionar ∨ carga.excepcion | CargosController.excepcion |
| GET | `/api/docentes` | docentes.ver ∨ licencias.cargar ∨ reemplazos.gestionar ∨ asistencia.registrar | DocentesController.listar |
| POST | `/api/docentes` | docentes.gestionar | DocentesController.crear |
| GET | `/api/docentes/:id` | autenticado (control en el servicio) | DocentesController.obtener |
| PATCH | `/api/docentes/:id` | docentes.gestionar | DocentesController.actualizar |
| POST | `/api/docentes/:id/documentos` | autenticado (control en el servicio) | DocentesController.agregarDocumento |
| DELETE | `/api/docentes/:id/documentos/:docId` | docentes.gestionar | DocentesController.eliminarDocumento |
| PATCH | `/api/docentes/:id/documentos/:docId/confidencial` | datos_sensibles.ver | DocentesController.cambiarConfidencialidad |
| GET | `/api/docentes/:id/licencias` | autenticado (control en el servicio) | DocentesController.licencias |
| GET | `/api/docentes/yo` | autenticado (control en el servicio) | DocentesController.yo |
| GET | `/api/espacios-curriculares` | autenticado (control en el servicio) | CargosController.espacios |
| POST | `/api/espacios-curriculares` | cargos.gestionar | CargosController.crearEspacio |
| PUT | `/api/espacios-curriculares/:id` | cargos.gestionar | CargosController.editarEspacio |
| GET | `/api/institucion` | autenticado (control en el servicio) | InstitucionesController.actual |
| PATCH | `/api/institucion` | institucion.gestionar | InstitucionesController.actualizar |
| GET | `/api/institucion/feriados` | autenticado (control en el servicio) | InstitucionesController.feriados |
| POST | `/api/institucion/feriados` | institucion.gestionar | InstitucionesController.crearFeriado |
| DELETE | `/api/institucion/feriados/:id` | institucion.gestionar | InstitucionesController.borrarFeriado |
| GET | `/api/nomenclador` | autenticado (control en el servicio) | NomencladorController.listar |
| POST | `/api/nomenclador/importar` | nomenclador.gestionar | NomencladorController.importar |
| POST | `/api/nomenclador/importar/vista-previa` | nomenclador.gestionar | NomencladorController.vistaPrevia |
| GET | `/api/nomenclador/saldos/:docenteId` | autenticado (control en el servicio) | NomencladorController.saldos |
| GET | `/api/nomenclador/saldos/:docenteId/movimientos` | autenticado (control en el servicio) | NomencladorController.movimientos |
| POST | `/api/nomenclador/simular` | autenticado (control en el servicio) | NomencladorController.simular |
| GET | `/api/nomenclador/variantes/:id/reglas` | nomenclador.gestionar ∨ catalogo.gestionar | NomencladorController.reglasDeVariante |
| POST | `/api/nomenclador/variantes/:id/reglas` | nomenclador.gestionar | NomencladorController.nuevaRegla |
| GET | `/api/notificaciones` | autenticado (control en el servicio) | NotificacionesController.listar |
| POST | `/api/notificaciones/:id/leida` | autenticado (control en el servicio) | NotificacionesController.marcar |
| GET | `/api/notificaciones/contador` | autenticado (control en el servicio) | NotificacionesController.contador |
| POST | `/api/notificaciones/leidas` | autenticado (control en el servicio) | NotificacionesController.marcarTodas |
| GET | `/api/novedades` | asistencia.ver ∨ asistencia.registrar | AsistenciasController.novedades |
| POST | `/api/novedades` | asistencia.registrar | AsistenciasController.crearNovedad |
| GET | `/api/permisos` | usuarios.gestionar ∨ roles.gestionar | UsuariosController.permisos |
| GET | `/api/reemplazos` | reemplazos.ver ∨ reemplazos.gestionar | ReemplazosController.listar |
| POST | `/api/reemplazos` | reemplazos.gestionar | ReemplazosController.crear |
| GET | `/api/reemplazos/:id` | reemplazos.ver ∨ reemplazos.gestionar | ReemplazosController.obtener |
| POST | `/api/reemplazos/:id/estado` | reemplazos.gestionar | ReemplazosController.estado |
| GET | `/api/regimenes` | autenticado (control en el servicio) | CatalogoController.regimenes |
| POST | `/api/regimenes` | catalogo.gestionar | CatalogoController.crearRegimen |
| PUT | `/api/regimenes/:id` | catalogo.gestionar | CatalogoController.editarRegimen |
| GET | `/api/reportes/calendario` | autenticado (control en el servicio) | ReportesController.calendario |
| GET | `/api/reportes/informes` | reportes.ver | ReportesController.informes |
| GET | `/api/reportes/informes/:clave` | reportes.ver | ReportesController.informe |
| GET | `/api/reportes/panel` | autenticado (control en el servicio) | ReportesController.panel |
| GET | `/api/roles` | usuarios.gestionar ∨ roles.gestionar ∨ circuitos.gestionar | UsuariosController.roles |
| POST | `/api/roles` | roles.gestionar | UsuariosController.crearRol |
| PUT | `/api/roles/:id` | roles.gestionar | UsuariosController.actualizarRol |
| GET | `/api/salud/listo` | **PÚBLICA** | SaludController.listo |
| GET | `/api/salud/vivo` | **PÚBLICA** | SaludController.vivo |
| GET | `/api/secretaria/acreditaciones` | autenticado (control en el servicio) | EmisionesController.historial |
| POST | `/api/secretaria/acreditaciones` | documentos.preparar | EmisionesController.preparar |
| POST | `/api/secretaria/acreditaciones/:id/decisiones` | autenticado (control en el servicio) | EmisionesController.decidir |
| GET | `/api/secretaria/acreditaciones/contexto/:tipo` | documentos.preparar | EmisionesController.contexto |
| GET | `/api/secretaria/actas` | asistencia.ver ∨ asistencia.registrar | SecretariaController.listarActas |
| POST | `/api/secretaria/actas/:id/envio` | asistencia.registrar | SecretariaController.envioActa |
| GET | `/api/secretaria/actas/:id/pdf` | asistencia.ver ∨ asistencia.registrar | SecretariaController.actaPdf |
| POST | `/api/secretaria/actas/generar` | asistencia.registrar | SecretariaController.generarActas |
| GET | `/api/secretaria/calendario` | autenticado (control en el servicio) | SecretariaController.calendario |
| PUT | `/api/secretaria/calendario` | institucion.gestionar | SecretariaController.guardarCalendario |
| GET | `/api/secretaria/carreras` | autenticado (control en el servicio) | SecretariaController.carreras |
| POST | `/api/secretaria/carreras` | cargos.gestionar | SecretariaController.crearCarrera |
| PUT | `/api/secretaria/carreras/:id` | cargos.gestionar | SecretariaController.editarCarrera |
| GET | `/api/secretaria/catalogo-il` | autenticado (control en el servicio) | EmisionesController.catalogo |
| GET | `/api/secretaria/documentos/adjuntos-elevacion` | autenticado (control en el servicio) | SecretariaController.adjuntosElevacion |
| GET | `/api/secretaria/documentos/constancia/:id/control` | documentos.emitir | EmisionesController.control |
| POST | `/api/secretaria/documentos/docentes/:id/constancia` | autenticado (control en el servicio) | SecretariaController.constancia |
| GET | `/api/secretaria/documentos/docentes/:id/constancias` | autenticado (control en el servicio) | SecretariaController.comparar |
| POST | `/api/secretaria/documentos/docentes/:id/informe-licencias` | licencias.ver_todas | SecretariaController.informeDocente |
| GET | `/api/secretaria/documentos/docentes/:id/planilla-personal` | autenticado (control en el servicio) | SecretariaController.planillaPersonal |
| GET | `/api/secretaria/documentos/il/:planilla` | reportes.ver | SecretariaController.il |
| GET | `/api/secretaria/documentos/il/:planilla/pdf` | reportes.ver | SecretariaController.ilPdf |
| GET | `/api/secretaria/documentos/planilla-mensual` | reportes.ver | SecretariaController.planillaMensual |
| GET | `/api/secretaria/documentos/planilla-mensual/tramos` | reportes.ver | SecretariaController.tramos |
| POST | `/api/secretaria/documentos/solicitudes/:id/nota-elevacion` | licencias.revisar | SecretariaController.notaElevacion |
| GET | `/api/secretaria/emisiones` | autenticado (control en el servicio) | EmisionesController.listar |
| GET | `/api/secretaria/emisiones/:id` | autenticado (control en el servicio) | EmisionesController.detalle |
| POST | `/api/secretaria/emisiones/:id/anular` | documentos.emitir | EmisionesController.anular |
| GET | `/api/secretaria/emisiones/:id/archivo` | autenticado (control en el servicio) | EmisionesController.descargar |
| POST | `/api/secretaria/emisiones/:id/reintentar` | documentos.emitir | EmisionesController.reintentar |
| POST | `/api/secretaria/emisiones/constancia/:docenteId` | documentos.emitir | EmisionesController.emitirConstancia |
| POST | `/api/secretaria/emisiones/il/:planilla` | documentos.emitir | EmisionesController.emitirIL |
| GET | `/api/secretaria/importaciones` | docentes.gestionar | SecretariaController.importaciones |
| GET | `/api/secretaria/importaciones/:id` | docentes.gestionar | SecretariaController.importacionDetalle |
| GET | `/api/secretaria/importaciones/:id/aplicaciones` | docentes.gestionar | SecretariaController.aplicacionesImportacion |
| POST | `/api/secretaria/importaciones/:id/aplicar` | importacion.aplicar | SecretariaController.aplicar |
| POST | `/api/secretaria/importaciones/:id/descartar` | docentes.gestionar | SecretariaController.descartar |
| GET | `/api/secretaria/importaciones/:id/errores` | docentes.gestionar | SecretariaController.erroresImportacion |
| PATCH | `/api/secretaria/importaciones/:id/items/:itemId` | docentes.gestionar | SecretariaController.corregirItem |
| GET | `/api/secretaria/importaciones/:id/plan` | docentes.gestionar | SecretariaController.planImportacion |
| GET | `/api/secretaria/importaciones/aplicaciones/:aid/cambios` | docentes.gestionar | SecretariaController.cambiosImportacion |
| GET | `/api/secretaria/importaciones/aplicaciones/:aid/compensacion` | importacion.compensar | SecretariaController.compensacionPrevia |
| POST | `/api/secretaria/importaciones/aplicaciones/:aid/compensar` | importacion.compensar | SecretariaController.compensar |
| POST | `/api/secretaria/importaciones/constancias` | docentes.gestionar | SecretariaController.importarConstancias |
| GET | `/api/secretaria/importaciones/mapeos` | docentes.gestionar | SecretariaController.mapeos |
| POST | `/api/secretaria/importaciones/planilla-mensual` | docentes.gestionar | SecretariaController.importarPlanilla |
| POST | `/api/secretaria/no-laborables` | institucion.gestionar | SecretariaController.noLaborable |
| GET | `/api/secretaria/sedes` | autenticado (control en el servicio) | SecretariaController.sedes |
| POST | `/api/secretaria/sedes` | cargos.gestionar | SecretariaController.crearSede |
| PUT | `/api/secretaria/sedes/:id` | cargos.gestionar | SecretariaController.editarSede |
| GET | `/api/secretaria/siglas` | autenticado (control en el servicio) | SecretariaController.siglas |
| GET | `/api/secretaria/tablero` | licencias.revisar ∨ licencias.ver_todas | SecretariaController.tablero |
| GET | `/api/solicitudes` | autenticado (control en el servicio) | SolicitudesController.listar |
| POST | `/api/solicitudes` | licencias.solicitar ∨ licencias.cargar | SolicitudesController.crear |
| GET | `/api/solicitudes/:id` | autenticado (control en el servicio) | SolicitudesController.obtener |
| PATCH | `/api/solicitudes/:id` | autenticado (control en el servicio) | SolicitudesController.actualizar |
| POST | `/api/solicitudes/:id/anular` | autenticado (control en el servicio) | SolicitudesController.anular |
| GET | `/api/solicitudes/:id/conflictos` | autenticado (control en el servicio) | SolicitudesController.conflictos |
| POST | `/api/solicitudes/:id/decision` | autorizaciones.decidir | AutorizacionesController.decidir |
| GET | `/api/solicitudes/:id/disposicion.pdf` | autenticado (control en el servicio) | SolicitudesController.disposicion |
| POST | `/api/solicitudes/:id/documentos` | autenticado (control en el servicio) | SolicitudesController.adjuntar |
| DELETE | `/api/solicitudes/:id/documentos/:docId` | autenticado (control en el servicio) | SolicitudesController.quitar |
| POST | `/api/solicitudes/:id/documentos/:docId/verificar` | licencias.revisar | SolicitudesController.verificar |
| POST | `/api/solicitudes/:id/excepcion` | licencias.excepcion | SolicitudesController.excepcion |
| POST | `/api/solicitudes/:id/instrumentos` | licencias.revisar ∨ autorizaciones.decidir | SolicitudesController.instrumento |
| POST | `/api/solicitudes/:id/interrumpir` | reincorporaciones.registrar ∨ licencias.revisar | SolicitudesController.interrumpir |
| POST | `/api/solicitudes/:id/partir` | autenticado (control en el servicio) | SolicitudesController.partir |
| POST | `/api/solicitudes/:id/presentar` | autenticado (control en el servicio) | SolicitudesController.presentar |
| POST | `/api/solicitudes/:id/reencuadrar` | licencias.revisar | SolicitudesController.reencuadrar |
| POST | `/api/solicitudes/:id/reincorporacion` | reincorporaciones.registrar | SolicitudesController.reincorporar |
| GET | `/api/solicitudes/:id/simulacion` | autenticado (control en el servicio) | SolicitudesController.simulacion |
| POST | `/api/solicitudes/:id/tomar` | licencias.revisar | AutorizacionesController.tomar |
| GET | `/api/solicitudes/:id/tramos` | licencias.ver_todas ∨ licencias.revisar | SolicitudesController.tramos |
| POST | `/api/solicitudes/:id/tramos` | licencias.revisar ∨ licencias.cargar | SolicitudesController.agregarTramo |
| POST | `/api/solicitudes/novedades-rrhh` | docentes.gestionar | SolicitudesController.novedad |
| POST | `/api/tareas/:nombre/ejecutar` | **PÚBLICA** | TareasController.ejecutar |
| GET | `/api/tipos-licencia` | autenticado (control en el servicio) | CatalogoController.tipos |
| POST | `/api/tipos-licencia` | catalogo.gestionar | CatalogoController.crearTipo |
| GET | `/api/tipos-licencia/:id` | autenticado (control en el servicio) | CatalogoController.tipo |
| PUT | `/api/tipos-licencia/:id` | catalogo.gestionar | CatalogoController.editarTipo |
| GET | `/api/usuarios` | usuarios.gestionar | UsuariosController.listar |
| POST | `/api/usuarios` | usuarios.gestionar | UsuariosController.crear |
| PATCH | `/api/usuarios/:id` | usuarios.gestionar | UsuariosController.actualizar |
| POST | `/api/usuarios/:id/reset-password` | usuarios.gestionar | UsuariosController.reset |
