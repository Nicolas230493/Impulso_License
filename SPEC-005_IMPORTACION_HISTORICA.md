# SPEC-005 — Importación histórica y conciliación de archivos

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026 | **Prioridad:** P1  
**Dependencia:** SPEC-001/001B y SPEC-002 a 004 aceptadas técnicamente.  
**Hallazgo:** H-009, RF-14; regresiones de RF-01..13.  
**Stack:** NestJS/Prisma/PostgreSQL/React con versiones verificadas.

## 1. Objetivo y alcance

Transformar planillas administrativas y constancias en registros relacionales confiables, mediante staging, validación, conciliación, aprobación, aplicación idempotente y compensación auditada. El informe AUD-001 identificó transacciones individuales por ítem en secretaria/importacion/importacion.service.ts:203-235; pueden quedar aplicaciones parciales. Reutilizar el importador, nomenclador y conciliación DB-006 existentes; no crear procesos paralelos que eludan reglas del dominio.

R0: leer informes previos, schema, importador(es), scripts, formatos soportados, relaciones, guard de cierre, control de horas, catálogo/roles, almacenamiento y pruebas. Verificar rutas y línea base actual. Entregar inventario de formatos realmente soportados.

Solo cambios locales; Node 22/PostgreSQL 16 desechable y credenciales sintéticas conforme DB-008. No descargar/importar documentos reales ni abrir credenciales reales; usar fixtures anonimizados o sintéticos con la forma de las plantillas. No desplegar, push ni modificar migraciones aplicadas. Importación real requiere autorización posterior y plan de recuperación independiente.

## 2. IMP-001 — Catálogo de fuentes y mapeos

Relevamiento previo de Drive:
- Licencia e Inasistencia 2026: XLSX mensuales, modelo EN BLANCO 2026, licencias/justificaciones, documentación de respaldo.
- Planilla de Asistencia Personales 2026: DOCX por agente, modelo mensual con incidencias y firma.
- Constancias de Servicios Prestados 2026: DOC/DOCX; carpetas Suplentes, Traslado Transitorio, Actualizados; altas/bajas y materias.
- Planillas de Licencia 2025: ejemplos de IL-01/IL-02, no históricos autorizados.
- Instructivos IL y Observaciones: referencias para mapping y reglas, no personas ni sucesos importables.

Crear MapeoImportacion versionado por tipo de fuente y plantilla, con delimitadores/encabezados, hojas, rango, alias, unidad, política de fechas, campos obligatorios, catálogo y transformaciones. Distinguir importaciones de agentes/cargos, designaciones, horarios, licencias/novedades, resúmenes mensuales y documentos históricos. Fila de Excel puede representar una designación, no una persona única.

| Dato fuente | Destino / precaución |
|---|---|
| DNI y nombre | Identidad verificada; normalizar separadores sin cambiar dígitos; no fusionar por nombre |
| Cant. cargo / Hs | Distinguir cargo, hora cátedra, unidad y vigencia |
| Sit. Rev. T/I/S | Catálogo existente, sin valores por defecto |
| Disposición/resolución | Texto original e instrumento; no interpretar fechas seriales como número legal automáticamente |
| Materia, año, división, sigla | Oferta/plan/carrera acreditada; alias revisables |
| Alta/baja / cont. | Fechas y continuidad acreditadas; desconocido se concilia |
| Licencias/ausencias/tardanzas | Según granularidad real, código/artículo y régimen |
| Totales por mes | Resumen legado; jamás deducir eventos diarios |

## 3. IMP-002 — Recepción y extracción segura

Modelos conceptuales (adaptar existentes): ImportacionLote, ImportacionArchivo, FilaImportacion/RegistroStaging, ErrorImportacion, ImportacionCambio, versiones de mapeo. Registrar institución, tipo, autor, fecha, SHA-256 de bytes, tamaño, parser/versión, ubicación privada, hoja/página/fila y valor original. Usar IDs de fuente y hash de contenido semántico; preservar correcciones sin tratar toda fila similar como idéntica.

