# SPEC — Auditoría integral del Sistema de Licencias y Gestión del Personal

**Identificador:** AUD-001  
**Versión:** 1.0  
**Estado:** Pendiente de ejecución  
**Stack declarado:** NestJS, Prisma ORM, PostgreSQL  
**Modalidad:** Diagnóstico exclusivamente, sin implementación

## 1. Objetivo

Auditar el repositorio actual para determinar su madurez técnica y funcional, identificar brechas respecto de los procesos administrativos del instituto y establecer una línea base verificable para una futura adecuación. No asumir que una funcionalidad existe o funciona por estar mencionada en el README.

## 2. Instrucciones obligatorias para Codex

- Trabajar en modo de solo lectura sobre el repositorio y las bases existentes.
- No modificar código, modelos Prisma, migraciones, dependencias, configuraciones ni archivos versionados.
- No ejecutar despliegues, seeds, migraciones, resets, instalaciones ni comandos destructivos. No crear cuentas ni recursos cloud.
- Antes de ejecutar pruebas o builds, comprobar que no escriban sobre bases existentes ni archivos del proyecto. Si requieren escritura, servicios externos o una base desechable, solicitar autorización o marcarlos como pendientes.
- No consultar ni exportar registros personales reales, secretos, credenciales, tokens o documentación médica. Revisar únicamente estructura y nombres de variables de entorno, con valores redactados.
- Registrar estado inicial y final de Git mediante comandos de lectura. No revertir cambios preexistentes.
- Entregar el informe en Markdown en la respuesta, sin escribir archivos en el repositorio salvo autorización posterior.
- Citar rutas y líneas, comandos ejecutados, resultados y limitaciones. Diferenciar evidencia estática de ejecución real.

## 3. Contexto funcional de referencia

Los siguientes requisitos proceden del relevamiento preliminar de las carpetas administrativas. Son criterios de contraste, no funcionalidades confirmadas ni una especificación legal definitiva.

| ID | Requisito de referencia |
|---|---|
| RF-01 | Padrón de agentes y docentes: identidad, DNI, datos administrativos y estado. |
| RF-02 | Designaciones múltiples por agente, cargos, horas cátedra, situación de revista y vigencia. |
| RF-03 | Altas y bajas por designación, con instrumento administrativo e historial. |
| RF-04 | Carreras, planes, unidades curriculares, años, comisiones y ciclo lectivo. |
| RF-05 | Control de carga horaria: referencia de 32 horas cátedra, pendiente de validación normativa y excepciones. |
| RF-06 | Registro de asistencia por fecha y designación/horario, con tardanzas, retiros y ausencias. |
| RF-07 | Licencias, permisos, justificaciones, paros, feriados y asuetos, diferenciando sus efectos. |
| RF-08 | Licencias aplicables a una o varias designaciones, períodos, códigos, artículos e instrumentos legales. |
| RF-09 | Historial de licencias, estados, decisiones, responsables y documentos de respaldo. |
| RF-10 | Planillas mensuales de asistencia, totales y cierres. |
| RF-11 | Informe IL-01 de licencias por enfermedad. |
| RF-12 | Informe IL-02 de licencias, permisos, inasistencias y sanciones. |
| RF-13 | Constancias de servicios con historial de altas, bajas, cargos y horas. |
| RF-14 | Importación controlada de planillas Excel y documentación histórica. |
| RF-15 | Usuarios, roles, permisos, trazabilidad y protección de datos sensibles. |
| RF-16 | Reportes, filtros, búsquedas y exportaciones administrativas. |

Referencias documentales: Observaciones, Licencia e Inasistencia 2026, Planillas de Asistencia Personales 2026, Constancias de Servicios 2026, Planillas de Licencia 2025 (ejemplos), instructivos IL-01 e IL-02. No considerar los ejemplos de 2025 como registros reales. Si Codex no dispone de estos archivos, declarar la validación documental pendiente y usar la matriz anterior como referencia provisional.

## 4. Inventario y arquitectura

### AUD-01 — Repositorio

Identificar estructura de directorios, monorepo o repositorios separados, rama y commit, cambios locales, versiones de Node, NestJS, Prisma y PostgreSQL declaradas, gestor de paquetes, lockfiles, scripts, README, Docker, CI/CD y archivos de configuración. Enumerar componentes y dependencias entre ellos. No instalar paquetes.

