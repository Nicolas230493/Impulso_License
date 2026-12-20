# SPEC-001B — Cierre de integridad de la base de datos

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 | 19/12/2026  
**Dependencias:** AUD-001 y SPEC-001 (DB-001 a DB-004).  
**Stack:** Node 22, NestJS 11, Prisma 6, PostgreSQL 16, React 19.  
**Estado:** listo para ejecutar por Codex, pendiente de revisión y aceptación.  
**Objetivo:** cerrar técnicamente H-001 y los pendientes de SPEC-001, sin comenzar SPEC-002.

## 1. Contexto y alcance autorizado

El resultado comunicado de SPEC-001 informa 438/438 pruebas unitarias, builds aprobados, validación Prisma, 12/12 migraciones aplicadas en PostgreSQL 16 desechable, prueba de concurrencia con dos conexiones y E2E Secretaría, Ley 647 y Seguridad aprobadas. E2E Smoke conserva un fallo informado como preexistente. H-001 permanece parcial; H-002 está resuelto técnicamente, H-010 en el modelo y H-012 para nuevas emisiones. Quedan pendientes la segmentación de cambios de atributos durante una licencia o planilla y la conciliación histórica. Se informó además una copia accidental de .env retirada sin lectura. Estas son afirmaciones del informe previo, no verificaciones independientes de este documento.

Al ejecutar esta especificación, Codex queda limitado a cambios locales, nuevas migraciones y pruebas en un entorno aislado con datos exclusivamente sintéticos. No modificar bases existentes, hacer push, desplegar, crear recursos cloud ni utilizar expedientes reales. No editar las migraciones históricas ni revertir cambios ajenos. No empezar SPEC-002. La creación de este archivo no implica ejecución ni autorización de producción.

### Mapa de requisitos

| ID | Requisito | Prioridad | Relación |
|---|---|---|---|
| DB-005 | Segmentación temporal de licencias y planillas | P1 | H-001, DB-001/004 |
| DB-006 | Conciliación de historiales ambiguos | P1 | H-001, DB-001/003 |
| DB-007 | Diagnóstico y resolución de E2E Smoke | P1 | Regresión y calidad |
| DB-008 | Aislamiento de entornos y secretos | P1 | Seguridad preventiva |
| DB-009 | Verificación integral y cierre | P1 | H-001/002/010/012 |

No ampliar innecesariamente el modelo de datos: los nombres propuestos son conceptuales; reutilizar las entidades y servicios existentes.

## 2. R0 — Preparación segura y línea base

Antes de copiar archivos, iniciar servicios o correr pruebas, aplicar DB-008.

1. Registrar rama, commit, estado Git y diff de trabajo; inventariar archivos de SPEC-001 sin sobrescribirlos. Leer SPEC-001_RESULTADO.md si existe, schema.prisma, las migraciones y las pruebas. El commit AUD-001 (3eef46dd66fae29caaed694b93c38cdb00379bee) es referencia histórica, no un objetivo de checkout sobre la rama de trabajo.
2. Inspeccionar lectores y escritores de PeriodoDesignacion, Designacion, SolicitudLicencia, su tabla de vinculación, Horario, Asistencia, planillas, reemplazos, importaciones, saldo y documentos emitidos. Registrar rutas/líneas y contratos; verificar restricciones y mecanismos de bloqueo de SPEC-001.
3. Inventariar reportes que toman valores actuales, fechas de inicio o cierre como si representaran todo un intervalo. Distinguir consultas operativas, cálculos administrativos y versiones oficiales emitidas.
4. Ejecutar la línea base disponible con Node 22 y PostgreSQL 16 aislado. Registrar número efectivo de migraciones y pruebas, logs redactados y resultado del Smoke. No asumir que los números anteriores son aún idénticos.
5. Si existen discrepancias respecto del informe, documentarlas. Si una tarea implica decisiones institucionales no confirmadas, implementar únicamente la infraestructura técnica segura y marcar la decisión pendiente.

## 3. DB-005 — Segmentación temporal por vigencia laboral

### 3.1 Dominio y modelo

