# SPEC-004 — Documentación oficial y reportes de Secretaría

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026 | **Prioridad:** P1  
**Dependencia:** SPEC-001/001B, 002 y 003 aceptadas; instructivos y plantillas acreditadas.  
**Hallazgos:** H-008, preservación H-012 y H-011; RF-11/12/13/16.  
**Stack:** NestJS/Prisma/PostgreSQL/React con versiones de línea base verificadas.

## 1. Objetivo y alcance

Adecuar informes IL-01 (enfermedad), IL-02 (licencias, permisos, inasistencias y sanciones), planilla personal/mensual de asistencia y constancias de servicios. Generar documentos completos, consistentes, reproducibles y exportables. La auditoría comprobó validadores IL que aceptaban artículo y revista ausentes y comparación circular usando el mismo artículo informado y de referencia. No certificar cumplimiento normativo sin cotejo institucional.

R0: leer informes anteriores, schema, servicios documentos.service.ts, il.ts, secretaria.controller.ts, reportes, catálogo, plantillas, snapshot de constancias y cierres. Inventariar cada campo y origen. Usar documentos originales o plantillas anonimizadas autorizadas; los archivos 2025 sirven como ejemplos, no se cargan como datos reales. Revisar versiones y no dar por actualizada una resolución solo porque aparece en un instructivo.

Solo cambios locales y pruebas sintéticas; DB-008, Node 22, PostgreSQL 16 desechable, sin push/despliegue/base real. Migraciones nuevas compatibles, sin alterar emitidos ni migraciones aplicadas.

## 2. DOC-001 — Contratos de datos IL

Los campos siguientes provienen del relevamiento de los instructivos compartidos del instituto. Contrastarlos con originales versionados antes de definir plantilla y reglas finales.

| Campo | IL-01 | IL-02 | Fuente conceptual |
|---|---|---|---|
| Mes/año de referencia | Sí | Sí | Fecha de inicio de licencia según instructivo |
| Código oficina/anexo | Sí | Sí | Sede/institución |
| Unidad educativa y folio | Sí | Sí | Identidad institucional, numeración |
| DNI, sexo según formulario, apellido/nombre | Sí | Sí | Legajo acreditado, snapshot |
| Código cargo/horas | Condicional | Condicional | Catálogo de cargos docente |
| Descripción cargo/horas (total Hs. Cátedra) | Sí | Sí | Designación y período |
| Situación de revista T/I/S | Sí cuando corresponda | Sí cuando corresponda | Período laboral histórico |
| Código licencia y artículo | Sí | Sí | Catálogo/regla acreditados |
| Instrumento tipo D/R y número | Sí según régimen/instructivo | Sí según régimen/instructivo | Instrumento vinculado |
| Fecha desde/hasta | Reconocimientos Médicos | Período otorgado | Solicitud autorizada |
| Hasta establecimiento | Sí, incluso si coincide con RM | No | Concesión institucional |

El instructivo señala omitir código de cargo para personal administrativo/servicios; no inventar código 0. Referencias aportadas: resolución 872/02 para escalafón docente y 942/02, 28/02, 37/02 para códigos; no asumir vigencia jurídica ni completar sus tablas sin fuente comprobada. Mantener identificadores como texto (ceros, barras, guiones), no números/fechas Excel.

- Distinguir selección por inicio de licencia de incidencia mensual: una licencia entre meses no se duplica en IL por dividir sus tramos internos salvo regla confirmada.
- La presentación de cambios de horas/revista dentro de una solicitud necesita decisión del instituto (fila por tramo, agrupación u otra). Mostrar vista previa de datos y bloquear emisión oficial afectada hasta aprobación de la regla. No inventar género, artículo, permiso, instrumento ni fecha.
- IL-02 maneja permisos/inasistencias/sanciones con fuente y clasificación confirmada; evitar duplicar novedad y licencia. No inferir sanciones a partir de inasistencias.
- Resguardar diagnóstico, adjuntos RM y motivos sensibles; exportar exclusivamente campos requeridos.

