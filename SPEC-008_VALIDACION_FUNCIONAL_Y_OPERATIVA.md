# SPEC-008 — Validación funcional y operativa de Impulso License

**Proyecto:** Impulso License — IES Juan Mantovani  
**Versión:** 1.0 — propuesta para revisión y ejecución por Codex  
**Tecnologías:** React + TypeScript, NestJS, Prisma, PostgreSQL; línea base de pruebas previamente informada: Node 22 y PostgreSQL 16.  
**Prioridad:** P0 para bloqueo de tipos de licencia y continuidad de la demo; P1 para completar y verificar el circuito institucional.  
**Estado inicial:** pendiente de auditoría en el repositorio. No es un informe de implementación ni acredita normativa.

## 1. Objetivo

Demostrar que Secretaría puede completar una jornada administrativa realista de principio a fin con una base de prueba persistente: consultar docentes y designaciones, registrar asistencia, crear y tramitar solicitudes, resolver observaciones, conciliar afectaciones, consolidar un mes y obtener documentación interna de revisión.

La prioridad es el funcionamiento de los módulos que ya existen. No ampliar el alcance a nuevos productos, automatizaciones externas, reformas de arquitectura o módulos ajenos a esta jornada.

Esta SPEC complementa 001/001B (integridad temporal), 002 (asistencia y calendario), 003 (licencias y cierres), 004/004B (documentaciones), 005/005B (importación), 006 (seguridad y calidad) y 007 (despliegue de pruebas). No sustituye sus criterios ni implica que sus pendientes estén resueltos. El orden de trabajo debe responder a las dependencias reales; las deficiencias de seguridad bloqueantes y la pérdida de datos deben corregirse antes de ampliar la prueba.

## 2. Situación de partida y principios

| Punto | Evidencia disponible | Estado inicial |
|---|---|---|
| Pruebas técnicas previas | Informe de Codex con 481 unitarias, 256 verificaciones E2E y 19 migraciones en revisión anterior | Histórico; volver a comprobar en commit actual |
| Tipos de licencia | Se informó dificultad al operar con tipos de licencia desde el sistema | P0: reproducir; causa, perfil y pantalla exactos por confirmar |
| Nomenclador normativo | Conjunto completo, artículos, vigencia y reglas aún requieren acreditación | Bloqueado institucional si faltan fuentes |
| Circuito completo de solicitudes | No hay aquí evidencia actual de recorrido con todos los roles y efectos | Pendiente |
| Experiencia de Secretaría | Se están realizando pruebas manuales de usuario | Pendiente UAT formal |
| Persistencia | Demo temporal según evaluación recibida | P0: verificar infraestructura y continuidad |
| 004B, 005B, 006 y 007 | Especificaciones preparadas; no consta aquí cierre actualizado | Revisar informes y pruebas reales |

### Restricciones de ejecución

- Trabajar con estructura institucional observada y personas, horarios, licencias, certificados e instrumentos ficticios. Utilizar el fixture lógico y su guía previamente preparados. No copiar filas de personal ni documentos sensibles reales de Drive. Separar claramente datos DEMO y acreditados.
- No leer secretos de archivos ajenos ni mostrarlos en logs, capturas o informes. Crear configuración aislada y validar destino antes de cualquier escritura.
- No modificar producción, contratar servicios, conectar bases reales, hacer push ni desplegar sin autorización explícita. Sí se permite preparar y probar cambios localmente en la rama/entorno que el propietario indique.
- No desactivar guards, modificar registros directamente para simular aprobación, inventar normativa, habilitar todos los roles para evitar errores ni borrar historias.
- No declarar éxito por un HTTP 200 o por build verde sin verificar el resultado de la operación, efectos persistidos, permisos, historial y pantalla.
- Usar los nombres de modelos, endpoints, enums y roles reales del proyecto. Los nombres conceptuales de esta SPEC no justifican crear tablas o circuitos duplicados.

## 3. Fase R0 — Relevamiento y diagnóstico reproducible

Antes de implementar:

1. Registrar rama, commit, estado del árbol, versiones Node/Prisma/PostgreSQL, modos de ejecución y alcance de la base, sin exponer credenciales.
2. Leer schema.prisma, migraciones, seeds, controladores, DTO, guards, servicios de nomenclador/licencias, calendario, asistencia, cierres, documentos, importaciones y las pantallas correspondientes. Revisar informes SPEC y distinguir realmente implementado, parcial, ausente, bloqueado y no verificado.
3. Identificar cómo se construye y arranca la demo, si datos se pierden por reset, contenedor sin volumen, cambio de URL, filesystem efímero o seed destructivo. No inferir causa.
4. Reproducir el problema de tipos de licencia con sesión de Secretaría y, cuando corresponda, del agente. Registrar precondiciones, pasos, URL/ruta de UI, respuesta de red sanitizada, códigos HTTP, comportamiento esperado/real, consulta de conteos en base de prueba y capturas sin datos personales.
5. Examinar filtros por institución, régimen, estado activo, vigencia, revista, elegibilidad, permisos, relación entre tipo/motivo/variante/artículo, datos de seed, cache y contrato JSON. Comprobar si API devuelve vacío, datos no elegibles o falla y si frontend distingue cada situación.
6. Ejecutar baseline (builds backend/frontend, Prisma validate, migraciones desde vacío y actualización, suites relevantes, smoke real en navegador). No declarar preexistente un defecto sin evidencia.
7. Entregar matriz de cobertura y backlog priorizado. Registrar bloqueos institucionales por separado de defectos técnicos. Corregir primero la causa del P0; detenerse si no hay destino de pruebas seguro.

**Salida R0:** reproducción confirmada o no reproducible con evidencia; autodiagnóstico de persistencia; inventario normativo y de módulos; plan de corrección acotado.

## 4. FUN-001 — Nomenclador de licencias utilizable y acreditable (P0/P1)

### 4.1 Inventario y fuentes

Reutilizar entidades de régimen, tipo, motivo, variante, artículo, regla y vigencia existentes. Construir matriz de cobertura por institución/régimen y población alcanzada; la autoridad institucional debe indicar qué normativa aplica y cuáles son sus modificaciones vigentes.

Fuentes de trabajo: instructivos IL-01/IL-02 y demás documentación institucional previamente compartida, normas oficiales verificadas y aprobación institucional documentada. Un formulario, una licencia histórica, un nombre de archivo, un seed o una observación informal no prueban por sí solos requisitos, cupos o artículos. Localizar versión exacta, procedencia, fecha y alcance; escalar contradicciones. No inventar artículos de la Ley 647 ni de otro régimen, requisitos, equivalencias, límites o autoridades.

Entregar inventario con estas columnas mínimas:

| Campo | Contenido |
|---|---|
| Identidad | Régimen, código, familia, tipo, motivo y variante |
| Referencia | Norma, artículo/inciso, versión, autoridad, fuente y vigencia |
| Elegibilidad | Alcance institucional, persona/cargo/designación/revista y condiciones verificadas |
| Cómputo | Días civiles/hábiles u otra unidad confirmada, calendario, cupo y saldo si aplica |
| Evidencia | Requisitos, adjuntos estrictamente necesarios, circuito y autoridad confirmados |
| Impacto | Asistencia, incidencia, informe IL-01/IL-02 u otros cuando corresponda |
| Estado | Observado / en revisión / validado / retirado; responsable, fecha y evidencia |

No considerar completo el catálogo porque tiene muchas filas. Cobertura = entradas acreditadas / inventario aplicable aprobado. Si el denominador no está confirmado, mostrar **cobertura no determinada**.

### 4.2 Datos DEMO y reglas versionadas

- Crear fixture de tipos/variantes ficticios solo en base aislada y bajo separación explícita del catálogo válido. No crear denominaciones oficiales engañosas, artículos ficticios presentados como reales ni emitir documentos oficiales con ellos.
- Si ya existe un catálogo acreditado, preservar códigos, versiones y referencias históricas. No reemplazarlo por fixtures. Cambios de regla no recalculan decisiones previas sin circuito de rectificación.
- Elegibilidad y validaciones se resuelven en servidor, en fecha aplicable de la solicitud y con designaciones/períodos que correspondan. No usar únicamente la revista actual.
- Garantizar claves de negocio/versions y ausencia de duplicados; distinguir tipo retirado de inexistente. Los artículos históricos utilizados no se borran.
- Previsualizar cálculo con regla, fechas, tramos y unidades diferenciadas; no consumir saldo en borrador o simulación salvo circuito confirmado.
- Las reglas no acreditadas pueden quedar en revisión o probarse exclusivamente en modo DEMO identificado. La falta de evidencia debe bloquear la autorización real dependiente de esa regla; no se debe impedir consultar históricos ni preparar borradores cuando sea admisible.