Mantener una sola solicitud de licencia con su identidad, tipo, fechas, autorizaciones y documentos. Relacionarla con las designaciones afectadas a través de los vínculos existentes; cada vínculo puede cubrir varios períodos laborales.

Usar PeriodoDesignacion como fuente canónica. Crear una proyección de tramos o, si hace falta persistencia, adaptar el vínculo existente o incorporar un modelo conceptual TramoLicenciaDesignacion. Justificar la alternativa. No crear otra fuente editable de revista, horas o fechas. Para resultados emitidos, preservar una instantánea inmutable basada en una revisión histórica identificable.

| Dato de tramo | Condición |
|---|---|
| Solicitud y vínculo de designación | Referencias válidas, mismo agente e institución |
| Período/revisión laboral | Referencia inequívoca a la versión fuente |
| Desde/hasta | DATE inclusivas, ambas presentes para tramo finito |
| Revista, horas, cargo y contexto académico | Derivados de la vigencia o snapshot de emisión, no de los valores actuales |
| Estado de resolución | Resuelto o pendiente por falta de cobertura/conflicto |
| Procedencia y versión | Trazabilidad para rectificaciones y auditoría |

Los segmentos pendientes sin período acreditado se representan como incidencias de conciliación y/o resultados explícitos de proyección; no inventar un PeriodoDesignacion para completar cobertura. No duplicar campos del vínculo principal sin necesidad de conservar una instantánea.

### 3.2 Algoritmo de segmentación

- Usar intervalos administrativos inclusivos [inicio, fin] y fechas civiles; aplicar la semántica de SPEC-001 o documentar si la implementación auditada difiere. Fin laboral nulo = intervalo abierto.
- Para cada vínculo seleccionado, intersectar el rango de licencia con cada período válido, y, si corresponde, con el rango explícito del vínculo. Con inicio L1, fin L2, inicio P1, fin P2: desde = max(L1,P1); hasta = min(L2,P2) (P2 abierto no limita). Emitir tramo solo si desde <= hasta.
- Separar en una frontera cada cambio de período, incluso si atributos visibles coinciden, para conservar procedencia. Ordenar de forma determinista; no solapar tramos para una misma designación dentro de una revisión.
- Detectar huecos, referencias incoherentes y períodos contradictorios antes de aprobar/reportar. Nunca extender automáticamente la vigencia, eliminar el tramo no cubierto ni asignar el cargo vigente de hoy. Mostrar cobertura parcial y bloquear la operación definitiva que dependa de datos desconocidos. Permitir borradores y revisión autorizada.
- Si se consultan planillas mensuales, intersectar también con la ventana del mes. Fijar zonas horarias solo para presentación y auditoría, no convertir DATE en instantes locales que desplacen un día.
- Evitar iterar por cada día cuando basta un cálculo de intervalos. Validar rangos grandes y paginar consultas.

**Caso sintético de referencia** (sin implicar una regla normativa):

| Período laboral | Revista | Horas | Licencia solicitada | Tramo |
|---|---|---:|---|---|
| 01/03–15/03 | Interino | 12 | 10/03–20/03 | 10/03–15/03: 6 días |
| 16/03–31/03 | Titular | 18 | 10/03–20/03 | 16/03–20/03: 5 días |

Resultado: una solicitud, dos tramos, 11 días corridos únicos, no 22 ni dos solicitudes. Las cuantías de saldos, días hábiles, horas efectivamente afectadas y efectos legales dependen del régimen existente; no introducir una fórmula nueva.

### 3.3 Consistencia con decisiones, saldos y edición retroactiva

