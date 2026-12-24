# SPEC-009 — Auditoría integral y diagnóstico de preparación institucional

**Producto:** Impulso License — Impulso Digital SGO  
**Institución de referencia:** IES Juan Mantovani  
**Fecha de propuesta:** 24/12/2026  
**Versión:** 1.0  
**Modo:** AUDITORÍA, NO IMPLEMENTACIÓN  
**Stack esperado:** NestJS, Prisma, PostgreSQL, React/TypeScript. Confirmar versiones y arquitectura reales.  
**Responsable de ejecución:** Codex en el repositorio actualizado.  
**Resultado esperado:** informe completo, verificable, con hallazgos, pruebas, matriz de cumplimiento y recomendación de próximos pasos.

## 1. Objetivo y preguntas que debe responder

Determinar cómo quedó el proyecto después de las adecuaciones anteriores, qué funciona realmente, qué está incompleto, qué regresiones aparecieron y qué falta para una prueba controlada en el instituto y, posteriormente, una implementación real.

Responder con evidencia:

1. ¿Se puede instalar, migrar, ejecutar y mantener el sistema de manera reproducible?
2. ¿Qué requisitos de las SPEC anteriores se implementaron y cuáles siguen abiertos?
3. ¿La estructura académica, el historial laboral, la asistencia y las licencias mantienen integridad ante concurrencia, rectificaciones y cierres?
4. ¿El nomenclador y el flujo de licencias funcionan desde los perfiles reales, especialmente Secretaría?
5. ¿Los informes, constancias y documentos corresponden a los datos e historial y cuentan con evidencia normativa, o solo son vistas de prueba?
6. ¿La importación histórica es segura, trazable, idempotente y usable?
7. ¿Existe seguridad suficiente, y se preservan los datos tras reinicio y restauración?
8. ¿Puede una persona completar una jornada administrativa sin depender de un desarrollador?
9. ¿Qué versión se puede considerar apta para demo, piloto institucional o producción, y qué impedimentos existen para cada una?

No preparar una nueva funcionalidad como sustituto de la auditoría. No declarar aprobado un requisito únicamente porque aparece en un README o porque una suite general está verde.

## 2. Alcance, fuentes y límites de autorización

### 2.1 Fuentes

- Repositorio actualizado: schemas Prisma, migraciones y SQL, código, pruebas, configuración, documentación, informes anteriores, seeds, scripts y lockfiles.
- SPEC de auditoría inicial y SPEC-001, 001B, 002, 003, 004, 004B, 005, 005B, 006, 007 y 008. Inventariar los archivos realmente disponibles, versiones, informes y dependencias. Si faltan, declarar la brecha y solicitar copia; no reconstruir su contenido de memoria. Si existen otras SPEC posteriores, incorporarlas sin alterar el alcance de auditoría.
- Fixture sintético DATOS_INICIALES_IMPULSO_LICENSE.json y guía de carga; verificar versión y compatibilidad real. Si no están en el repo, solicitar al propietario o usar fixtures de pruebas existentes.
- Fuentes institucionales previamente compartidas: Observaciones, planilla modelo, instructivos IL-01/02, catálogos y constancias. Para auditoría normativa, exigir evidencia documental autorizada y de vigencia; no utilizar datos de personas reales para pruebas. No asumir que el catálogo demo es oficial.

### 2.2 Baseline histórico, no resultado actual

Se informó anteriormente Node 22, PostgreSQL 16, 481/481 pruebas unitarias, 256/256 verificaciones E2E, builds correctos y 19 migraciones aplicadas, con actualización y restauración en entorno de prueba. En un momento previo se informó un fallo Smoke y un HTTP 400 en aplicación de importación por falta de clave/planHuella; más tarde se reportaron dificultades de selección de tipos de licencia y temporalidad de la demo. No asumir que persisten ni que fueron resueltos: volver a comprobar en el commit actual.

Registrar cambios de número o composición de suites: los totales históricos no son una meta fija. Distinguir tests, assertions, escenarios manuales, skips, retries, flaky y fallos. No atribuir avances a 004B/005B/006/007/008 sin evidencia.

### 2.3 Límites

- No editar código, migraciones, seeds, pruebas versionadas, lockfiles, ramas, configuración del proyecto ni informes preexistentes. No corregir fallos durante la auditoría. Puede crearse un informe nuevo fuera del repositorio o en una carpeta de auditoría expresamente autorizada.
- No realizar commit, push, merge, deploy, contratación de infraestructura ni cambios en cuentas externas. No acceder a producción ni a datos/credenciales reales. No ejecutar reset, drop, truncate ni restauraciones sobre una base existente.
- Ejecutar comprobaciones que requieran escritura exclusivamente contra PostgreSQL desechable local, archivo o volumen de prueba aislado y copia de trabajo controlada. Las pruebas de demo persistente se harán en ambiente de auditoría dedicado, no en la demo del operador sin autorización.
- Antes de ejecutar scripts o tests, leer su comportamiento: comprobar destino, dependencias, hooks, seed/reset y efectos externos. Configurar allowlist de host/base y fail-closed. No copiar .env ni dumps reales al entorno temporal; crear variables de prueba nuevas. No revelar valores secretos, tokens o datos clínicos en logs o informes.
- Usar únicamente documentación y archivos autorizados. Las pruebas de seguridad deben dirigirse a esta instalación aislada, con cuentas/objetos sintéticos y tráfico acotado; no escanear servicios externos ni infraestructura de terceros.
- Si no puede asegurarse aislamiento o no hay PostgreSQL real, limitarse a análisis estático seguro, reportar BLOQUEADO y pedir condiciones necesarias. No sustituir PostgreSQL por SQLite para afirmar integridad PostgreSQL.
- No inventar normas, fechas, artículos de Ley 647, cupos, equivalencias horarias, criterios de cierre ni firmas. No producir documentación oficial ni concluir cumplimiento legal sin validación competente.