### 4.3 Solución de la dificultad en pantalla

- Selector de tipo y variante: visible con opciones elegibles, buscador por nombre/código cuando exista y filtro con contexto de régimen/designación. Si no hay datos, mostrar causa útil: sin catálogo, sin elegibilidad, fuera de vigencia, acceso denegado o fallo de carga, diferenciados.
- Estados de carga, vacío, error y reintento; conservar los campos no afectados al corregir.
- Al cambiar persona, designación, régimen o fecha, revalidar selección e invalidarla con explicación si deja de ser elegible; no sustituirla en silencio.
- No enviar tipo/variante inexistente ni confiar en el cliente como único validador. El servidor debe impedir selecciones manipuladas o cruzadas entre instituciones.
- Administración del catálogo restringida a permisos existentes; Secretaría puede consultar opciones habilitadas para su tarea, sin privilegios de administración innecesarios.

**Aceptación:** el defecto identificado deja de reproducirse en navegador y API; selección válida llega al servidor y persiste; selección inválida se rechaza con mensaje entendible y sin escritura; reglas/versiones utilizadas son trazables; catálogo DEMO no se confunde con oficial. El cierre institucional queda pendiente hasta aprobación del inventario aplicable.

## 5. FUN-002 — Circuito completo de solicitud a resolución (P1)

Definir una matriz del circuito existente: estado origen/destino, actor permitido, autoridad competente, requisitos, alcance, efectos, controles de versión y errores. No imponer exactamente estos nombres de estados; mapearlos a los enums reales.

Flujo conceptual:
1. Agente o Secretaría autorizada selecciona persona y designaciones vigentes en las fechas solicitadas.
2. Selecciona tipo/variante elegible; informa fechas, motivo mínimo, adjunto ficticio si corresponde.
3. Guarda borrador y obtiene simulación de cómputo/afectaciones sin efectos definitivos.
4. Presenta solicitud; queda en bandeja correspondiente con referencia estable.
5. Secretaría o autoridad según circuito revisa, observa o deriva. La observación exige motivo, puede subsanarse y deja historial.
6. Autoridad competente autoriza o rechaza con motivo/instrumento según regla. No autoaprobar por tener rol administrador. Mantener identidad del solicitante y decisor, y separación exigida.
7. Tras confirmación, se actualizan estados, tramos, efectos de asistencia, movimientos de saldo y auditoría que correspondan dentro de fronteras transaccionales coherentes. Notificaciones, si existen, fuera de transacción con reintentos seguros.
8. Consultar resolución, historial y documento interno. Anulación, interrupción, prórroga o rectificación solo si el circuito actual las admite: motivo, versión, reversión compensatoria y conservación de evidencias.

Requisitos transversales:

- Reutilizar DB-005 y demás controles temporales: licencia cruza meses, cambio de revista, horas y designaciones; no duplicar días ni consumo, ni inventar períodos faltantes.
- Validar incompatibilidad de licencias solapadas según reglas verificadas, ausencia de saldo cuando aplica y documentos requeridos. Una solicitud pendiente no equivale a licencia autorizada.
- Usar clave idempotente/versión y protocolo de concurrencia canónico; doble clic, reintento o dos decisores concurrentes generan una sola transición válida.
- Rechazo, conflicto o fallo durante una transición no deja efectos parciales. Si el período afectado está cerrado, bloquear escritura ordinaria y orientar a reapertura autorizada; evaluar todos los meses afectados.
- Ocultar datos sensibles en listados, errores, logs y exportaciones; adjuntos privados con comprobación de permisos por objeto e institución.
- Los perfiles deben tener capacidades diferentes, probadas con usuarios reales del entorno demo; no usar únicamente un superusuario para E2E.

**Aceptación:** al menos un expediente ficticio completa solicitud → observación → corrección → resolución autorizada en flujo real, otro se rechaza y otro se bloquea por inconsistencia; el historial y los efectos se verifican en base y UI. Si falta regla oficial, usar escenario de test aislado, no autorización real.

## 6. FUN-003 — Secretaría: usabilidad y flujo diario (P1)

Diseñar sobre las pantallas existentes, sin reescritura masiva.