- Centralizar cálculo, permisos y acceso a los períodos en un servicio de dominio usado por solicitudes, historial, documentos y planillas. Todos los escritores relevantes deben usar el protocolo de concurrencia de SPEC-001.
- Mantener flujos existentes de presentación, autorización, partición, interrupción, reencuadre, reemplazos y anulación. Separar estado de la licencia del estado de resolución temporal.
- No volver a descontar saldos, generar sustituciones o enviar notificaciones por cada tramo. Para licencias de varias designaciones aplicar la regla vigente de cómputo (por agente o cargo); verificar que no se duplique donde corresponde cómputo único.
- Si la vigencia cambia mientras se aprueba una licencia, resolver dentro de una transacción con bloqueo consistente o aislamiento Serializable y reintentos acotados; evitar datos calculados con versiones divergentes. Aplicar FK, unicidad y restricciones SQL respaldadas por migraciones cuando corresponda.
- Una rectificación posterior de períodos puede recalcular borradores/proyecciones vigentes e identificar solicitudes aprobadas afectadas. No reescribir silenciosamente decisiones aprobadas, saldos o documentos emitidos. Crear incidencia de revisión y, al autorizar rectificación administrativa, registrar versión anterior/nueva y ajustes transaccionales compensatorios si proceden.
- Recalcular de manera idempotente; ante pérdida de cobertura por baja retroactiva, marcar la inconsistencia y conservar lo aprobado originalmente. Evitar eliminación física de revisiones referenciadas.
- No inferir de una planilla mensual importada las fechas de clases o faltas individuales. Mantener precisión mensual cuando la fuente únicamente informa totales.

### 3.4 API, UI y compatibilidad documental

Ampliar DTO/respuestas existentes con tramos, cobertura y advertencias de forma compatible. Ofrecer vista previa de tramos por designación, fecha, revista y carga; indicar períodos no acreditados y diferencias entre historial consultado y documento emitido. Validar autorización en servidor y pertenencia institucional, no en el frontend solamente.

Los instructivos IL-01/IL-02 relevados toman como referencia el mes de inicio de la licencia y requieren información de cargo/horas y revista. IL-01 distingue fecha hasta de Reconocimientos Médicos y fecha hasta concedida por establecimiento. Conservar estos conceptos separados si existen; no dividir informes oficiales automáticamente por mes o tramo ni decidir cómo se imprime un cambio de revista sin confirmación institucional. Para esta etapa generar datos temporales internos verificables, y bloquear emisión cuando un dato obligatorio histórico sea ambiguo. La certificación de formatos y reglas de inclusión corresponde a SPEC-004.

**Aceptación DB-005:** el caso anterior y cruces de mes, año, bisiesto, períodos abiertos, huecos, múltiples designaciones y rectificaciones funcionan sin pérdidas, duplicación de efectos ni cambios silenciosos de snapshots.

## 4. DB-006 — Conciliación de datos históricos

### 4.1 Registro de incidencias

Reutilizar la conciliación de importaciones implementada en SPEC-001. Si falta capacidad, extenderla o crear una entidad conceptual IncidenciaConciliacion con:

- Identidad y ámbito institucional; entidad afectada y categoría; identificador de fuente, hoja/página/fila si disponible, hash estable, lote y registro original protegido.
- Valores candidatos, dato requerido, motivos de discrepancia, evidencia de origen, estado, versión y timestamps.
- Responsable de revisión y, cuando corresponda, autorizante, motivo de resolución, instrumento/documento acreditante y cambio resultante.

Categorías mínimas: fechas ausentes/incompatibles, solapamientos, DNI contradictorio, horas ambiguas, asignaciones duplicadas, revista/instrumento desconocido, oferta no identificada y referencias interinstitucionales incompatibles. No tomar automáticamente coincidencias de nombre o número parecido como identidad.

Estados conceptuales: PENDIENTE, EN_REVISION, RESUELTA, DESCARTADA_JUSTIFICADA. Conservar historial de transiciones. La ausencia de evidencia no equivale a descarte ni resolución. Reapertura motivada si aparece nueva evidencia.

### 4.2 Flujo administrativo