## 3. R0 — Inventario y reproducibilidad

1. Identificar directorio raíz, estructura real, monorepo/workspaces, rama, commit exacto, modificaciones locales de entrada y fecha/hora. No revertir cambios del usuario.
2. Inventariar módulos, rutas/pantallas, API, DTO, servicios, guards, jobs, almacenamiento, dependencias externas, Docker/Compose/CI y flujos de arranque. Señalar lo presente, lo parcialmente implementado y lo ausente.
3. Registrar versiones de SO/runtime, gestor de paquetes, PostgreSQL, Prisma y dependencias relevantes, a partir de salida real. Usar lockfiles; no actualizar dependencias como parte de la auditoría.
4. Revisar AGENTS/README y scripts; identificar comandos exactos de instalación, build, lint, typecheck, pruebas, Prisma y arranque. Si algún comando no existe, indicar N/A o carencia, sin inventar un comando exitoso.
5. Preparar copia aislada excluyendo .env, secretos, adjuntos, dumps, node_modules y datos reales. Instalar dependencias solo allí si hace falta. Reutilizar entorno controlado cuando sea seguro; verificar identidad de BD antes de migrar.
6. Registrar estado de partida y final del repositorio: demostrar que no se modificaron archivos ni cambios del usuario; evitar limpiarlos o restaurarlos automáticamente.
7. Verificar disponibilidad de navegador real para E2E, conectividad local, permisos de DB, almacenamiento y herramientas de backup; documentar limitaciones y modo de ejecución.

**Entrega R0:** mapa de arquitectura, inventario de módulos/roles/entornos, lista de SPEC e informes encontrados y plan de pruebas con precauciones.

## 4. Matriz obligatoria de trazabilidad

Leer cada requisito contra su definición original, no solo los resúmenes de esta tabla. Enumerar todos los IDs y criterios de aceptación disponibles, con una fila por requisito (incluidos nuevos requisitos encontrados en informes). Revisar regresiones cruzadas.

| SPEC | Familia de requisitos a contrastar |
|---|---|
| 001 | DB-001 a DB-004: vigencias, horas, estructura académica y snapshots |
| 001B | DB-005 a DB-009: segmentación, conciliación, Smoke, entorno y migraciones |
| 002 | ASI-001 a ASI-005: obligaciones, registro/rectificación, calendario, conciliación y consultas |
| 003 | LIC-001/002 y CIE-001 a CIE-003: catálogo, autorización, cierre, reapertura y consolidación |
| 004 | DOC-001 a DOC-005: contratos IL, validación, planillas, emisión y frontend |
| 004B | DOC-006 a DOC-010: fuentes, catálogo, control de emisión, reproducibilidad y pruebas |
| 005 | IMP-001 a IMP-005: fuentes, extracción, staging, aplicación, compensación |
| 005B | IMP-006 a IMP-010: contrato, estado UI, idempotencia, errores y protección |
| 006 | SEG-001 a SEG-003 y CAL-001 a CAL-003: seguridad, CI, rendimiento, backup |
| 007 | INF-001 a INF-006: arquitectura y entorno, Prisma, storage, jobs y autorizaciones |
| 008 | FUN-001 a FUN-005 y guion UAT: licencias, Secretaría, datos demo, persistencia |

Columnas obligatorias de la matriz: SPEC, ID, exigencia, implementación (archivos:líneas y símbolos), prueba/escenario, resultado técnico, validación de usuario, acreditación institucional si aplica, evidencia, severidad y hallazgo asociado. Evitar estados genéricos como «listo» sin distinguir esas dimensiones.

## 5. AUD-01 — Arquitectura, código y calidad de ingeniería

- Verificar compilación backend/frontend, Prisma validate/generate, TypeScript y lint según scripts existentes. Revisar warnings, imports obsoletos y discrepancias del contrato API.
- Examinar organización de módulos NestJS, dependencias/ciclos, separación controlador/servicio/DTO, transacciones, gestión de errores, inyección de dependencias y configuración. En React, revisar rutas, estado, consultas, tipos, manejo de errores y separación de componentes.
- Localizar lógica de negocio duplicada, escrituras directas que eluden servicios canónicos, validaciones solo en frontend, tipos permisivos y condiciones de carrera. Distinguir fallo demostrable de mejora de mantenibilidad.
- Evaluar madurez de tests (unitarios/integración/E2E), fixtures realistas, cobertura de rutas de riesgo, skips, mocks excesivos, pruebas que pasan sin verificar persistencia, CI reproducible y errores ignorados.
- Revisar dependencias directas/transitivas, versiones fijadas y alertas de seguridad disponibles. Si se necesitan datos actuales, consultar fuentes oficiales bajo acceso autorizado; si no hay acceso, reportar no verificado, no afirmar que están al día.
- Entregar mapa de componentes y flujos, áreas de deuda técnica y riesgos asociados.