## 3. DOC-002 — Validación independiente y conciliación

Definir DTO de fila y reglas obligatorias/condicionales por versión de plantilla; validar completitud, formatos, ámbito, coherencia de fechas, revista, cargo y código/artículo. Contrastar el artículo registrado con catálogo independiente vigente a fecha relevante; no usar el mismo valor en ambos lados. Verificar instrumento autorizado, identidad y cobertura laboral.

Estados de validación: válida, advertencia no bloqueante, observada/bloqueante. Emitir lista de errores por fila y campo con ID interno, dato no sensible, fuente y acción sugerida. Borrador puede mostrar pendientes sin certificación; final no incluye filas bloqueadas ni las omite silenciosamente. Mostrar conteo de candidatos, incluidos y excluidos con motivo; si no hay novedades, contenido explícito conforme política institucional. Reconciliar números entre consulta, planillas, licencia/saldo y cierre. No convertir cantidades de horas en días.

## 4. DOC-003 — Planillas y constancias

### Planilla personal y resumen mensual

Reproducir formato de asistencia: datos del agente, materia/cargo, horas y revista; calendario escolar, asistencia, faltas, tardanzas, retiros, licencias que no inciden, instrumento, paros, asuetos, feriados, observaciones y firma. Vincular a obligación y período históricos, con distinción de no registrado y no programado. Mantener columnas CL/OC y subclasificaciones según glosario confirmado; no asignarles un sentido sin validación. Mostrar totales reconciliados de SPEC-002/003 y no imputar día exacto a un registro legado mensual.

### Constancia de servicios

Generar por agente, institución/sede y fecha/intervalo; altas, bajas, cargo, materia, carrera, horas, revista e instrumento con revisión laboral de origen. Incluir suplencias, traslados transitorios y cambios según acreditación. Reutilizar snapshots implementados en SPEC-001. Evitar duplicados por períodos contiguos con atributos distintos; informar historia desconocida, no inventarla. Una emisión posterior no modifica la constancia anterior.

## 5. DOC-004 — Emisión versionada, folios y firmas

Reutilizar modelo de documentos emitidos o extenderlo: tipo, institución/sede, período, revisión cierre, versión plantilla/regla, snapshot serializable, emisor, instante, estado, folio, hash de contenido/archivo, referencia a almacenamiento y documento rectificado. Separar borrador de emitido, rectificado/anulado. No alterar bytes de un emitido; rectificación crea nueva versión vinculada al anterior. Si se debe anular, conservar historial y motivo.

- Numeración de folios bajo transacción y clave única del ámbito confirmado (institución, tipo, período y serie si aplica). Reintentos idempotentes; no reutilizar folio emitido; registrar discontinuidades, no asumir numeración sin huecos.
- Emisión final exige revisión de cierre correspondiente o circuito de excepción explícitamente autorizado. Para constancias no mensuales, definir fecha/corte y permiso. No hacer depender todo documento de cierre si no aplica.
- Guardar snapshot antes de generación y vincular artefacto mediante estado consistente (pendiente, listo, error) y verificación de hash; reintentos seguros, no marcar archivo disponible si falló escritura. No distribuir archivos desde carpeta pública.
- Registrar firmante y sello/espacio requerido. Una firma dibujada o QR no equivale a firma digital legal; no simular firma de autoridad. Implementar firma electrónica/digital únicamente si se especifica y autoriza.
- El PDF/Word/Excel original debe conservar versión de plantilla y snapshot. Una regeneración no se presenta como original si sus bytes difieren. Permisos de descarga y registro de accesos.

## 6. DOC-005 — Generación y frontend