1. Detectar mediante diagnóstico determinista y vista previa no mutante.
2. Deducir solo transformaciones inequívocas (por ejemplo, quitar separadores válidos de DNI sin alterar los dígitos). Mantener valor original y no hacer fusiones basadas únicamente en normalización.
3. Enviar casos ambiguos a bandeja filtrable por tipo, institución y estado. Mostrar los campos pertinentes, sin replicar datos médicos en la incidencia.
4. Secretaría revisa y propone una resolución respaldada por fuente; exigir permiso específico para aplicar rectificaciones laborales. Si la institución exige doble aprobación, permitirla mediante circuito configurable, no inventar roles.
5. Aplicar mediante los servicios canónicos de altas, bajas, rectificación y carga. Confirmar versión esperada, ejecutar transacción y auditoría; impedir aplicar la misma resolución dos veces o sobrescribir una decisión concurrente.
6. Reevaluar dependencias (licencias, planillas, constancias, horas), registrar las que necesitan revisión y notificar sin datos sensibles en mensajes.
7. Para reversión, usar rectificación compensatoria auditada, nunca borrar evidencia histórica ni sobrescribir informes emitidos.

La huella de incidencia debe ser estable por ámbito, registro/fuente y clase de conflicto; reejecutar diagnóstico o reimportar una fuente no duplica casos sin cambios. Un dato corregido no debe reabrir incidencias automáticamente sin una nueva contradicción. Registrar cambios y decisiones humanas, no resolver por orden de llegada de archivos.

### 4.3 Reglas de trazabilidad y privacidad

Diferenciar fecha de vigencia, fecha de registro y fecha de aprobación. No usar enero 1, fecha actual, cero horas ni revista por defecto como sustitutos de información ausente. Conservar las filas de origen bajo acceso restringido y no copiar información real a fixtures. Los modelos de 2025 fueron aportados como ejemplos, no como históricos autorizados.

**Aceptación DB-006:** crear, revisar, resolver, reabrir y consultar incidencias mediante permisos; doble ejecución no duplica; una caída entre cambios no deja datos parciales; dos revisores no pueden aplicar resoluciones incompatibles; una ambigüedad sin evidencia continúa pendiente y bloquea el uso definitivo de su información. No se exige conciliar expedientes reales en esta etapa.

## 5. DB-007 — Smoke E2E reproducible y corregido

### 5.1 Diagnóstico

- Obtener de SPEC-001_RESULTADO.md el escenario fallido o reproducirlo con el runner existente (por ejemplo smoke.e2e.mjs si se confirma la ruta). Registrar comando, entorno, precondiciones, assertion esperada/observada, código de salida y traza redactada.
- Si hace falta comprobar si existía antes, reproducir con la base AUD-001 o el commit previo a SPEC-001 en un directorio aislado construido desde archivos permitidos y una base distinta. No hacer checkout destructivo ni copiar secretos. Si no hay evidencia suficiente, clasificar origen como indeterminado.
- Diferenciar defecto funcional, datos de prueba incompatibles, estado compartido entre suites, arranque de servicios, dependencia externa, regresión y HTTP 429 por rate limiting.
- No atribuir automáticamente un fallo a los límites de solicitudes por las pausas observadas en suites anteriores.

### 5.2 Corrección y aceptación

Corregir la causa raíz dentro del alcance de integridad/Smoke. Si es un problema del arnés, aislar datos y sesiones, utilizar health/readiness con timeout, fixtures deterministas y control de reloj o espera acotada basada en la política real. Probar rate limiting por separado con configuración representativa y mantener los controles de producción intactos. No deshabilitar seguridad, eliminar assertions, omitir pruebas, aumentar timeouts indiscriminadamente ni esconder fallos con reintentos.

Si el defecto confirmado excede el alcance, documentar reproducción, impacto y propuesta; solicitar autorización para una corrección separada. El cierre técnico continúa bloqueado hasta resolución o excepción explícita del propietario que no comprometa integridad/seguridad ni flujos esenciales. No convertir una excepción en resultado aprobado.

**Aceptación DB-007:** Smoke pasa en dos ejecuciones independientes con fixtures limpios; las suites existentes siguen aprobadas y un escenario negativo demuestra que el rate limiting y permisos siguen activos. Si no pasa, informar el fallo exacto y no marcar DB-007 resuelto.

## 6. DB-008 — Entorno desechable y tratamiento preventivo del .env

La copia accidental reportada no demuestra exposición ni lectura. Tratarla como incidente preventivo y limitar la investigación a evidencia de nombres/rutas, estado, permisos, configuración y artefactos; nunca imprimir secretos ni examinar valores del .env real.