## 6. AUD-02 — Base de datos, migraciones e integridad

### 6.1 Esquema y modelo

Inventario detallado actual: modelo/tabla, campos, tipos, nulabilidad, PK/FK, ON DELETE, UNIQUE/CHECK, índices, defaults, enums, relación, cardinalidad y uso efectivo. Incluir restricciones e índices SQL no reflejados en schema.prisma. Generar un ERD (Mermaid), con nivel general y detalle en dominios críticos. Revisar normalización y duplicación de fuentes de verdad, referencias opcionales indebidas, valores huérfanos, borrado en cascada, registros de auditoría inmutables y límites de consulta.

Verificar aislamiento por institución/sede y alcance real del monoinstituto o multiinstituto, según el código. No exigir multiinstituto como funcionalidad nueva si no está especificado, pero sí que el permiso y el ámbito existentes no sean eludibles.

### 6.2 Migraciones

- Inventariar migraciones y su orden/checksum; ejecutar en PostgreSQL real vacío aislado siguiendo comando del proyecto.
- Verificar upgrade desde copia sintética compatible con versión anterior, si está disponible, y restauración a una instancia diferente. Conservar referencias históricas, estados, saldos, cierres, auditorías y documentos. No inventar un estado anterior si no hay artefacto verificable.
- Comparar schema esperado/real y detectar drift; revisar backfills, pérdida de datos, restricciones y migraciones incompletas. No ejecutar prisma db push como sustituto de historial. No generar/aplicar una corrección durante auditoría.
- Examinar estrategia de compatibilidad, rollback operativo y pruebas de migración. No editar migraciones previas.

### 6.3 Invariantes y concurrencia

- Alta, baja, reingreso, rectificación, períodos abiertos y solapes; referencias históricas no se eliminan. Consulta histórica usa vigencia efectiva, no estado actual.
- Unidad de carga correcta, cargo administrativo no se confunde con horas cátedra. Suma por intersección temporal y política acreditada/configurada; no considerar 32 horas una norma universal. Dos escritores concurrentes respetan política y restricciones de ámbito.
- Planes versionados, unidades y ofertas académicas por sede/ciclo/comisión; referencias antiguas sobreviven cambios.
- Licencias/planillas se segmentan por cambio de atributos y mes; huecos sin acreditación no se rellenan por conjetura. Una licencia no se duplica ni consume saldo por cada segmento.
- Conciliación histórica conserva fuente, versiones, decisión y responsable. Probar datos contradictorios y fecha desconocida.
- Ejecutar concurrencia con conexiones reales independientes contra el motor de prueba; verificar resultado final, no solo códigos HTTP.

## 7. AUD-03 — Institución, personal y gestión académica

- Datos institucionales observados frente a validados, sede, carrera, plan, unidad curricular, oferta, comisión, personal y usuarios. Verificar CRUD permitido, búsqueda, relaciones, permisos, unicidad, dependencias y estados.
- Comparar fixture de demo con catálogo real observado y verificar que datos personales sean ficticios. Si el esquema exige DNI, usar convención autorizada de identificadores de prueba; no extraer documentos/nombres del Drive.
- Verificar alta de agente y designación, cambios de horas/revista, baja y reingreso, consulta por fecha, materias simultáneas, historial e instrumentos. Probar duplicado, vigencia inválida, exceso configurado y borrado de dato referenciado.
- Identificar campos incompletos, filtros inconsistentes, errores al consultar y operaciones disponibles solo por API o superusuario.
- Documentar mapa de datos de las fuentes institucionales, su prioridad, granularidad y campos no acreditados; no cargar datos históricos reales durante auditoría.

## 8. AUD-04 — Asistencia, horarios, calendario y conciliación

- Horarios versionados, obligaciones identificables, excepciones y franja efectiva; diferenciar horas cátedra, minutos y días. Verificar que no se generen obligaciones retroactivas sin respaldo.
- Calendarios por ámbito, intervalos que cruzan mes, precedencia de eventos, feriados, asueto, receso y día no programado. No asumir glosario o equivalencias no validados.
- Registro diario y por lote, ausencia confirmada vs pendiente, licencia, presencia, tardanza y retiro. Un registro efectivo por obligación; historial auditable y rectificación con permiso y motivo.
- Verificar concurrencia, duplicados, vigencia y mes cerrado; cambios retroactivos no sobreescriben historial.
- Conciliación de licencias aprobadas/pendientes y designaciones seleccionadas, presencia contradictoria, suplencias o cobertura; no destruir evidencia ni extender afectación a otras materias.
- Totales por mes/agente/carrera/ámbito histórica, unidades separadas, denominadores y cobertura. Comparar consulta UI/API/DB con cálculo independiente sobre fixture.

## 9. AUD-05 — Licencias, reglas y circuito de autorización

