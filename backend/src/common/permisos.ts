/**
 * Catálogo de permisos del sistema. Los roles se configuran por institución
 * asignando estos códigos (tabla rol_permisos). El frontend recibe la lista
 * de permisos efectivos del usuario para mostrar u ocultar funciones, pero
 * la autorización real siempre se aplica en el backend.
 */
export const PERMISOS = {
  INSTITUCION_GESTIONAR: { codigo: 'institucion.gestionar', modulo: 'instituciones', descripcion: 'Editar datos institucionales y feriados' },
  USUARIOS_GESTIONAR: { codigo: 'usuarios.gestionar', modulo: 'usuarios', descripcion: 'Administrar usuarios y asignarles roles' },
  ROLES_GESTIONAR: { codigo: 'roles.gestionar', modulo: 'usuarios', descripcion: 'Crear y modificar roles y su matriz de permisos' },
  DOCENTES_VER: { codigo: 'docentes.ver', modulo: 'docentes', descripcion: 'Consultar legajos docentes' },
  DOCENTES_GESTIONAR: { codigo: 'docentes.gestionar', modulo: 'docentes', descripcion: 'Registrar y modificar legajos docentes' },
  CARGA_EXCEPCION: { codigo: 'carga.excepcion', modulo: 'cargos', descripcion: 'Autorizar excepciones de carga como directivo' },
  HISTORIA_ACREDITAR: {codigo:'historia.acreditar',modulo:'cargos',descripcion:'Aplicar rectificaciones laborales acreditadas'},
  CARGOS_GESTIONAR: { codigo: 'cargos.gestionar', modulo: 'cargos', descripcion: 'Administrar cargos, cursos, espacios y designaciones' },
  CATALOGO_GESTIONAR: { codigo: 'catalogo.gestionar', modulo: 'licencias', descripcion: 'Administrar regímenes y tipos de licencia' },
  NOMENCLADOR_GESTIONAR: { codigo: 'nomenclador.gestionar', modulo: 'licencias', descripcion: 'Importar el nomenclador oficial y administrar las reglas de cada variante' },
  LICENCIAS_SOLICITAR: { codigo: 'licencias.solicitar', modulo: 'licencias', descripcion: 'Presentar solicitudes propias' },
  LICENCIAS_CARGAR: { codigo: 'licencias.cargar', modulo: 'licencias', descripcion: 'Cargar solicitudes en nombre de un docente' },
  LICENCIAS_VER_TODAS: { codigo: 'licencias.ver_todas', modulo: 'licencias', descripcion: 'Consultar todas las solicitudes de la institución' },
  LICENCIAS_REVISAR: { codigo: 'licencias.revisar', modulo: 'licencias', descripcion: 'Recibir solicitudes, verificar documentación y observar' },
  LICENCIAS_EXCEPCION: { codigo: 'licencias.excepcion', modulo: 'licencias', descripcion: 'Autorizar excepciones a topes y requisitos del nomenclador, con motivo e instrumento legal' },
  AUTORIZACIONES_DECIDIR: { codigo: 'autorizaciones.decidir', modulo: 'autorizaciones', descripcion: 'Intervenir en pasos del circuito de autorización' },
  CIRCUITOS_GESTIONAR: { codigo: 'circuitos.gestionar', modulo: 'autorizaciones', descripcion: 'Configurar circuitos de autorización' },
  REINCORPORACIONES_REGISTRAR: { codigo: 'reincorporaciones.registrar', modulo: 'licencias', descripcion: 'Registrar reincorporaciones' },
  REEMPLAZOS_VER: { codigo: 'reemplazos.ver', modulo: 'reemplazos', descripcion: 'Consultar reemplazos' },
  REEMPLAZOS_GESTIONAR: { codigo: 'reemplazos.gestionar', modulo: 'reemplazos', descripcion: 'Registrar y autorizar reemplazos' },
  ASISTENCIA_REGISTRAR: { codigo: 'asistencia.registrar', modulo: 'asistencias', descripcion: 'Registrar asistencia y novedades' },
  ASISTENCIA_RECTIFICAR: { codigo: 'asistencia.rectificar', modulo: 'asistencias', descripcion: 'Rectificar asistencia con motivo' },
  ASISTENCIA_VER: { codigo: 'asistencia.ver', modulo: 'asistencias', descripcion: 'Consultar asistencia' },
  REPORTES_VER: { codigo: 'reportes.ver', modulo: 'reportes', descripcion: 'Consultar y exportar informes' },
  AUDITORIA_VER: { codigo: 'auditoria.ver', modulo: 'auditoria', descripcion: 'Consultar la auditoría' },
  CIERRES_VER: { codigo: 'cierres.ver', modulo: 'cierres', descripcion: 'Consultar cierres mensuales y su preflight' },
  CIERRES_CERRAR: { codigo: 'cierres.cerrar', modulo: 'cierres', descripcion: 'Cerrar o recerrar un mes con resumen consolidado' },
  CIERRES_REABRIR: { codigo: 'cierres.reabrir', modulo: 'cierres', descripcion: 'Reabrir un mes cerrado con motivo e instrumento' },
  DOCUMENTOS_EMITIR: { codigo: 'documentos.emitir', modulo: 'documentos', descripcion: 'Emitir, rectificar y anular documentos oficiales con folio' },
  DOCUMENTOS_PREPARAR: { codigo: 'documentos.preparar', modulo: 'documentos', descripcion: 'Preparar fuentes y versiones documentales' },
  DOCUMENTOS_REVISAR: { codigo: 'documentos.revisar', modulo: 'documentos', descripcion: 'Revisar fuentes y versiones documentales' },
  DOCUMENTOS_ACREDITAR: { codigo: 'documentos.acreditar', modulo: 'documentos', descripcion: 'Acreditar fuentes y versiones documentales' },
  DOCUMENTOS_ACTIVAR: { codigo: 'documentos.activar', modulo: 'documentos', descripcion: 'Activar fuentes y versiones documentales' },
  DOCUMENTOS_CATALOGO: { codigo: 'documentos.catalogo', modulo: 'documentos', descripcion: 'Consultar referencias del catálogo IL' },
  IMPORTACION_APLICAR: { codigo: 'importacion.aplicar', modulo: 'importacion', descripcion: 'Aplicar un plan de importación aprobado' },
  IMPORTACION_COMPENSAR: { codigo: 'importacion.compensar', modulo: 'importacion', descripcion: 'Compensar una aplicación de importación con motivo' },
  DATOS_SENSIBLES_VER: { codigo: 'datos_sensibles.ver', modulo: 'docentes', descripcion: 'Acceder a documentación médica y datos sensibles de terceros' },
} as const;

export type CodigoPermiso = (typeof PERMISOS)[keyof typeof PERMISOS]['codigo'];
export const P = Object.fromEntries(Object.entries(PERMISOS).map(([k, v]) => [k, v.codigo])) as {
  [K in keyof typeof PERMISOS]: (typeof PERMISOS)[K]['codigo'];
};

// El alta inicial de un administrador no designa autoridades institucionales.
export const permisosIniciales = Object.values(P).filter(c =>
  !([P.DOCUMENTOS_PREPARAR, P.DOCUMENTOS_REVISAR, P.DOCUMENTOS_ACREDITAR, P.DOCUMENTOS_ACTIVAR] as string[]).includes(c));