- Validar autorización antes de subir/leer; extensión + MIME/firma; límites de tamaño, páginas, filas, celdas y expansión ZIP. No ejecutar macros ni fórmulas, scripts o vínculos externos. Rechazar binarios inesperados, rutas traversal, ZIP bombs, hojas con contenido activo no admitido.
- XLSX: inspeccionar formato de celda, valor bruto y valor mostrado, sistemas fechas 1900/1904, celdas combinadas, cabeceras duplicadas, hojas ocultas justificadas, filas vacías, fórmulas sin cálculo fiable. Nunca aceptar cached formula como verdad sin política.
- CSV: codificación, separadores, comillas y decimales configurables. Exportación segura contra fórmula.
- DOCX: extraer texto/tablas sin ejecutar contenido; DOC legado: conversión local aislada solo si herramienta aprobada y disponible. PDF escaneado/OCR: opcional, resultados con confianza y revisión humana; no fingir exactitud. Si no se dispone del parser, marcar formato no soportado y no subirlo a servicios externos.
- Lotes grandes procesados por partes acotadas, con límites, progreso, cancelación segura y limpieza de temporales; nunca escribir masivamente mediante una petición sin control.

## 4. IMP-003 — Staging, deduplicación y conciliación

Staging no modifica entidades operativas. Transformar de forma determinista por versión mapeo. Guardar resultado normalizado, coincidencias propuestas, diferencias y errores. Clasificar válido, advertencia, conflicto, descartado justificado, pendiente de evidencia. No usar fila vacía como baja de docente.

Tres niveles de deduplicación:
1. Archivo/lote: hash por institución, tipo y perfil; detectar misma carga.
2. Registro fuente: clave estable de origen, fila/identificador y versión; entradas corregidas generan nueva revisión.
3. Identidad de negocio: DNI acreditado y clave de designación por cargo/oferta, vigencia e instrumento conforme modelo; comparar con existentes. No crear otro docente por abreviatura, ni eliminar suplencias legítimas por coincidencia de materia.

Acreditar equivalencias de carreras, comisiones y variantes ortográficas por tabla de alias revisable. Incidencias ambiguas fluyen a DB-006, con responsable, evidencia y versión. No asumir fecha 01/01 ni fecha actual; instrumentos convertidos a fecha en Excel se reportan, no se reconstruyen por conjetura.

Vista previa: totales, altas propuestas, cambios, coincidencias sin modificación, errores, incompatibilidades y alcance temporal. Comparar contra versiones de entidades y estado de cierres observado. Registrar preflight, versión de mapeo y hash de plan de aplicación; cualquier cambio concurrente obliga a revalidar.

## 5. IMP-004 — Aplicación controlada

Estados conceptuales: RECIBIDO, VALIDANDO, EN_REVISION, LISTO, APLICANDO, APLICADO, PARCIAL, ERROR, COMPENSADO; ajustar enums existentes. Aplicar solo plan aprobado por permiso específico, versión y clave idempotente. Cada mutación usa servicios canónicos de designaciones, licencias, asistencia y cierres. Guard de períodos cerrados se aplica a **todos** los meses afectados.

- Modo atómico por lote lógico predeterminado, con tamaño acotado; si falla una fila bloqueante, no quedan modificaciones operativas. Si por volumen se autoriza modo parcial, explicitarlo en UI y registrar estado/recibo por fila y unidad transaccional. Nunca marcar APLICADO si hubo errores.
- Aplicación repetida de misma identidad de lote/versión devuelve resultado original. Dos operadores no pueden aplicar el mismo registro simultáneamente; usar restricciones únicas, bloqueo y reintentos acotados.
- Mantener relación de cada registro fuente con entidad y versión resultantes, operación CREATE/UPDATE/SKIP/CONFLICT, estado, actor, timestamp y valores anterior/nuevo o referencia segura a snapshots. No almacenar en logs datos sensibles.
- Fallo después de commit y antes de respuesta: recuperar por clave idempotente; fallo antes de commit: rollback. No enviar notificación real ni repetir efectos de saldo/reemplazo.
- Importación de hechos históricos no acredita aprobación oficial. Preservar fuentes, autorización acreditada e incertidumbre. No crear licencia aprobada si no consta resolución, salvo política validada que lo permita.

## 6. IMP-005 — Compensación y recuperación