- Crear entorno temporal por lista positiva de archivos necesarios (incluyendo cambios locales autorizados), excluyendo .env reales y variantes, llaves, certificados privados, dumps, uploads, cachés, logs y artefactos sensibles. No copiar todo el repositorio sin filtro ni usar symlinks que apunten a archivos reales.
- Revisar si subsisten copias, archivos versionados, diffs, historial Git, logs, artefactos CI o imágenes que pudieran contener credenciales. Los escaneos automatizados deben redactar valores y reportar solo clasificaciones/ubicaciones. No enviar archivos a servicios externos. No reescribir historial ni eliminar archivos ajenos. Si un ámbito no es accesible, dejarlo como no verificado.
- Si se confirma exposición, informar de inmediato sin reproducir valores y solicitar rotación/revocación por el responsable; si no puede descartarse, indicar incertidumbre y recomendar revisión. No rotar credenciales de producción ni tocar cuentas externas en esta ejecución.
- Usar variables sintéticas únicas, archivos de configuración generados para pruebas y volumen/red separados. No heredar DATABASE_URL, DIRECT_URL, claves JWT, SMTP, storage ni otros secretos reales. Revisar scripts prisma, CI, compose, tests y tareas programadas para prevenir conexiones accidentales.
- Implementar guard de destino para comandos destructivos/migraciones de pruebas: verificar nombre exacto, host/puerto permitido, usuario limitado y marcador inequívoco de base efímera antes de ejecutar; fallar de forma cerrada si falta cualquier comprobación. No basarse solo en NODE_ENV=test o en un sufijo del nombre.
- Evitar acceso a servicios cloud, notificaciones reales y webhooks. Usar dobles locales o transportes de prueba. Aplicar permisos de archivos restrictivos, sanear logs y eliminar únicamente recursos temporales creados por la ejecución; verificar limpieza.
- No introducir .env de pruebas, dumps ni archivos de secretos en commits; conservar ejemplos sin valores sensibles. Añadir pruebas del guard y documentar arranque reproducible.

**Aceptación DB-008:** evidencia redactada de aislamiento y limpieza, guard rechaza destinos no permitidos antes de conectar/mutar, credenciales sintéticas únicamente, ninguna evidencia conocida de secretos en nuevos artefactos. Si existe riesgo de exposición no resuelto, declararlo y no habilitar despliegue.

## 7. DB-009 — Migraciones, integridad y cierre

### 7.1 Estrategia de migración (R1)

Conservar las 12 migraciones reportadas, verificando la cantidad real. Si se requieren cambios, crear migraciones SQL nuevas mediante estrategia expandir → conciliar/backfill → validar → restringir. No usar db push en reemplazo de migraciones ni modificar migraciones aplicadas.

- Inventariar objetos, FK, restricciones, triggers, datos legacy y consumidores. Definir camino de actualización desde el estado posterior a SPEC-001.
- Añadir estructuras compatibles, preservando IDs y referencias. Backfill únicamente con evidencia suficiente y procedencia, con ejecución idempotente (no confundir con reejecutar manualmente una migración SQL aplicada).
- Si existe materialización de tramos, generar versiones a partir de períodos acreditados; no reconstruir como definitivos tramos históricos cuya fuente cambió o no existe. Preservar decisiones y documentos anteriores.
- Mantener filas no conciliadas en su representación histórica/área de revisión; no violar FK ni inventar referencias para satisfacer NOT NULL. Diseñar restricciones sobre registros acreditados y no permitir que pendientes se utilicen como válidos.
- Preflight debe reportar inconsistencias, conteos y conflictos. No endurecer restricciones destructivamente mientras persistan conflictos incompatibles; documentar fase pendiente.
- Probar instalación limpia y upgrade desde las migraciones de SPEC-001, con escenarios inequívocos y contradictorios sintéticos. Validar conservación de IDs, conteos por estado, ausencia de huérfanos, snapshots y atomicidad ante fallos.
- Revisar restricciones de intervalos, pertenencia institucional, idempotencia y concurrencia de lectores/escritores. En caso de restricciones SQL fuera del schema Prisma, conservarlas explícitamente en migraciones y documentar verificación de su existencia.
- Preparar procedimiento de backup/restauración y forward-fix; ensayar recuperación en PostgreSQL desechable. No prometer rollback SQL automático cuando pueda perder historia o evidencia.