- Página inicial con pendientes accionables: solicitudes a revisar, observadas, asistencia sin registrar, conflictos de conciliación, período seleccionado y estado de cierre; distinguir sin datos de cero real.
- Búsqueda y filtros por agente, identificador permitido, carrera, designación, estado, período y sede. Mantener contexto al volver del detalle; paginación real cuando corresponda.
- Ficha de agente con datos mínimos, designaciones actuales e históricas, período de consulta, licencias y asistencia; no mezclar carga administrativa y horas cátedra.
- Formulario de licencia con campos dependientes, validación cercana al campo, resumen previo a presentar, botones inequívocos y prevención de doble envío. Mostrar acción siguiente y quién puede ejecutarla.
- Bandeja de expedientes con estado, fecha, responsable según permiso y motivo de observación/rechazo visible a quien corresponda.
- Registro de asistencia por fecha y designación/obligación; distinguir no programado, pendiente, presente, ausencia, licencia y novedad. No marcar automáticamente ausente por ausencia de registro. Rectificar con justificación.
- Mostrar estado de mes cerrado, bloqueo efectivo, procedimiento de reapertura y revisión histórica; exportaciones y documentos de demo con indicación no oficial sin firma simulada.
- Navegación por teclado, etiquetas accesibles, foco en errores, mensajes no dependientes solo del color, contraste y manejo de cargas lentas/red caída. Probar escritorio Linux Mint y viewport móvil razonable sin exigir que todos los procesos administrativos se hagan desde teléfono.
- No inventar métricas. Verificar errores de API con mensajes útiles y sin stacktraces.

### Medición de usabilidad

Con un operador de prueba, ejecutar el guion de la sección 9 sin ayuda del desarrollador tras una breve orientación. Registrar duración, pasos, reintentos, dudas y bloqueos. Metas propuestas, ajustables tras línea base: todas las tareas críticas completables; cero bloqueos silenciosos; cero pérdida de datos al error; no más de un reintento provocado por UI en cada tarea habitual. Medir tiempos iniciales y finales, no prometer reducciones sin medición. Cualquier atajo no autorizado o edición manual en DB invalida la tarea.

**Aceptación:** operador puede encontrar un agente, crear y consultar su solicitud, registrar asistencia y revisar pendientes sin instrucciones técnicas ni recurrir a API/SQL manual; los mensajes de error permiten recuperarse.

## 7. FUN-004 — Entorno demo representativo y pruebas de situaciones cotidianas (P1)

Reutilizar fixture DATOS_INICIALES_IMPULSO_LICENSE.json y su guía de carga como referencia, no como contrato Prisma. Contiene una institución, cinco carreras observadas, doce agentes ficticios, catorce designaciones, dieciséis períodos, noventa obligaciones y ochenta y cinco asistencias de muestra; adaptar al esquema real y documentar diferencias. Completar escenarios sintéticos de calendario/horario si se requiere un cierre integral; no inferir que una muestra parcial de obligaciones cubre el mes.

Preparar usuarios distintos según roles reales (Secretaría, autoridad, agente/consulta y administración si existe), datos de prueba con referencias estables y un comando de seed idempotente. No usar credenciales por defecto públicas ni datos sensibles. No mezclar con producción ni resetear una demo persistente en cada reinicio.

- Un docente con varias materias y horas simultáneas.
- Cambio de situación de revista dentro de una licencia.
- Baja y reingreso con hueco temporal; consulta anterior a la baja.
- Licencia de un día, solicitud que atraviesa dos meses, licencia pendiente, observada, rechazada y autorizada en régimen DEMO.
- Licencia que afecta una sola designación; no marcar otra materia como cubierta.
- Ausencia, tardanza, retiro, feriado/asueto sintético y falta de registro.
- Contradicción asistencia/licencia que requiere revisión.
- Cierre con pendientes, resolución de los pendientes, cierre válido, bloqueo de edición y reapertura justificada.
- Constancia y vistas previas IL-01/02 sin acreditación oficial; rectificación conserva original histórico.
- Importación con fechas ambiguas o duplicados: staging, revisión, plan válido, clave y planHuella según API, reintento idempotente y rechazo de plan obsoleto.
- Acceso no autorizado, consulta de otra sede/institución cuando arquitectura aplique, intento de cierre por rol sin permiso.