- Inventario de regímenes, tipos, motivos, variantes, artículos, vigencias y reglas, clave/versiones, elegibilidad, documentación, autoridad, cómputo, saldo e incidencia. Separar acreditadas, observadas, demo, retiradas y desconocidas.
- Verificar específicamente dificultad reportada de selección de tipos: reproducir con rol Secretaría y contexto de agente/designación/régimen/fecha. Inspeccionar respuesta de API, filtros, permisos, vigencia, datos de seed, relaciones y estado de UI. Distinguir error, vacío legítimo, no elegible y sin acceso. No inventar causa.
- Simulación sin efectos; días civiles/hábiles según regla acreditada o fixture explícito, licencia cruzando meses y cambios laborales, días únicos. No inventar cómputos ni artículos.
- Recorrido solicitud, borrador, presentación, revisión, observación/subsanación, resolución, rechazo, anulación/rectificación/prórroga si existentes. Mapear estados reales, autoridades, permisos, reglas y efectos; probar cada transición y negativas.
- Probar saldos/movimientos, si aplica, reservas, consumos, reversión compensatoria, idempotencia, decisión simultánea, solicitud incompatible y rollback de fallo intermedio. Auditar anexos privados y trazabilidad.
- Confirmar que cambios de regla no reinterpretan decisiones históricas; catálogo sin acreditar no permite autorización oficial dependiente de datos desconocidos.

Entregar matriz normativa con fuente exacta, versión/vigencia, responsable y evidencia para cada entrada evaluada. Si denominador oficial no está aprobado, cobertura normativa = no determinada. No certificar Ley 647 ni otra norma sin fuentes competentes.

## 10. AUD-06 — Cierres mensuales y reportes

- Alcance de cierre y clave única; guard común de escrituras y verificación de todos los meses afectados (asistencia, licencias, vigencias, calendario, importaciones y compensaciones).
- Preflight con obligaciones pendientes, conflictos, licencias sin resolver, totales incongruentes y criterios dependientes de aprobación.
- Cierre y escritor concurrentes: no quedan escrituras fuera del consolidado. Reapertura autorizada, motivo, revisión y auditoría. Prueba de intento de cierre/edición con rol indebido.
- Reconciliar totales con cálculo independiente, separar mes de inicio de licencia de incidencia mensual, no duplicar días ni unidades.
- Reportes y exports respetan filtros, permisos, corte histórico y versiones. Si hay paneles o indicadores existentes, revisar denominador, fuente, filtros, falta de datos y coherencia con reportes; no introducir módulos nuevos.

## 11. AUD-07 — Documentación oficial, constancias y archivos

- Inventariar IL-01, IL-02, planillas, constancia de servicios y formatos generados realmente. Identificar versión de plantilla, fuente, mapa campo→dato/regla de cálculo y evidencia institucional disponible.
- Inspeccionar documentos generados con fixture ficticio: campos, formato, corte, totales, historial, revisión, pie y señalización de demo. Comparar con instructivo correspondiente; no reproducir datos personales reales ni firmas.
- Verificar servidor bloquea emisión oficial si el catálogo/plantilla/regla no están acreditados; no confundir PDF generable con documento autorizado.
- Snapshots, folios/series si aplican, unicidad, emisión idempotente, hash/archivo, rectificación/anulación, referencias y estados; reproducibilidad y preservación de originales.
- Permisos de generación/descarga por objeto y ámbito, almacenamiento privado y persistencia. Probar fallo de generación/archivo y que no se marque listo incorrectamente.
- Entregar checklist campo por campo y discrepancias. Identificar por separado cuestiones técnicas, documentales e institucionales.

## 12. AUD-08 — Importación histórica y migración de información

- Revisar formatos efectivamente soportados, perfiles de extracción y mapeo, origen, hash, tamaño, límites, errores, tipos ambiguos (DNI, fechas Excel, instrumentos, carga, siglas), staging, deduplicación y conciliación.
- Vista previa sin mutar entidades operativas; resumen de conflictos y pendientes; revisión/aprobación según rol; no inventar fecha de ingreso ni resolver identidad ambigua automáticamente.
- Reproducir caso histórico de aplicar importación en Secretaría.tsx o componente actual. Confirmar payload obligatorio clave y planHuella del contrato real, integridad de plan generado por servidor, invalidación al modificar selección y tratamiento de plan obsoleto.
- Verificar transacciones, idempotencia, dos operadores simultáneos, repetición, timeout/respuesta perdida y recuperación por recibo/estado. Probar cierre mensual afectado, rollback, parcialidad solo si prevista y compensación trazable.
- Archivos no confiables: usar fixtures benignos acotados, formato inválido, exceso de tamaño controlado; comprobar límites y no exposición. No subir archivos institucionales reales.
- Resultado esperado de una importación sintética completa contrastado entre UI, API, DB, auditoría y recibo persistido.

## 13. AUD-09 — Seguridad, privacidad y permisos

Auditoría defensiva exclusivamente en ambiente aislado y autorizado. No efectuar acciones sobre usuarios reales ni servicios ajenos.

- Matriz rol×acción×objeto×ámbito de rutas y UI. Probar usuarios no autenticados, privilegio insuficiente, acceso a objeto distinto y modificación de campos de rol/identidad/estado. Probar operaciones administrativas, autorizaciones, exportaciones, adjuntos, conciliaciones y cierre.
- Autenticación, almacenamiento de contraseñas, sesión/token, caducidad, revocación/logout y recuperación/multifactor si existen. Probar límites de intentos con pocas solicitudes sintéticas, sin fuerza bruta; revisar configuración y errores uniformes.
- Validación DTO y validadores de servidor, filtros, paginación, errores, sanitización, límites de payload, uploads, inyección y manejo de datos no confiables (pruebas inocuas en local). No confundir validación de UI con autorización.
- Revisar CORS, cookies y CSRF cuando corresponda, headers, configuración de TLS prevista, secretos fuera del bundle/repo, permisos de cuenta de base, logs sin DNI/tokens/diagnósticos.
- Archivos privados con autorización por objeto, restricciones de tipo/tamaño, nombres/rutas seguras, cifrado y retención según política aprobada, rechazo de URL pública no autorizada.
- Auditoría de accesos, cambios, exportaciones, rectificaciones y decisiones: actor, fecha, motivo, trazabilidad y protección ante borrado.
- Detectar datos personales reales o secretos accidentalmente incluidos en fixtures/código/configuración sin abrir ni reproducir valores; informar solo tipo, ubicación segura y medida recomendada. Si se encuentran, detener transferencia y coordinar tratamiento.
- Revisar dependencias y configuración con lo disponible; no declarar conformidad legal ni ausencia absoluta de vulnerabilidades. Hallazgo de acceso indebido o fuga confirmada bloquea cualquier piloto institucional con datos reales.