Previsualización de reversión lista cambios por entidad y versión, modificaciones posteriores y dependencias (licencias, constancias, cierres, asistencias). Si no se modificó luego, compensar según reglas existentes; si se modificó, generar conflicto en vez de sobrescribir. No borrar agentes/designaciones referenciados ni documentos emitidos. Aplicar inversas en orden de dependencia compatible y con mismo guard de cierre; si necesita reapertura, solicitarla.

Conservar lote original e historial; compensación es nueva operación auditada con motivo, actor, timestamp, vínculo y clave. Repetición no produce nuevas compensaciones. Si un cambio es irreversible sin pérdida histórica, bloquear y ofrecer rectificación manual acreditada. Ensayar restauración de base desechable y comparar conteos/IDs/hash.

## 7. UI/API y observabilidad

Pantallas Secretaría: seleccionar perfil de importación, cargar archivo sintético/permitido, progreso; mapping y preview; errores filtrables/exportables; conciliación; aprobación/apply; historial de cambios y compensación. Diferenciar permisos cargar, revisar, aplicar, compensar y consultar información sensible; no ampliar roles existentes. No retornar URLs públicas.

Rutas sugeridas (adaptar actuales): POST importaciones, GET /:id/preview, POST /:id/validar, /aprobar, /aplicar, /compensacion/preview, /compensar; GET filas/incidencias/cambios con paginación y filtros. Contadores, tiempo por fase, estado de job y correlación; no incluir DNI/documentos en telemetría. Finalizar jobs de forma recuperable y no dejar estado APLICANDO indefinido.

## 8. Migraciones y pruebas

Nuevas migraciones expandir/backfill/verificar; no asignar procedencia ficticia a importaciones antiguas, marcar legacy. Refuerzos únicos solo tras identificar colisiones. Preservar IDs y filas originales. Validar rollback/forward-fix y scopes.

| ID | Prueba / criterio |
|---|---|
| I01 | XLSX con cabeceras/hojas múltiples: mapping reproducible. |
| I02 | DNI con separadores y conflicto de dígitos: normalización sin fusión indebida. |
| I03 | Instrumento mal interpretado como fecha: incidencia. |
| I04 | Fechas 1900/1904, decimales y celdas vacías: transformación validada. |
| I05 | Materia homónima en distintos planes/comisiones: no mezclar. |
| I06 | Alta/baja desconocida y horas ambiguas: no inventar. |
| I07 | Resumen mensual: no generar eventos diarios ficticios. |
| I08 | Ejemplo 2025: no se aplica como histórico sin autorización. |
| I09 | Carga repetida misma fuente/versión: sin duplicar. |
| I10 | Dos aplicaciones simultáneas: una efectiva. |
| I11 | Atomicidad: fallo intermedio revierte cambios. |
| I12 | Modo parcial autorizado: recibos y reintento seguro. |
| I13 | Plan obsoleto por modificación posterior: requiere nueva validación. |
| I14 | Mes cerrado en lote multimes: guard y no bypass. |
| I15 | Compensación sin cambios posteriores: trazabilidad completa. |
| I16 | Cambio posterior o dependencia: conflicto sin sobrescritura. |
| I17 | Archivo malicioso/oversize/expansión excesiva: rechazo seguro. |
| I18 | CSV/XLSX exportado con fórmula inyectada: neutralización. |
| I19 | Acceso cruzado institución y permisos: rechazo. |
| I20 | DOC/PDF no soportado: diagnóstico explícito, no extracción inventada. |
| I21 | Fallo worker/respuesta tras commit: recuperación idempotente. |
| I22 | Upgrade/restore con lotes legacy: historia y entidades preservadas. |

## 9. Puerta de salida

docs/SPEC-005_RESULTADO.md con IMP-001..005/H-009, formatos realmente soportados, versiones de mapping, informe conciliación sintético, esquema y migraciones, pruebas, demostración de repetición y compensación, límites y pendientes. Ejecutar integración PostgreSQL, concurrencia, E2E, unitarias, builds y Prisma validate. No cerrar con aplicación parcial opaca, pérdida de historia, duplicación, acceso no autorizado o pruebas esenciales bloqueadas. Los expedientes reales siguen pendientes de autorización. No comenzar SPEC-006 hasta revisión.