### 7.2 Implementación R2

Aplicar DB-005/006 con sus servicios, API, UI y auditoría; cerrar DB-007 dentro de su alcance y consolidar DB-008. Actualizar documentación de invariantes, diagrama ER y contratos. Mantener compatibilidad con lectores de asistencia, solicitudes, importaciones, reemplazos y documentación. No desarrollar cierres mensuales, calendario integral ni reescribir el importador global en esta etapa.

### 7.3 R3 — Matriz mínima de pruebas obligatorias

Ejecutar en Node 22 con PostgreSQL 16 real y dos conexiones independientes para carreras transaccionales; mocks no sustituyen pruebas de BD.

| ID | Escenario sintético | Resultado esperado |
|---|---|---|
| B01 | Licencia 10–20/03 con cambio 16/03 | 2 tramos (6 y 5 días), una solicitud |
| B02 | Licencia dentro de un período | 1 tramo correcto |
| B03 | Último día, primer día y períodos contiguos | Sin duplicar ni omitir frontera |
| B04 | Cruce de mes/año y 29 de febrero | Intersección exacta y proyección mensual correcta |
| B05 | Período laboral abierto y licencia finita | Fin de tramo limitado por licencia |
| B06 | Hueco o período desconocido | Incidencia explícita; sin aprobar/emisión inconsistente |
| B07 | Licencia para varias designaciones | Tramos independientes; sin duplicar cómputos según régimen |
| B08 | Dos operaciones simultáneas sobre periodo y autorización | Estado coherente o conflicto reintentable; no escritura parcial |
| B09 | Rectificación retroactiva de licencia aprobada | Revisión auditada; decisión/saldo no sobrescritos |
| B10 | Documento ya emitido y cambio posterior | Contenido y hash original conservados |
| B11 | Anulación, interrupción o reencuadre | No duplica ajustes ni notificaciones; flujo previo preservado |
| B12 | Planilla con totales mensuales sin fechas | No inventa eventos diarios |
| B13 | Fecha o identidad ambigua importada | Pendiente, sin alta ficticia ni merge automático |
| B14 | Diagnóstico o carga repetida | No duplica caso o cambio |
| B15 | Resolución concurrente por dos revisores | Una aplicación válida; conflicto explícito a la otra |
| B16 | Aplicación falla a mitad de transacción | Rollback total y estado de incidencia consistente |
| B17 | Revisión/reapertura sin permisos y acceso cruzado | Rechazado sin fuga de datos |
| B18 | Instalación limpia y upgrade sintético | Migraciones aprobadas; IDs e historia preservados |
| B19 | Backfill repetido y datos contradictorios | Sin duplicados, conflictos reportados |
| B20 | Destino de BD incorrecto o marcador ausente | Guard bloquea antes de modificar |
| B21 | Simulación segura de archivo sensible excluido | No llega al directorio temporal ni logs |
| B22 | Smoke dos veces con entorno limpio | Ambos resultados satisfactorios |
| B23 | Rate limiting y autorización negativa | Controles efectivos |
| B24 | Carga horaria concurrente de SPEC-001 | No se elude la política configurada |
| B25 | Plan y constancia versionados | Sin regresión en DB-003/004 |
| B26 | Restauración desde backup sintético | Integridad e historia validadas |
| B27 | Regresión E2E Secretaría, Ley 647 y Seguridad | Aprobadas; sin omisiones |
| B28 | Error de recomputación / rectificación repetida | Sin efectos duplicados |

Ejecutar la suite completa (baseline comunicado 438 unitarias), builds backend/frontend, comprobación TypeScript, prisma validate, generación de cliente, migraciones y todos los escenarios E2E disponibles. Registrar totales actuales con aprobados, fallidos, omitidos y bloqueados; justificar cualquier variación respecto de 438. No eliminar pruebas existentes para alcanzar verde.