## 14. AUD-10 — Frontend, experiencia y validación de usuario

- Inventariar rutas visibles/ocultas, navegación por rol, formularios, selectores dependientes, búsquedas, filtros, paginación, tablas, acciones destructivas, feedback, estados de carga/vacío/error, recuperación y confirmación.
- Probar navegador real con backend y PostgreSQL de prueba; verificar consola y red sanitizada, comportamiento al recargar, sesión caduca, doble envío, API lenta y error. No ocultar error por mocks ni usar superusuario para simular Secretaría.
- Revisar accesibilidad básica: teclado, foco, etiquetas, mensajes no solo por color, contraste, zoom, viewport escritorio y móvil razonable. No declarar certificación de accesibilidad.
- Evaluar tareas de Secretaría y perfiles reales: búsqueda, ficha, designaciones, asistencia, licencia, bandeja, observación, autoridad, conciliación, reporte, cierre, importación. Registrar pasos, tiempos observados, puntos de fricción, errores recuperables y bloqueos.
- Separar prueba automatizada de aceptación humana. Codex ejecuta recorrido browser y prepara guion para Nico; solo marcar UAT humano aprobado con confirmación efectiva del operador.
- No exigir un rediseño general ni crear nuevos módulos. Proponer mejoras priorizadas según frecuencia/impacto demostrado.

## 15. AUD-11 — Entorno, continuidad y respaldo

- Comprobar proceso de arranque backend/frontend, migración, seed a demanda, configuración de entorno y persistencia sin reset destructivo. Identificar si hay contenedor sin volumen, servicio nativo o almacenamiento efímero; confirmar causa real.
- Crear registro demo, obtener ID y estado/conteos, reiniciar aplicación y PostgreSQL en entorno aislado; verificar la misma referencia y auditoría. Probar adjuntos/artefactos si existen.
- Backup local seguro PostgreSQL y archivos asociados cuando aplique, checksum, manifest, fecha y versión. Restaurar en base distinta, inspeccionar datos/restricciones/archivos y ejecutar smoke tras restore. Medir tiempos RTO y pérdida potencial respecto de RPO de SPEC-008; no prometer garantías. Fallo del backup no se reporta como éxito.
- Revisar logs y health/readiness, dependencia DB/archivos, alertas, tareas programadas/cron, bloqueos/idempotencia de jobs y recuperación tras caída. Verificar jobs factibles en entorno previsto, no ejecutarlos contra destinatarios reales.
- Revisar documentación de operación en Linux Mint, reproducibilidad y aislamiento, políticas de cambios y backups; entregar comandos ajustados al proyecto y reportar faltantes.
- Si se evalúa Vercel + Neon, Netlify + Supabase u otra arquitectura, comparar requisitos de runtime NestJS, pooling y migraciones Prisma, persistencia de archivos, cron, cuotas, latencia, costos/riesgos. Consultar documentación oficial vigente cuando sea posible; si no, limitarse a diagnóstico estático y marcar información no verificada. No desplegar, contratar ni asegurar que un plan gratuito cubre necesidades.
- Probar despliegue local/paridad, no nube, salvo nueva autorización. No confundir base temporal de tests con demo persistente.

## 16. AUD-12 — Rendimiento y resiliencia

Definir escenario, volumen sintético, máquina, versiones y límites acordados. Si no hay escala institucional confirmada, usar volumen demo y un volumen ampliado sintético explícito; no representar como dato real.

- Medir búsquedas, bandejas, listado de agentes, consulta histórica, asistencia mensual, preflight de cierre, generación de informes e importación bajo carga acotada.
- Registrar tamaño del dataset, concurrencia, n de mediciones, p50/p95 (solo si muestra suficiente), tasa de errores, tiempos y recursos observables. Usar EXPLAIN en consultas de lectura de prueba donde aporte; nunca alterar datos reales.
- Identificar N+1, índices faltantes, consultas no acotadas, transacciones largas y cuellos de botella. Separar medición de hipótesis.
- Comprobar rate limits respetados, fallos de DB, reconexión, timeout, reintentos y consistencia de operaciones. Evitar pruebas de saturación fuera del ambiente controlado. No debilitar límites para hacer pasar tests.
- Si no hay SLA aprobado, proponer umbrales basados en medición y marcar evaluación de capacidad como provisional. No extrapolar resultados a producción.

## 17. Matriz mínima de escenarios a ejecutar