Para cada caso registrar resultado esperado, resultado real, evidencia UI/API/BD y efecto histórico. No inventar datos para hacer que una prueba pase.

## 8. FUN-005 — Persistencia y respaldo de la demo (P0)

### 8.1 Continuidad

Primero verificar causa de temporalidad. Preparar por defecto una instancia PostgreSQL local identificada de manera inequívoca como DEMO, con almacenamiento durable y fuera del ciclo de vida de la aplicación. En Docker/Compose, si existe, usar volumen nombrado verificado; en servicio nativo, confirmar directorio persistente y permisos. No introducir dependencia de Docker si el proyecto ya tiene otro entorno válido. No asumir que reiniciar aplicación y borrar volumen son equivalentes.

- Configurar variables separadas para prueba aislada y demo persistente; validar destino con host/base/identificador de entorno permitido. No registrar URL con credenciales.
- Ejecutar migraciones vigentes; seed a demanda, no en arranque destructivo. No usar reset/force-reset, drop, truncado ni eliminación de volumen sobre demo con cambios del operador.
- Crear agente o solicitud de prueba, registrar valores y referencias, apagar/reiniciar frontend, backend y PostgreSQL, volver a consultar desde UI/API/BD. Comprobar continuidad de historial, cierres y adjuntos de prueba cuando aplique.
- Guardar adjuntos y documentos de prueba en almacenamiento privado persistente si el sistema los usa; nunca depender del filesystem efímero para continuidad. Comprobar hashes y metadatos tras reinicio.
- Necesidad de nube: reutilizar SPEC-007 para evaluar Neon/Vercel o Supabase/Netlify u otra configuración aprobada cuando corresponda. No crear cuentas, configurar servicios ni desplegar en esta SPEC sin autorización adicional; verificar documentación vigente llegado ese momento.

### 8.2 Copias y restauración

Reutilizar CAL-003 y requisitos de almacenamiento de 006/007.

- Proponer RPO demo de 24 h y RTO de 2 h, objetivos provisionales sujetos a medición y revisión del propietario, no garantías.
- Copia PostgreSQL con herramienta compatible (por ejemplo pg_dump formato custom) y respaldo coordinado de adjuntos si existen. Registrar fecha, versión, tamaño, checksum, identificador de base y resultado. No incluir credenciales dentro de dump suplementario, logs o manifest.
- Almacenar backups fuera del volumen activo, con permisos restringidos. Retención inicial propuesta 7 copias diarias y una copia previa a cada cambio de migración; confirmar recursos y política antes de automatizar. No eliminar copias existentes sin autorización.
- Restaurar en una base diferente, vacía y aislada. Validar schema, historial de migraciones, conteos, integridad referencial, registros creados por operador, comprobaciones de hashes y smoke UI. No restaurar sobre la demo activa.
- Probar fallo de backup, ruta de destino no disponible y restauración de copia inválida: error visible, última copia válida intacta, no marcar éxito falso.
- Entregar runbook Linux Mint: arranque/parada, migración compatible, seed no destructivo, identificación segura de destino, copia manual, restauración aislada, verificación y diagnóstico. Comandos exactos deberán ajustarse al repo y entorno real. Automatización solo si el entorno la admite, con reporte del último éxito y alertas existentes.

**Aceptación:** datos y adjuntos de prueba sobreviven reinicio controlado; existencia de backup verificado y restauración funcional medida; mismo seed no duplica ni borra cambios. Si infraestructura impide estas pruebas, estado BLOQUEADO, no verificado.

## 9. Guion UAT: una jornada de Secretaría

Antes: disponer de usuarios por rol, demo persistente, período abierto, fixture identificado y copia inicial. Preparar expediente ficticio sin norma simulada como oficial. La ejecución puede repartirse entre sesiones si se necesita investigar, conservando IDs.