## 8. Decisiones institucionales pendientes

No suponer que este SPEC define normativa oficial. Registrar cuestiones y propietario de decisión:

| Pregunta | Política provisional segura |
|---|---|
| ¿Cómo se imprime una licencia con cambio de revista/horas en IL-01/IL-02? | Tramos internos, no emitir una clasificación oficial ambigua |
| ¿Qué sucede si la licencia cruza la baja o un intervalo sin vigencia? | Mostrar cobertura y marcar revisión; no extender ni cancelar automáticamente |
| ¿El límite 32 aplica a institución o conjunto de establecimientos, y qué excepciones existen? | Conservar la política configurable de SPEC-001; advertir cuando la regla no se haya confirmado |
| ¿Qué artículos admiten alcance parcial y cómputo por agente o cargo? | Conservar catálogo/reglas existentes; no duplicar consumo por segmentación |
| ¿Quién puede acreditar/rectificar datos históricos? | Permiso específico y auditoría; no ampliar privilegios por conveniencia |

La capacidad técnica de gestionar una ambigüedad no acredita que los datos institucionales reales estén conciliados. La formación de expedientes reales y la validación documental formal requerirán autorización posterior.

## 9. Entregables y criterios de salida

Codex deberá entregar docs/SPEC-001B_RESULTADO.md con:

1. Resumen ejecutivo, commit y estado Git inicial/final, alcance y decisiones de diseño.
2. Matriz DB-005 a DB-009 y H-001/H-002/H-010/H-012 con resultado (RESUELTO, PARCIAL, BLOQUEADO), evidencia archivo:línea y pruebas asociadas.
3. Modelo ER y contratos actualizados, algoritmos de segmentación y ejemplos sintéticos.
4. Migraciones nuevas (si existen), preflight, conteos, incidencias de datos sintéticos, validación SQL y recuperación.
5. Reporte Smoke: causa, prueba de antigüedad si disponible, cambios y dos resultados independientes.
6. Reporte de seguridad redactado, alcance de búsqueda de posibles copias .env y limpieza confirmada / incertidumbres.
7. Tabla B01–B28, resultados completos, comandos y versiones; reportar también fallas y limitaciones.
8. Archivos modificados, riesgos residuales, decisiones institucionales pendientes y recomendación de siguiente paso.

### Puerta de cierre técnico

- [ ] H-001 técnicamente resuelto: fuente canónica consistente, segmentación e incidencias seguras, sin duplicar efectos o falsear historia.
- [ ] DB-005 a DB-009 resueltos con evidencia y sin regresiones de SPEC-001.
- [ ] PostgreSQL 16: instalación limpia, upgrade, pruebas de integridad, concurrencia y restauración aprobadas.
- [ ] Smoke reproducido y corregido; suites críticas, builds y Prisma aprobados.
- [ ] Entorno aislado, secretos protegidos y limpieza documentada.
- [ ] Datos ambiguos identificados y excluidos de operaciones definitivas hasta acreditación; ningún pendiente real se declara resuelto por inferencia.
- [ ] Riesgos P1 de integridad o seguridad no pendientes; cualquier bloqueo se declara abiertamente.

Si falta evidencia obligatoria o existe un bloqueo técnico, mantener SPEC-001/001B abiertas. Si todos los criterios técnicos se satisfacen pero requiere validación institucional o conciliación real, declarar «cierre técnico propuesto; aceptación institucional pendiente», sin certificar producción. El propietario debe revisar el informe y autorizar explícitamente SPEC-002.

## 10. Instrucción de ejecución para Codex

Aplicar DB-008 preventivamente, ejecutar R0 y luego R1, R2 y R3. Resolver dependencias en orden, continuar tareas independientes seguras ante bloqueos y solicitar aclaración cuando sea necesaria una decisión irreversible o normativa. No modificar el stack, no incorporar servicios cloud, no desplegar, no hacer push ni tocar bases reales. Entregar el informe y detenerse. No implementar SPEC-002 hasta nueva autorización.