No sustituye la suite existente ni los criterios previos; es un conjunto mínimo de comprobaciones objetivo. Los casos negativos se prueban sin saltar controles. Identificar comandos/tests reales que cubren cada escenario; si no existe automatización, ejecutar manualmente en entorno seguro o marcar pendiente, sin añadir/editar código en esta auditoría.

| ID | Dominio | Resultado a comprobar |
|---|---|---|
| A-01 | R0 | Inventario de commit, entorno y módulos, sin cambios en repo |
| A-02 | Calidad | Instalación reproducible con dependencias fijadas |
| A-03 | Calidad | Builds, typecheck/lint disponibles y errores reportados |
| A-04 | DB | Prisma validate/generate y comparación schema real |
| A-05 | DB | Migraciones vigentes desde base vacía |
| A-06 | DB | Upgrade con datos históricos sintéticos, conservación e integridad |
| A-07 | DB | FK, UNIQUE, CHECK, índices, onDelete e historial |
| A-08 | Datos | Seed demo idempotente, sin personas reales ni borrado de cambios |
| A-09 | Personal | Alta, búsqueda y duplicado controlado |
| A-10 | Laboral | Baja/reingreso y consulta anterior a la baja |
| A-11 | Laboral | Solape inválido y referencias históricas protegidas |
| A-12 | Laboral | Horas simultáneas, política configurada y dos escritores |
| A-13 | Académico | Cambio de plan/oferta sin perder historia |
| A-14 | Laboral/licencia | Segmentación por cambio de horas/revista |
| A-15 | Histórico | Fecha desconocida y contradicción pasan a revisión |
| A-16 | Asistencia | Obligación efectiva por horario y vigencia |
| A-17 | Asistencia | Sin registro, no programado y ausente diferenciados |
| A-18 | Asistencia | Lote/duplicado/rectificación con historial |
| A-19 | Calendario | Solapes y corte mensual sin doble cómputo |
| A-20 | Conciliación | Licencia solo afecta designación elegida; contradicción visible |
| A-21 | Licencias | Selector funcional en Secretaría, verificar regresión reportada |
| A-22 | Licencias | Selector vacío/error/no elegible y revalidación |
| A-23 | Licencias | Tipo y variante ajenos/no vigentes rechazados |
| A-24 | Licencias | Simulación sin efectos definitivos; desglose y regla explícita |
| A-25 | Licencias | Una licencia atraviesa meses sin duplicar días |
| A-26 | Licencias | Presentación, observación y subsanación |
| A-27 | Licencias | Autorización, rechazo, historial y permisos |
| A-28 | Licencias | Dos aprobaciones/reintentos, un único resultado válido |
| A-29 | Licencias | Saldo/reversión según régimen aplicable y atomicidad |
| A-30 | Licencias | Reglas versionadas preservan resolución histórica |
| A-31 | Cierres | Preflight con pendientes bloquea cierre |
| A-32 | Cierres | Cierre válido, escritura ordinaria bloqueada |
| A-33 | Cierres | Reapertura/recierre conserva revisión |
| A-34 | Cierres | Concurrencia cierre vs escritor |
| A-35 | Reportes | Totales API/UI/DB coinciden con cálculo independiente |
| A-36 | Documentos | IL-01/02 y planilla demo con campos correctos |
| A-37 | Documentos | Constancia histórica no cambia al rectificar |
| A-38 | Documentos | Control de emisión no acreditada y señalización DEMO |
| A-39 | Documentos | Fallo de generación, archivo/hash y descarga autorizada |
| A-40 | Importación | Staging sin escrituras, duplicado/ambigüedad |
| A-41 | Importación | UI envía clave y planHuella válidas, recibo confirmado |
| A-42 | Importación | Plan obsoleto o mutado bloqueado |
| A-43 | Importación | Retry/timeout/aplicación concurrente sin duplicados |
| A-44 | Importación | Rollback, guard de cierre y compensación trazable |
| A-45 | Seguridad | Login/sesión/logout y límites de intentos autorizados |
| A-46 | Seguridad | Sin sesión y rol insuficiente rechazados |
| A-47 | Seguridad | Acceso por objeto/ámbito, privilegios y cambios no autorizados |
| A-48 | Seguridad | DTO, archivos inválidos, tamaño y errores sin datos sensibles |
| A-49 | Seguridad | Descargas/exports privados, auditoría y revisión de logs |
| A-50 | Frontend | Navegación real por perfil, filtros y recuperación de errores |
| A-51 | Frontend | Teclado, foco, etiquetas y viewport razonable |
| A-52 | Frontend | Smoke actual y comparación con fallo anterior |
| A-53 | Continuidad | Reinicio aplicación/BD preserva datos de prueba |
| A-54 | Continuidad | Documentos/adjuntos preservados, si aplica |
| A-55 | Continuidad | Backup y restore aislado, datos y smoke comprobados |
| A-56 | Continuidad | Fallo de backup/copia inválida detectable sin pérdida |
| A-57 | Operación | Health, jobs y arranque en entorno permitido |
| A-58 | Rendimiento | Medición de consultas y operaciones representativas |
| A-59 | Resiliencia | Fallo controlado/timeout/reintento sin corrupción |
| A-60 | Regresión | Suite unitaria, integración y E2E completa disponible |

Para cada fila registrar: precondiciones, entrada sintética y versión, tipo de prueba, comando, evidencia, resultado esperado/real, PASÓ/FALLÓ/BLOQUEADO/NO EJECUTADO/NO APLICA justificado, duración, defecto vinculado. Mantener logs higienizados y respuesta de API sin secretos. Diferenciar prueba que pasa al reproducir un rechazo correcto de prueba que descubre un defecto.