| Paso | Rol conceptual | Acción y resultado esperado |
|---|---|---|
| UAT-01 | Secretaría | Ingresar y ver bandeja con pendientes, período y contexto correctos |
| UAT-02 | Secretaría | Buscar agente, consultar todas sus designaciones y estado histórico |
| UAT-03 | Secretaría | Registrar presencia, ausencia confirmada y tardanza de obligaciones distintas; no registrar una cuarta y comprobar pendiente |
| UAT-04 | Secretaría | Crear borrador seleccionando tipo elegible y fechas, comprobar cálculo, guardar y volver al detalle |
| UAT-05 | Agente/Secretaría autorizada | Presentar expediente; mismo ID visible en bandeja del rol competente |
| UAT-06 | Autoridad competente | Observar con motivo, sin consumir saldo definitivo ni marcar aprobación |
| UAT-07 | Agente/Secretaría autorizada | Subsanar y presentar de nuevo, conservando historial |
| UAT-08 | Autoridad competente | Resolver y comprobar transición única, tramos, saldo aplicable y auditoría |
| UAT-09 | Secretaría | Ver incidencia en asistencia de la designación afectada; verificar que otra no se altera y conciliar conflicto si existe |
| UAT-10 | Secretaría/autoridad según permisos | Tramitar otro expediente rechazado y consultar motivo e historial |
| UAT-11 | Secretaría | Preparar vista previa de constancia y de informe mensual; si falta acreditación, solo demo/no oficial |
| UAT-12 | Secretaría | Ejecutar preflight con pendiente bloqueante; resolverlo en caso demo completo |
| UAT-13 | Rol autorizado | Cerrar mes de prueba y consultar revisión; intentar rectificar en cerrado: operación denegada |
| UAT-14 | Rol autorizado | Reabrir con motivo, rectificar y recerrar; snapshot anterior sigue intacto |
| UAT-15 | Secretaría | Importar lote demo, resolver fila ambigua/conflicto según 005B; repetir aplicación sin duplicar |
| UAT-16 | Operador técnico/Secretaría | Reiniciar aplicación y BD demo; consultar expediente y cierre anteriores |
| UAT-17 | Operador técnico | Crear backup y restaurar en base aislada; repetir consulta y verificar datos/adjuntos |
| UAT-18 | Usuario sin permiso | Intentar resolver/cerrar/descargar fuera de alcance: rechazo sin efectos ni fuga |

UAT debe hacerse en navegador real contra backend y PostgreSQL, no solo endpoints aislados. Si rol, función o estado no existe, registrar brecha y evaluar si es requisito aplicable, no inventar ruta para eludirlo.

## 10. Matriz mínima de pruebas automatizadas y de regresión

Cada ID es un escenario de aceptación, no un resultado ejecutado. Añadir tests según arquitectura y conservar los anteriores; usar datos ficticios, resets solo de bases desechables y fixtures de tiempo deterministas.

| ID | Nivel preferente | Verificación |
|---|---|---|
| T-01 | E2E navegador/API | Reproducir y corregir selector de tipos de licencia con Secretaría |
| T-02 | UI/API | Vacío, error, no elegible y sin permiso se distinguen |
| T-03 | Integración | Filtrado correcto por fecha, ámbito, régimen y designación |
| T-04 | Integración | Tipo/variante inválidos, retirados o ajenos se rechazan sin efectos |
| T-05 | DB/dominio | Nuevo catálogo versionado no modifica referencia histórica |
| T-06 | Integración | Regla sin acreditar no habilita emisión/autorización oficial |
| T-07 | E2E | Borrador → presentación → observación → subsanación → autorización |
| T-08 | Integración | Rechazo y anulación/rectificación aplicable conservan historial |
| T-09 | Integración | Solicitud pendiente no clasifica definitivamente asistencia |
| T-10 | DB/dominio | Cambio de revista/horas dentro de licencia conserva tramos y cómputo único |
| T-11 | DB/dominio | Licencia atraviesa meses y guard comprueba ambos |
| T-12 | DB | Baja/reingreso y hueco no permiten inventar vigencia |
| T-13 | DB | Dos solicitudes incompatibles o decisiones concurrentes no eluden controles |
| T-14 | Integración | Fallo intermedio de aprobación revierte efectos de negocio |
| T-15 | API/UI | Doble clic y reintento no duplican resolución ni movimientos |
| T-16 | E2E | Selección de fecha/persona invalida tipo previo no elegible |
| T-17 | E2E | Filtros, búsqueda, retorno al detalle y estados recuperables |
| T-18 | E2E | Validaciones accesibles, teclado y mensajes sin stacktraces |
| T-19 | DB/dominio | Falta de asistencia no equivale a ausente |
| T-20 | DB/dominio | Novedad y licencia no duplican totales ni afectan materias no elegidas |
| T-21 | Integración | Preflight bloquea mes incompleto y permite cierre coherente |
| T-22 | DB/API | Cierre vs escritura concurrente: no se altera consolidado |
| T-23 | Integración | Reapertura/recierre conservan revisiones y auditoría |
| T-24 | E2E | Vista previa DEMO sin firma/aprobación oficial |
| T-25 | DB/documento | Rectificación no cambia snapshot o artefacto histórico |
| T-26 | E2E | Importación utiliza clave y planHuella válidas y recibo confirmado |
| T-27 | Integración | Plan obsoleto/ambiguo no aplica y reintento no duplica |
| T-28 | E2E | Permisos diferenciados y acceso por objeto |
| T-29 | DB/ops | Seed repetido no altera ni duplica registros |
| T-30 | Sistema/ops | Reinicio backend y BD conserva expediente, auditoría y cierre |
| T-31 | Sistema/ops | Adjuntos persistentes conservan hash y control de acceso |
| T-32 | Sistema/ops | Backup válido restaurado en otra BD y smoke funcional |
| T-33 | Sistema/ops | Copia fallida/dañada no se declara exitosa |
| T-34 | Regresión | Builds, Prisma validate, migraciones desde cero y actualización |
| T-35 | Regresión | Suite completa vigente sin reducir cobertura ni ocultar fallos |