### AUD-02 — Backend NestJS

Inventariar módulos, controladores, servicios, repositorios, DTO, guards, interceptores, filtros, middleware, tareas programadas y dependencias externas. Generar catálogo de endpoints con método, ruta, permisos, validación, servicio, modelos utilizados y estado. Identificar módulos incompletos, mocks, TODO, rutas huérfanas y lógica duplicada. Revisar errores HTTP, paginación, filtros, transacciones y separación de responsabilidades.

### AUD-03 — Frontend

Identificar tecnología real, rutas, pantallas, formularios, navegación, gestión de sesión, consumo de API, validaciones, estados de carga/error, accesibilidad y diseño adaptable. Mapear cada pantalla con su endpoint y requisito. Distinguir pantallas reales de prototipos o datos simulados. Si no existe frontend, declararlo sin inventar componentes.

## 5. Auditoría de base de datos

### AUD-04 — Prisma y PostgreSQL

Localizar todos los archivos schema.prisma y configuraciones relacionadas. Entregar inventario de modelos, campos relevantes, tipos, nulabilidad, defaults, claves primarias, foráneas, relaciones, cardinalidades, enums, índices, restricciones únicas y acciones referenciales. Incluir diagrama ER actual en Mermaid basado exclusivamente en el esquema observado.

Revisar migraciones SQL, orden, dependencias, operaciones destructivas, posibles divergencias entre esquema y migraciones, y compatibilidad con PostgreSQL. No ejecutar prisma migrate dev/deploy/reset, db push, seed ni introspección sobre bases con datos reales. No afirmar que el esquema coincide con una base desplegada sin evidencia autorizada.

### AUD-05 — Adecuación del modelo de datos

Evaluar si el diseño permite representar, sin duplicaciones ni pérdida histórica:

- Persona/agente y usuario de acceso como conceptos diferenciados.
- Designaciones simultáneas, cargos u ofertas académicas, horas cátedra, altas/bajas y situación de revista.
- Institución, sede, carrera, plan, unidad curricular, comisión, ciclo y horarios.
- Licencias vinculadas a múltiples designaciones, catálogo de tipos, artículos y reglas versionables.
- Asistencia, novedades, justificaciones, calendario, cierres y reaperturas auditadas.
- Instrumentos administrativos, adjuntos, constancias, informes y auditoría.

Revisar normalización hasta 3FN donde corresponda, integridad referencial, borrado lógico frente a físico, fechas y zonas horarias, unidades de medida, índices para consultas frecuentes, duplicados y consistencia de estados. No crear tablas por año como solución automática. Proponer cambios conceptuales sin implementarlos y señalar impactos de migración.

## 6. Auditoría funcional y reglas de negocio

### AUD-06 — Personal y designaciones

Comprobar identificación inequívoca del agente, múltiples designaciones, historial de altas/bajas, cargos y horas, cambios de revista, vigencias y referencias legales. Analizar solapamientos y cálculo de carga horaria, incluyendo concurrencia. Tratar el límite de 32 horas como regla pendiente de confirmación institucional, no como restricción universal ya validada.

### AUD-07 — Licencias y permisos

Revisar creación, aprobación, rechazo, cancelación, rectificación e historial, si existen. Evaluar rangos inclusivos, solapamientos por designación, licencias parciales, períodos que cruzan meses/años, días hábiles frente a corridos, códigos y artículos, instrumentos legales, saldos si corresponden y efectos sobre asistencia. Verificar atomicidad e idempotencia. No inventar reglas legales faltantes.

### AUD-08 — Asistencia y cierres

Evaluar registro por agente/designación/fecha/horario, duplicados, tardanzas, retiros, licencias, feriados, paros, justificaciones y totales. Comprobar consistencia entre licencia y asistencia, cierres mensuales, correcciones posteriores y trazabilidad. Distinguir ausencia de registro de inasistencia confirmada.

### AUD-09 — Informes oficiales y constancias

Comparar implementación con los siguientes campos preliminares:

| Informe | Campos y controles a verificar |
|---|---|
| IL-01 | Mes de inicio, oficina/anexo, unidad educativa, folio, DNI, sexo según formulario, apellido/nombre, cargo u horas, situación de revista, código y artículo, instrumento D/R y número, período otorgado y fecha hasta en establecimiento. |
| IL-02 | Identificación institucional y del agente, cargo/horas, situación de revista, código/artículo, instrumento, período; licencias, permisos, inasistencias y sanciones según instructivo. |
| Asistencia mensual | Calendario, designaciones, novedades, totales y observaciones. |
| Constancia de servicios | Agente, cargos/materias, horas, altas/bajas, vigencias e instrumentos. |

Verificar filtros, criterios de inclusión, totales, formatos de exportación, reproducibilidad histórica y permisos. Confirmar formato exacto contra instructivos cuando estén disponibles. No emitir documentos oficiales con datos reales durante la auditoría.

### AUD-10 — Importación histórica

Determinar si existe importador Excel/Word/CSV. Revisar staging, validación de DNI, fechas y códigos, deduplicación, mapeo de carreras/materias, identificación de designaciones, vista previa, errores por fila, idempotencia y reversibilidad. Considerar números de instrumentos convertidos accidentalmente a fechas por Excel y discrepancias de carga horaria. No importar archivos reales.

## 7. Seguridad y privacidad

### AUD-11 — Controles de seguridad

Revisar autenticación, hashing, expiración y revocación de sesiones, recuperación de acceso, roles, autorización por objeto e institución, escalada de privilegios, IDOR, validación DTO, mass assignment, SQL injection en consultas raw, XSS, CSRF según mecanismo de sesión, CORS, rate limiting, gestión de secretos y logs. Revisar adjuntos: tipos, tamaño, autorización y acceso privado. Evaluar dependencias mediante evidencia local; no afirmar ausencia de vulnerabilidades sin escaneo actualizado.

Considerar protección de DNI, información de salud y documentación administrativa bajo Ley argentina 25.326 y normativa aplicable, pendiente de validación especializada. Verificar minimización, auditoría de accesos, retención, eliminación y backups. No incluir datos sensibles en el informe.

Proponer matriz de permisos para administrador, personal administrativo, directivo y docente, diferenciando roles existentes de roles sugeridos.

## 8. Calidad, pruebas y rendimiento

### AUD-12 — Verificación técnica

Inventariar pruebas unitarias, integración, E2E y concurrencia. Registrar cobertura disponible y escenarios ausentes. Inspeccionar scripts antes de ejecutarlos. Si existen condiciones seguras y autorizadas, comprobar compilación TypeScript, lint, validación Prisma y pruebas sin mutar el repositorio ni bases existentes; de lo contrario, indicar comando recomendado y motivo del bloqueo. No utilizar npx si puede descargar paquetes sin autorización.

Escenarios mínimos a evaluar: agente con varias designaciones; altas/bajas históricas; licencias superpuestas y simultáneas; licencias que atraviesan meses; asistencia duplicada; cierre y reapertura; reportes IL-01/IL-02; acceso no autorizado; importación repetida; restauración de backup. Revisar N+1, consultas sin paginación, índices, límites de archivos y operaciones masivas.

## 9. Viabilidad de despliegue de pruebas

### AUD-13 — Vercel + Neon (opción preferida provisional)

Evaluar el entrypoint NestJS, compatibilidad serverless, build, enrutamiento, conexiones Prisma/PostgreSQL, pooling, conexión para migraciones según versión, cold starts, límites de ejecución, filesystem efímero, generación de reportes y tareas programadas. Revisar aislamiento de entornos, variables, CORS, cookies, health check y uso exclusivo de datos sintéticos.

### AUD-14 — Netlify + Supabase (alternativa)

Evaluar los mismos aspectos, incluyendo adaptación a Functions, PostgreSQL y pooler de Supabase, almacenamiento privado si se requiere y compatibilidad con autenticación existente. No asumir que debe reemplazarse Prisma o la autenticación de NestJS por Supabase Auth.

### AUD-15 — Alternativa con backend persistente

Evaluar Vercel + Render + Neon únicamente si las características reales de NestJS requieren procesos persistentes, trabajos largos o una adaptación serverless desproporcionada.

Entregar tabla comparativa de compatibilidad, cambios necesarios, riesgos, costos pendientes de verificar y recomendación fundamentada. Los límites y precios de planes gratuitos deben marcarse como no verificados si no se dispone de documentación vigente. No desplegar ni crear recursos.

## 10. Clasificación de resultados