## 18. Guion de jornada administrativa — UAT

Usar el guion de SPEC-008 completo; no limitarse a los pasos siguientes. Complementarlo con los recorridos críticos realistas:

1. Inicio de sesión como Secretaría; contexto y pendientes claros.
2. Buscar un docente ficticio; consultar carrera, materias, horas, designaciones e historial.
3. Registrar presencia/inasistencia/tardanza; dejar una obligación pendiente.
4. Crear licencia válida de prueba, seleccionar tipo, revisar fechas, afectaciones, regla y guardar.
5. Presentar, cambiar al rol revisor, observar, subsanar y finalmente resolver por autoridad competente; comprobar cambios en asistencia y expediente.
6. Tramitar un rechazo y verificar efecto nulo sobre consumos definitivos.
7. Probar licencia con cambios de revista o cruce de meses; verificar tramos, totales y guard.
8. Revisar resumen mensual, generar vistas previas de documentación y verificar discrepancias.
9. Intentar cerrar con pendientes, resolverlos en fixture completo, cerrar; probar bloqueo, reapertura y recierre autorizados.
10. Importar un lote ficticio con duplicados, revisar, aplicar y comprobar recibo/reintento.
11. Reiniciar instalación de prueba, respaldar y restaurar en otra base; verificar los resultados.
12. Probar acceso sin permiso y descargar únicamente documentación permitida.
13. Registrar experiencia desde perspectiva del operador: logros, dudas, instrucciones necesarias, errores, tiempos y tareas que no pudo completar.

No usar acciones directas en BD para pasar la UAT. Si una función es inaccesible por UI, registrar hallazgo. Identificar si la aprobación requiere fuente institucional y usar solo modo DEMO. Preparar pasos prácticos y roles para repetir manualmente con Nico.

## 19. Método de evaluación y severidad

### 19.1 Estados independientes

| Estado técnico | Definición |
|---|---|
| VERIFICADO | Implementación y aceptación probadas con evidencia reproducible |
| PARCIAL | Parte presente/verificada, al menos un criterio pendiente |
| FALLÓ | Prueba o invariante incumplido con evidencia |
| AUSENTE | Capacidad/requisito aplicable no encontrado tras revisión |
| BLOQUEADO | Dependencia externa/entorno/autorización impide verificar |
| NO VERIFICADO | No se ejecutó o evidencia insuficiente |
| NO APLICA | Justificación concreta y alcance revisado |

Estado UAT: pendiente, probado por Codex, aprobado por operador, rechazado o bloqueado.
Estado institucional: no aplica, pendiente de fuente, en revisión, acreditado documentalmente por responsable competente. No elevar un estado por inferencia.

### 19.2 Hallazgos

| Prioridad | Criterio |
|---|---|
| P0 crítica | Pérdida/corrupción de datos, acceso indebido relevante, emisión oficial inválida, operación esencial bloqueada sin alternativa segura |
| P1 alta | Incumplimiento funcional relevante, inconsistencia histórica, error de cálculo, cierre/flujo incorrecto, falta de continuidad |
| P2 media | Fricción de uso significativa, rendimiento, deuda o cobertura con impacto acotado y alternativa segura |
| P3 baja | Mejora menor, documentación, consistencia visual o mantenibilidad de bajo impacto |

Asignar severidad por impacto y probabilidad observados y alcance; indicar si es defecto confirmado, riesgo estático o hipótesis. No asignar P0 por una sospecha sin justificar. Un hallazgo de requisito institucional pendiente no se confunde automáticamente con defecto de software, aunque pueda bloquear producción.

### 19.3 Métricas transparentes

- Cobertura de ejecución = escenarios ejecutados (pasó+falló) / escenarios aplicables del inventario; bloqueados y no ejecutados permanecen en denominador.
- Tasa de éxito = escenarios pasados / escenarios ejecutados; si ninguno se ejecutó, N/D. No confundir con cobertura.
- Cumplimiento técnico = requisitos verificados / requisitos aplicables; excluir N/A justificados, no excluir bloqueados.
- Informar conteos por prioridad, SPEC y dominio. Incluir base de cálculo y denominadores. Comparar con baseline histórico solo si comparable.
- Cobertura normativa solo cuando el universo aplicable esté acreditado. No usar un porcentaje compuesto de «producto terminado» para ocultar un P0.

## 20. Dictámenes y puertas de salida

Emitir tres decisiones separadas (APTO / APTO CON RESTRICCIONES / NO APTO / NO EVALUABLE), con evidencias y condiciones:

**G1 — Demo local con datos ficticios.** Arranque reproducible, base segura, flujos esenciales operables o limitaciones explicitadas, ningún P0 de datos/seguridad en el alcance, persistencia y aislamiento adecuados para pruebas. Una demo temporal puede ser útil para tests desechables, pero no se certifica como demo persistente.

**G2 — Piloto institucional controlado.** G1, ningún P0/P1 aplicable abierto al piloto, permisos probados, recorrido funcional repetido, continuidad y restauración verificadas, uso de catálogo y datos autorizados según alcance, operador valida UAT y se definen responsables, procedimiento de incidentes y límites. Si solo se permiten datos ficticios, restringir explícitamente el piloto.