Usar motores existentes; incorporar librerías adicionales solo si justificadas, compatibles y con licencia adecuada. Formatos objetivos PDF, XLSX y DOCX según necesidad; priorizar PDF y el formato editable exigido. No prometer fidelidad de plantilla no suministrada. Escapar contenido y prevenir inyección de fórmulas al exportar (texto empezado por =,+,-,@ u otros prefijos de riesgo), macros, rutas manipuladas y carga de plantillas no confiables.

- PDF: encabezado, folio, unidad, tablas legibles, repetición de cabecera, pie y zona de firma, márgenes; sin cortar filas o texto necesario. Word: tablas y campos editables; Excel: fechas/identificadores tipados y totales verificables.
- Renderizar muestras sintéticas con nombres largos, varias páginas, caracteres especiales, valores nulos y distintos cargos; verificar visualmente y comparar campos/filas con snapshot. No usar información de docentes reales para capturas.
- UI Secretaría: filtros período/sede/tipo, vista previa, validación por fila, conciliación, emisión con confirmación, historial de versiones, descarga y rectificación con motivo. No mostrar contenido clínico fuera de permiso.
- Endpoints orientativos: GET reportes/il01|il02/preview, POST validar, POST emitir (clave y versión), GET emisiones/:id, descargar, rectificar; adaptar rutas existentes. Separar generación síncrona acotada de trabajo prolongado; SPEC-006/007 validarán rendimiento y almacenamiento persistente.

## 7. Migraciones y casos de prueba

No retrocrear snapshots oficiales a partir del estado actual. Importar versiones existentes como históricos solo si archivo original y procedencia están acreditados. Registrar faltantes. Nueva migración compatible, claves, FK, ubicación privada, preflight y restauración.

| ID | Prueba / resultado esperado |
|---|---|
| D01 | IL-01 sin artículo o revista: bloqueante cuando aplica. |
| D02 | IL-02 sin artículo o revista: bloqueante cuando aplica. |
| D03 | Código/artículo incompatible con catálogo: error independiente. |
| D04 | Cargo administrativo: omisión de código cuando corresponde, sin inventar. |
| D05 | IL-01 con dos hasta distintos y coincidentes: se preservan ambos. |
| D06 | Licencia cruza mes: criterio inicio según versión, sin doble fila accidental. |
| D07 | Cambio de revista durante licencia: regla aprobada o emisión bloqueada. |
| D08 | Fecha desconocida y DNI ambiguo: error, sin completar por defecto. |
| D09 | Dos emisiones simultáneas: folios únicos y reintentos idempotentes. |
| D10 | Cierre/reapertura y reemisión: original intacto; nueva versión. |
| D11 | Constancia de agente dado de baja: atributos históricos correctos. |
| D12 | Planilla: totales conciliados y pendientes no convertidos en ausentes. |
| D13 | Texto largo y múltiples páginas: sin clipping, encabezados legibles. |
| D14 | PDF/XLSX/DOCX cotejados con snapshot y plantilla acreditada. |
| D15 | Exportación con prefijo fórmula y texto especial: seguro y fiel. |
| D16 | Descarga ajena o acceso clínico no autorizado: rechazo. |
| D17 | Fallo almacenamiento/render: estado error recuperable, no falso emitido. |
| D18 | Descarga posterior y hash: bytes originales verificables. |
| D19 | Upgrade con documentos previos: historia sin sobrescritura. |
| D20 | Candidatos excluidos y vacíos: conteo y motivo visible. |

## 8. Puerta de salida

Entregar docs/SPEC-004_RESULTADO.md con matriz DOC-001..005/H-008/H-012, mapeo campo→fuente→validación, versiones y procedencia de plantilla, muestras sintéticas renderizadas y comprobadas, pruebas, migraciones, permisos, rutas, evidencias y discrepancias. Ejecutar suites regresión, integración PostgreSQL, E2E, builds y Prisma validate. Cualquier instrucción normativa no confirmada debe quedar como bloqueo de emisión oficial; cierre técnico y aceptación institucional diferenciados. No prometer validez legal de documentos ni empezar SPEC-005 sin revisión.