| Estado | Criterio |
|---|---|
| Verificado | Evidencia de ejecución satisfactoria en entorno autorizado. |
| Implementado sin verificar | Código presente y coherente en revisión estática; ejecución no confirmada. |
| Parcial | Existe implementación, pero faltan componentes o casos necesarios. |
| Defectuoso | Evidencia concreta de incumplimiento o fallo. |
| Ausente | No se encuentra implementación tras revisar el alcance pertinente. |
| No evaluable | Falta acceso, documentación, dependencias o entorno seguro. |
| No aplica | Exclusión justificada. |

| Prioridad | Criterio |
|---|---|
| P0 — Crítica | Riesgo de acceso indebido grave, pérdida/corrupción de datos o bloqueo de un flujo esencial. |
| P1 — Alta | Incumplimiento importante de requisitos, integridad, seguridad o funcionamiento. |
| P2 — Media | Brecha funcional no bloqueante, mantenibilidad o rendimiento. |
| P3 — Baja | Mejoras menores, ergonomía o documentación. |

Separar defectos confirmados, riesgos potenciales y requisitos pendientes. No asignar P0 a una funcionalidad futura únicamente por no existir.

## 11. Formato obligatorio del informe de Codex

Entregar un informe Markdown con estas secciones:

1. Resumen ejecutivo y veredicto sobre estado actual.
2. Alcance, rama/commit, entorno y limitaciones.
3. Arquitectura y árbol relevante del proyecto.
4. Inventario de módulos, endpoints y pantallas.
5. Esquema Prisma actual, relaciones y diagrama ER Mermaid.
6. Migraciones y diagnóstico de integridad de datos.
7. Matriz de cumplimiento RF-01 a RF-16.
8. Hallazgos técnicos y funcionales ordenados P0 a P3.
9. Seguridad y matriz de permisos.
10. Pruebas ejecutadas, resultados y pendientes.
11. Comparativa de despliegue para pruebas.
12. Propuesta conceptual de adecuación de la base de datos.
13. Roadmap de correcciones por etapas y dependencias, sin implementación.
14. Preguntas pendientes para el instituto y documentación faltante.
15. Confirmación de acciones realizadas y ausencia de modificaciones, o declaración explícita de cualquier efecto no previsto.

### Plantilla de matriz de cumplimiento

| ID | Requisito | Estado | Evidencia ruta:línea | Brecha | Prioridad | Validación pendiente |
|---|---|---|---|---|---|---|
| RF-XX | ... | ... | ... | ... | ... | ... |

### Plantilla de hallazgo

- **ID:** H-XXX
- **Prioridad y estado de evidencia:**
- **Componente y ruta:línea:**
- **Descripción y causa:**
- **Impacto:**
- **Escenario de reproducción o evidencia estática:**
- **Corrección conceptual sugerida:**
- **Modelos/endpoints afectados y dependencias:**
- **Criterio de aceptación para futura corrección:**

### Indicadores de avance

Contabilizar requisitos por estado y hallazgos por prioridad. Si se informa porcentaje, usar denominador explícito: requisitos verificados / requisitos aplicables, y mostrar por separado los implementados sin verificar. Los no evaluables no cuentan como verificados. No presentar el porcentaje como garantía de preparación para producción.

## 12. Criterios de aceptación de la auditoría

- [ ] Inventario técnico respaldado por evidencia del repositorio.
- [ ] Todos los requisitos RF-01 a RF-16 clasificados.
- [ ] Modelo Prisma y relaciones actuales documentados.
- [ ] Brechas de integridad, seguridad y funcionalidad priorizadas.
- [ ] Pruebas y limitaciones diferenciadas claramente.
- [ ] Viabilidad de los entornos de pruebas evaluada sin desplegar.
- [ ] Propuesta conceptual y roadmap entregados sin modificar el sistema.
- [ ] Estado Git inicial/final comprobado y efectos declarados.

## 13. Puerta de decisión

Al finalizar, indicar uno de estos estados, con justificación: no evaluable; requiere correcciones antes de pruebas; apto para pruebas aisladas con datos sintéticos; o candidato a evaluación preproductiva. No declarar aptitud para producción basándose solo en revisión estática.

Detenerse después de entregar el diagnóstico. Esperar autorización expresa del propietario antes de implementar, migrar, desplegar o configurar cualquier servicio.