Registrar las pruebas no aplicables con evidencia y aprobación. Si una prueba no puede ejecutarse por entorno, marcar BLOQUEADA. Indicar cantidad real de tests y verificaciones separadamente; no confundir escenarios con pruebas pasadas.

## 11. Migraciones y compatibilidad

No presuponer necesidad de migración. Diagnosticar campo/regla/constraint faltante y documentar decisión. El defecto de selector puede ser seed, datos, API, permisos o UI sin necesidad de alterar esquema.

Si se requiere cambio:
- Añadir migración nueva y revisable; no editar migraciones aplicadas ni usar db push como sustituto.
- Preferir cambios aditivos, restricciones justificadas y backfill determinista; datos ambiguos a conciliación sin fechas, artículos o valores inventados.
- Probar instalación vacía y actualización desde versión anterior con registros históricos ficticios, verificar FKs, snapshots, reglas versionadas y cierres preservados.
- Backup previo a actualización de demo persistente. Ensayar restauración aislada y documentar estrategia de reversión/compatibilidad. No ejecutar ni automatizar rollback destructivo sobre una base que contiene trabajo.
- Seed demo separado de migraciones y de catálogos acreditados.

## 12. Seguimiento vivo por iteración

Entregar docs/SPEC-008_RESULTADO.md y mantenerlo actualizado después de cada bloque de trabajo; no sobrescribir evidencia previa. Incluir fecha/hora, commit, entorno, diagnóstico, cambios, pruebas, riesgos y próxima decisión.

Estados permitidos: PENDIENTE, EN CURSO, CORRECTO TÉCNICAMENTE, PARCIAL, FALLÓ, BLOQUEADO, NO APLICA justificado, VALIDADO EN UAT y ACREDITADO INSTITUCIONALMENTE cuando corresponda. Separar siempre las últimas dos dimensiones. Un escenario sin prueba no puede figurar validado.

### Tablero inicial

| Requisito | Prioridad | Estado inicial | Evidencia requerida | Próximo paso |
|---|---|---|---|---|
| R0 | P0 | PENDIENTE | Reproducción y baseline | Auditar commit actual |
| FUN-001 | P0/P1 | PENDIENTE | Selector E2E y matriz de catálogo | Diagnosticar tipos y fuentes |
| FUN-002 | P1 | PENDIENTE | Expedientes completos y efectos | Revisar circuito |
| FUN-003 | P1 | PENDIENTE | UAT de operador y observaciones | Mejorar bloqueos de uso |
| FUN-004 | P1 | PENDIENTE | Datos reproducibles y casos | Adaptar fixtures |
| FUN-005 | P0 | PENDIENTE | Reinicio y restauración | Confirmar persistencia |
| UAT | P1 | PENDIENTE | Guion con evidencia | Ejecutar con Nico |

### Registro de incidencias

Por cada hallazgo usar una entrada:

- ID INC-008-NNN, fecha, entorno/commit, rol y ruta.
- Severidad P0 (pérdida de datos, acceso indebido o flujo esencial bloqueado), P1 (función incorrecta o trabajo diario no completado), P2 (fricción relevante), P3 (ajuste menor).
- Precondiciones y pasos reproducibles, esperado/observado, evidencia sanitizada.
- Causa confirmada o hipótesis pendiente, archivos afectados, responsable y dependencia.
- Corrección, test de regresión, resultado de nuevo intento, estado y aprobación si aplica.