**G3 — Producción con información real.** G2, acreditación de normativa/calendario/documentación aplicable, conciliación y autorización de históricos, revisión institucional de privacidad y seguridad, infraestructura y operación aprobadas, copias restaurables, capacidad medida frente a objetivos, aceptación humana formal y autorización expresa de despliegue. No declarar apto con evidencia insuficiente, P0/P1 aplicables o validación institucional ausente.

Apto con restricciones nunca permite eludir una puerta de seguridad, integridad o acreditación necesaria. Un servicio no comprobado mantiene dictamen no evaluable o no apto según evidencia. La auditoría no concede autorización de despliegue.

## 21. Entregables obligatorios

Guardar en carpeta de salida autorizada (preferentemente fuera del repo), sin modificar archivos previamente existentes:

1. **AUDITORIA_INTEGRAL_IMPULSO_LICENSE.md**: informe principal.
2. **MATRIZ_CUMPLIMIENTO_SPEC.csv**: una fila por requisito real de las SPEC.
3. **MATRIZ_PRUEBAS_AUDITORIA.csv**: escenarios A-01..A-60, suite existente y UAT, resultados y referencias.
4. **HALLAZGOS_Y_PLAN_REMEDIACION.md**: backlog priorizado, propuestas sin implementar, dependencias, esfuerzo estimativo (S/M/L o rangos explicados), criterio de aceptación y SPEC correctiva sugerida.
5. **INVENTARIO_DB_Y_ARQUITECTURA.md**: modelo y ERD Mermaid, rutas, dependencias, roles, riesgos y migraciones.
6. **GUIA_UAT_SECRETARIA.md**: pasos para Nico, precondiciones, observación esperada, perfiles y campos de resultado, sin credenciales públicas.
7. **EVIDENCIAS_AUDITORIA/**: logs sanitizados, capturas sin datos reales, comandos/salidas, conteos DB, resumen de backup/restore y configuración no sensible. Nunca incluir secretos, .env, tokens, dumps reales ni adjuntos privados. Si se retienen backups/dumps sintéticos, identificarlos, restringirlos y acordar eliminación adecuada.

### Formato del informe principal

- Resumen ejecutivo: qué funciona, principales bloqueos, dictámenes G1/G2/G3 y recomendación inmediata.
- Contexto, alcance, commit, versiones, fechas, entorno, cambios locales y limitaciones.
- Mapa de arquitectura y situación por módulo (implementado, verificado, parcial, no verificado).
- Comparación con cada SPEC: conteos, evidencia y pendientes.
- Resultados de pruebas: comando, totales, pasaron, fallaron, saltadas, bloqueadas; reproducibilidad y fallos históricos reexaminados.
- Integridad y migraciones; seguridad/privacidad; UI/UAT; normativa; rendimiento; persistencia y backups.
- Hallazgos por severidad con evidencia de archivo:línea, caso reproducible, impacto, causa confirmada o hipótesis, recomendación, criterio de corrección.
- Brechas institucionales separadas de defectos técnicos; preguntas concretas para autoridad y operador.
- Roadmap sugerido de remediación por dependencia/prioridad. No sugerir nuevas funcionalidades para evitar resolver problemas actuales.
- Confirmación final de no cambios ni despliegues; si algo se modificó accidentalmente, informarlo sin ocultarlo ni revertir trabajo ajeno.

### Formato de un hallazgo

| Campo | Valor |
|---|---|
| ID | H-009-NNN |
| Prioridad / certeza | P0-P3 / confirmado, riesgo estático o hipótesis |
| Área / SPEC | Módulo, requisito |
| Evidencia | Ruta:línea, test, salida sanitizada, commit |
| Reproducción | Perfil, fixture, pasos y precondiciones |
| Esperado / observado | Diferencia verificable |
| Impacto / alcance | Datos, perfiles, frecuencia y dependencias |
| Recomendación | Cambio mínimo sugerido, sin implementarlo |
| Aceptación | Prueba concreta que debe superar una futura corrección |
| Estado | Abierto, no reproducible con evidencia, bloqueado, histórico resuelto verificado |

No duplicar hallazgos de una misma causa; enlazar requisitos afectados. Reportar hallazgos históricos resueltos solo después de reproducir el escenario corregido.

## 22. Secuencia y punto de detención

- Fase 1: R0, inventario y baseline seguro.
- Fase 2: auditoría estática y trazabilidad integral; riesgo P0 de seguridad/entorno detiene pruebas afectadas.
- Fase 3: instalación aislada, DB, migraciones y suite existente.
- Fase 4: escenarios críticos, concurrencia, navegador, persistencia, respaldo y UAT ejecutable.
- Fase 5: informe, dictámenes, matriz y plan de remediación con dependencias.

Informar al propietario después de cada fase: avances, bloqueos, diferencias respecto del último informe, evidencia y próximo paso. Si falta información indispensable, ejecutar el resto seguro y documentar qué habilitaría la comprobación pendiente. Al concluir, **detenerse**. No comenzar SPEC correctivas ni realizar cambios hasta que Nico revise el informe y autorice las siguientes acciones.

**Criterio de aceptación de la auditoría:** entregables completos en la medida verificable, trazabilidad a evidencia real, estados explícitos para todo lo pendiente y dictámenes prudentes. La auditoría puede completarse como informe con brechas aun cuando el producto no supere las puertas; no ocultar limitaciones para declarar el proyecto listo.