### Informe de cada ronda

1. Resumen de qué cambió y por qué.
2. Tabla de requisitos y escenarios: estado anterior, nuevo estado, prueba real, evidencia, pendiente.
3. Tests ejecutados con comandos, totales, fallos y motivo de omitidos.
4. Migraciones/backup/restauración y persistencia comprobada.
5. Incidencias nuevas, reabiertas, cerradas y bloqueadas. Priorizar P0 y P1.
6. Interrogantes normativos a elevar a la institución.
7. Tareas que Nico debe repetir en pantalla y siguiente bloque recomendado.

No sustituir validación manual del operador por un informe automático. Mantener progreso calculable, por ejemplo tareas UAT completadas / tareas UAT ejecutables, con bloqueadas visibles por separado; no producir un porcentaje de «producto listo» sin base.

## 13. Orden de ejecución y puertas de aceptación

| Etapa | Trabajo | Puerta |
|---|---|---|
| A | R0, diagnóstico tipos y continuidad | Fallo reproducido/explicado, base objetivo segura |
| B | FUN-005 mínima persistencia + FUN-004 fixture adaptado | Datos sobreviven reinicio, seed seguro |
| C | FUN-001 selector y catálogo + FUN-002 circuito | Flujo técnico real y normativa faltante inventariada |
| D | FUN-003 mejoras de UI y casos cotidianos | Operador completa tareas habituales |
| E | Backup/restauración, UAT integral y regresión | Copia restaurada, ningún P0/P1 abierto aplicable, evidencia y revisión |

Se permite iterar y reordenar cuando haya dependencia documentada. No avanzar sobre un defecto de seguridad o corrupción de datos para mostrar una demo aparentemente funcional.

### Cierre técnico de la SPEC-008

- [ ] Causa del problema de tipos documentada y corregida con test de regresión.
- [ ] Catálogo técnico funciona, reglas y versiones trazables; faltantes normativos explícitos.
- [ ] Circuito completo probado con perfiles, transacciones, historial y permisos reales.
- [ ] Secretaría completa UAT críticos sin acciones manuales en DB.
- [ ] Datos sintéticos representativos y seed persistente no destructivo.
- [ ] Backup y restauración aislada comprobados; objetivos RPO/RTO medidos.
- [ ] Regresión, migraciones vigentes y builds sin fallos nuevos; pendientes anteriores se reportan y no se ocultan.
- [ ] Informe y matriz de seguimiento entregados; ningún P0/P1 aplicable abierto para declarar cierre técnico.

### Habilitación institucional (puerta separada)

- [ ] Autoridad valida universo de tipos, artículos, reglas, cómputos y circuitos aplicables.
- [ ] Calendario y equivalencias de horas acreditados.
- [ ] Documentos y catálogo oficial acreditados conforme a 004/004B.
- [ ] Importación y datos históricos revisados por responsables autorizados.
- [ ] Operador institucional aprueba UAT y responsables aprueban seguridad, continuidad y tratamiento de datos.
- [ ] Entorno de despliegue aprobado conforme a 006/007 y autorización expresa del propietario.

Un cierre técnico no equivale a habilitación para producción. Si falta acreditación, declarar «demo técnicamente verificable, pendiente institucional» cuando corresponda.

## 14. Entregables y punto de detención

- Informe R0 y matriz evaluada.
- Código local de correcciones, pruebas de regresión y migraciones nuevas solo si justificadas.
- Inventario normativo con evidencia y brechas; catálogo demo separado.
- Fixture/seed adaptado y runbook para Linux Mint.
- Informe UAT, capturas sanitizadas, comprobaciones de PostgreSQL y reporte de backup/restauración.
- docs/SPEC-008_RESULTADO.md con tablero vivo e incidencias.
- Listado de archivos modificados y resultados de ejecución; no afirmar pruebas no ejecutadas.

Al terminar cada etapa, informar a Nico de los resultados, bloqueos y tareas de comprobación manual. Detenerse ante falta de autorización o evidencia necesaria; al terminar la SPEC, esperar revisión antes de abrir nuevos módulos, usar información real o desplegar.
