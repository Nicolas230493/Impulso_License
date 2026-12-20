# SPEC-004B · Cierre documental

**Estado al 20/12/2026 — CIERRE TECNICO VERIFICADO — ACREDITACION INSTITUCIONAL PENDIENTE**

**La emisión oficial queda bloqueada.** Secretaría puede revisar los motivos de bloqueo, los borradores, los conteos y el historial. Solo el laboratorio marcado puede generar muestras numeradas sobre datos ficticios. No se cargaron fuentes oficiales, no se asignaron responsables y no se emitió documentación real.

Se verificaron los escenarios D4B-01–27 y la regresión de 004. La conformidad normativa, la homologación visual y las reglas pendientes dependen del instituto. Se detiene el trabajo en 004B. Para considerar SPEC-006 también se necesita la verificación técnica de 005B y resolver o registrar formalmente las decisiones institucionales pendientes.

## Inventario R0 del 20/12/2026

Rama `main`, HEAD `4e340ba86866cd184521350dbb52b25c2631358e`, 19 migraciones versionadas. Antes de retomar había cambios en `backend/prisma/{bootstrap-admin.ts,schema.prisma,seed.ts}`, `backend/src/common/permisos.ts` y `secretaria/documentos/emisiones.dto.ts`. Estaban sin seguimiento el spec, la migración 20 y `acreditacion.service.ts`. Se conservaron. Las rutas de módulos parten de `backend/src/modules`.

Se revisaron los resultados de 001, 001B, 002, 003 y 004. Faltaba §7.1 de 004 y no había informe 005. Los antecedentes de 001B y 003 aportan tramos, revisiones, reglas congeladas y cierres. 002 mantiene los cómputos provisorios. El seed del laboratorio carga 54 motivos, 176 variantes y 175 reglas. No acredita ninguna referencia.

| Base anterior | Diagnóstico previo a integrar 004B |
|---|---|
| DOC-001, H-008 | Parcial. El validador comparaba artículos independientes, pero elegía la primera referencia por código/fecha. Aceptaba escalafón desconocido si había código y un dictamen no vinculado o sin resultado expreso. |
| DOC-002 | Parcial. Conteos y conciliación disponibles. Una solicitud sin motivo quedaba fuera de la consulta. Al excluir todas las filas, el PDF podía anunciar un mes sin novedades. |
| DOC-003, H-012 | Parcial. Constancias PDF servicios-v1 con snapshot y servicios-v2 con archivo y folio. Faltaba acreditar la plantilla y diferenciar la consulta. |
| DOC-004 | Parcial. Folios, historial y hash presentes. El E2E de junio de 2011 aceptaba un IL vacío sin fuente. El alta de catálogo permitía un solo paso. |
| DOC-005 | Parcial. IL PDF il-v2, planilla anual PDF, mensual XLSX y exportadores genéricos. DOCX solo como entrada. Secretaría probaba tipos de archivo y respuestas HTTP, sin cotejar las celdas ni el texto de cada página. |

## Fuentes cotejadas

Lectura de los cuatro enlaces de §4.1 de la especificación mediante Drive. Las fechas son de modificación del archivo. Los SHA-256 provienen de sus metadatos.

| Fuente y sección | Versión | Alcance |
|---|---|---|
| [IL-01](https://docs.google.com/document/d/15qn6gAwk3osiEVzipy3H0rM4hR1klhIJ/edit), anexo I, instructivo 1–5 | 2025-02-26 · `82ddfec4c98cc98ae2ab8ffe8eab8da644ff7db94443cf3af38d2fa470e5b4d5` | Período de RM y hasta del establecimiento incluso si coincide |
| [IL-02](https://docs.google.com/document/d/10eZmgY5miEHAqmMRpAfapffYwl1BdFG9/edit), anexo I, instructivo 1–5 | 2025-10-13 · `68d62fb430b81fc6788a58f5de2f8c121b68cca46c4c7c2e458a289c3a4d8dde` | Período otorgado. Falta detalle de otros eventos |
| [Modelo 2026](https://docs.google.com/document/d/1ywKVDxzg5Cbig3D5qSEaOFZnM8N_nWsQ/edit), encabezado y grilla anual | 2026-11-25 · `cc857386dbb12735b940ec87b713556286ad79d36e22ca636d8b402c70bfd6a6` | Asistencia, inasistencias, licencias, paros, feriados y firma. Falta glosario y fórmulas |
| [Observaciones](https://docs.google.com/document/d/17vVzIAEnIO0I7olpIklh3-OWAAZIkVIkTYfs3trm5bI/edit), materias y horas | 2026-11-25 18:23 UTC | Contexto de altas y bajas por materia. Límite de 32 sin cambios. Los IL de 2025 son ejemplos |

El cotejo de los instructivos fue textual. Faltan los textos vigentes y modificatorios de las resoluciones citadas en §4.1, el catálogo por jurisdicción y escalafón, y una constancia vacía autorizada. No se consultaron legajos ni se incorporaron datos personales reales.

## Resultado por requisito

En esta tabla los archivos de documentos parten de `backend/src/modules/secretaria/documentos`. Las páginas parten de `frontend/src/pages`. El alcance de la verificación es técnico y sintético.

| Requisito | Estado y evidencia |
|---|---|
| DOC-001, H-008, RF-11 y RF-12 | Implementado para solicitudes clasificadas. `il.ts:87–131,136–263` coteja la variante contra una revisión independiente y deja observados los casos ambiguos. Los eventos sin clasificación institucional siguen pendientes. |
| DOC-002 | Implementado. `il.ts:168–181,246–262` concilia solicitudes, versiones y reglas del cierre con el período. `documentos.service.ts:100–216` compara filas con franjas y conserva pendientes. |
| DOC-003, RF-13 | Implementado para períodos con contexto acreditado. `documentos.service.ts:337–387,485–511` y `emisiones.service.ts:82–134`. Plantilla institucional pendiente. |
| DOC-004, H-012 | Implementado. `emisiones.service.ts:42–80,174–201,238–325` usa el snapshot, conserva hash y archivo y serializa la finalización. La existencia de una emisión anterior no prueba acreditación. |
| DOC-005, RF-16 | PDF y XLSX verificados en el alcance documental. `documentos.service.ts:190–216,228–306,518–577`, `pdf.ts:9–74`, `reportes/exportar.ts:16–25`, `reportes/informes-647.ts:41–75`. Los reportes genéricos por solapamiento son borradores. DOCX de salida no disponible. |
| DOC-006 | Implementado el registro y la separación de permisos. `acreditacion.service.ts:16–85,100–213`, `backend/src/common/permisos.ts:36–54` y migración 20. Pendiente autorización real. |
| DOC-007 | Implementado para referencias IL. `acreditacion.service.ts:45–85,116–186` y `il.ts:211–244`. El XLSX del nomenclador conserva sus componentes numéricos como texto y no acredita artículos. `nomenclador/importador.ts:128–147,223–230` y `nomenclador/nomenclador.service.ts:66–107`. |
| DOC-008 | Implementado. La confirmación relee cierre, catálogo y filas con bloqueo institucional antes de reservar el folio. Un mes sin novedades también exige evidencia. `emisiones.service.ts:42–134,266–284`. |
| DOC-009 | Implementado en `DocumentosOficiales.tsx:19–245`, `Acreditaciones.tsx:33–151`, `Secretaria.tsx:17–49,110–124`, `emisiones.service.ts:144–201,285–326`. La decisión sobre fuentes tiene una pestaña propia sin permiso clínico implícito. |
| DOC-010 | Evidencia de las pruebas y limitaciones en las secciones siguientes y en `backend/test/verificar_muestras004b.py:24–61`. |

### IL v3 y fuentes de cada campo

Ambos anexos tienen una clave numerada de 1 a 5 y una zona de firma y fecha. La plantilla técnica se cotejó con esa clave. El visto bueno de diseño y la foliación por hoja quedan a cargo del instituto. Para vista previa y borrador se exige `reportes.ver`. Para confirmar se exige también `documentos.emitir`. Las filas con errores bloquean todo el informe.

| Campo y sección | Fuente efectiva y salida | Control |
|---|---|---|
| 1. Mes y año | Inicio civil de la solicitud, MM/AAAA | Una vez por inicio. Cruce de mes con advertencia. Efecto por mes separado en asistencia. |
| 2–3. Oficina/anexo y unidad | CUOF textual y nombre de la institución | Los datos de identidad y autoridad forman parte de la huella revisada. Ante cambio falta acreditación aplicable. |
| 4. Folio | Secuencia por institución, tipo y año más número de hoja | Folio en la transacción, borrador sin folio. La regla de serie está incluida en el contrato revisable. |
| 5. Documento, sexo y nombre | Legajo al generar el snapshot, DNI textual, F/M, apellido de soltera si consta y nombre | Bloqueo por identidad incompleta o DNI ambiguo. Sin inferir sexo. Los cambios personales anteriores al snapshot requieren evidencia histórica externa. |
| 5. Cargo y horas | Contexto del período, horas cátedra y código de cargo del catálogo asociado | Escalafón desconocido o código docente ausente bloquean. Para administración y servicios se omite, con advertencia si se cargó un código. |
| 5. Revista | Tramo histórico y revista congelada | T/I/S. Cambios, huecos, categorías sin equivalencia e incompatibilidad con la variante bloquean. |
| 5. Licencia y artículo | Código textual de variante, artículo registrado frente a ArticuloIL del régimen, escalafón y regla congelada al inicio | Una sola referencia aplicable. No se trasladan códigos por descripción. La agrupación 4 es explícita. |
| 5. Instrumento | Disposición o resolución vinculada de la institución, D/R y número textual | Sin instrumento inequívoco o con fecha en lugar de número se bloquea. |
| 5. Período IL-01 | Desde y hasta del único reconocimiento con su propio dictamen favorable, DD/MM/AA | Obligatorios. Hasta del establecimiento por separado, repetido si coincide. |
| 5. Período IL-02 | Desde y hasta otorgados, o continuidad explícita | No aplica el hasta del establecimiento. No se convierte una ausencia en sanción. |
| Pie | Autoridad del snapshot y espacio para firma, sello y fecha | Firma manuscrita pendiente. Sin firma legal simulada. |

### API, vigencia y permisos

- Bajo `/api/secretaria`, `GET documentos/il/:planilla` devuelve `puerta`, `cierre`, `candidatas`, `filas` y `conteos`. El control de constancias se consulta en `GET documentos/constancia/:id/control?corte=AAAA-MM-DD`. Las rutas de confirmación, reintento, descarga con hash, anulación y rectificación se conservan. Un rechazo documental devuelve HTTP 409 con `EMISION_BLOQUEADA`, motivos y conteos cuando aplican. La consulta de un período laboral sin acreditar puede fallar antes de esa evaluación.
- `GET catalogo-il` muestra estado y versión. Las dos escrituras antiguas sobre esa ruta se retiraron. `GET acreditaciones` lista decisiones propias de la institución. `GET acreditaciones/contexto/:tipo` devuelve el contrato y las reglas del nomenclador para preparar una propuesta. `POST acreditaciones` registra fuente, autoridad, referencia, versión, sección, ámbito, procedencia, vigencia, fundamento, plantilla y reglas. Para un artículo son necesarios regla, escalafón, código y artículo. No se registra una fecha supuesta. Una propuesta incompleta se rechaza y permanece sin acreditar.
- `POST acreditaciones/:id/decisiones` añade una decisión con fundamento. La secuencia es PENDIENTE_REVISION → REVISADA → ACREDITADA → ACTIVA. OBSERVADA cierra una propuesta sin habilitarla y permite otra versión. SUSTITUIDA conserva el último día aplicable. Se rechazan el segundo sucesor, el conflicto de ámbito, la superposición y la acreditación por el mismo revisor. El campo anterior `acreditadoPorId` identifica al proponente en versiones nuevas. El responsable efectivo figura en la cadena.
- Los cuatro permisos nuevos son `documentos.preparar`, `documentos.revisar`, `documentos.acreditar` y `documentos.activar`. Ni el seed ni el alta de administrador los asignan. El techo de permisos de gestión de usuarios se conserva. La primera asignación exige aprovisionamiento institucional autorizado y auditado. No se delega en el rol de consulta anterior.
- `POST /api/nomenclador/importar/vista-previa` devuelve `vistaId`. La confirmación exige el identificador, el mismo operador, archivo, ámbito, diferencias y una referencia de fuente con vigencia inicial explícita para altas nuevas. Se conserva la fecha de los tipos existentes. La carga técnica por CLI sigue separada del circuito de aprobación documental. Cargar variantes o reglas no activa referencias IL. Una modificación del encuadre o revistas invalida la coincidencia revisada y deja intacta la emisión previa.
- La generación de muestras numeradas exige entorno test, base y marcador del laboratorio y fuentes sintéticas activas. Usa series `EMISION_MUESTRA_*` y marca de prueba. En desarrollo solo hay borradores. En producción la consulta descarta las revisiones sintéticas. El servidor determina el entorno. La operación real sigue sin fuentes ni responsables designados.

## Decisiones y aprobación institucional

Todas las filas están pendientes. El instituto debe identificar a cada responsable y registrar la fecha de la decisión, el alcance temporal y territorial, el acto o archivo autorizado, su versión, la sección y el fundamento. No hay responsables designados ni fechas de aprobación registradas. Las decisiones sintéticas del laboratorio se excluyen de este registro.

| Pendiente de aprobación | Evidencia a solicitar al instituto | Comportamiento provisional, prueba y efecto |
|---|---|---|
| [ ] Competencia y catálogo | Designaciones para preparar, revisar, acreditar y activar. Textos completos y modificatorias de 872/02, 942/02, 28/02, 37/02 y referencias de oficina 3368/01, 3559/01 y 3137/02. Jurisdicción, institución, régimen, escalafón y vigencias | No hay permisos nuevos asignados ni fuentes oficiales cargadas. D4B-01–06 y 23. Bloquea IL incluso sin novedades. |
| [ ] Designaciones, tramos y horas | Criterio de presentación por cargo o materia, equivalencias de revista y fundamento del límite de horas | Una fila por designación afectada con tramo estable. Sin consolidación automática. Se conserva el límite de 32. D4B-09 y 12. Discrepancias bloquean el IL completo. |
| [ ] Mes de referencia | Instructivos vigentes, excepciones para continuidad, reincorporación y otros eventos | Inicio en IL, impacto por mes en asistencia. D4B-10, 11 y 17. Requiere aprobar la regla de presentación. |
| [ ] Permisos, inasistencias y sanciones | Tabla de códigos y artículos de IL-02 por evento, revista y régimen, instrumento exigible y tratamiento de eventos ajenos a solicitudes | Solo solicitudes clasificadas, sin deducciones a partir de ausencias. D4B-06, 08 y 13. Una solicitud sin clasificación queda observada. Los eventos externos al circuito requieren definición antes de aprobar la plantilla. |
| [ ] Cómputos de planillas | Modelo homologado, glosario CL/OC/J/I/D/H, fórmulas de incidencia y tratamiento de feriados y paros | Se muestran franjas y pendientes sin convertir horas en días. D4B-17 y 26. Planillas de trabajo pendientes de validación. |
| [ ] Identidad, formato, constancias y firmas | CUOF, registro histórico de agentes y cargos, modelo vacío autorizado de servicios, leyendas, espacios, serie, folio por hoja o informe, firmas y sellos de cada autoridad | Serie por institución, tipo y año, número de hoja separado, firma en blanco. D4B-14–16, 18 y 20. La plantilla y la identidad deben acreditarse antes de emitir. |

## Pruebas y evidencia

Laboratorio local con Node 22.24.0, PostgreSQL 16 en almacenamiento efímero, rol sin privilegios administrativos, destino validado por nombre, propietario, marcador y puerto de loopback. Copia por lista permitida sin archivos de entorno. Las siete suites HTTP usan bases independientes. Cada verificación HTTP corresponde a una línea de éxito del ejecutor con salida del proceso igual a cero. Las aserciones internas de servicios, las comprobaciones manuales y la prueba de navegador se informan aparte.

| Control | HEAD con 19 migraciones | 004B con 20 |
|---|---:|---:|
| Jest, 24 suites | 481/481 | 489/489 |
| Smoke | 49 | 49 |
| Secretaría | 42 | 42 |
| Ley 647 | 41 | 41 |
| Seguridad | 52 | 52 |
| Asistencia 002 | 16 | 16 |
| Cierre 003 | 27 | 27 |
| Documentos 004 | 29 | 34 |
| Total HTTP | 256/256 | 261/261 |
| Chrome con backend activo | Sin prueba en la base original | 2/2 |

Los ocho casos unitarios adicionales cubren escalafón sin determinar, dos revistas sin equivalencia, tres instrumentos inválidos, código alfanumérico y fecha final de RM. El aumento de cinco comprobaciones HTTP corresponde al circuito de control documental y permisos. Prisma validate, generación del cliente, TypeScript, Nest y Vite finalizaron correctamente en ambas versiones. Se conservan los casos D01–D20 de [004 §7](SPEC-004_RESULTADO.md). Pasaron también los tres controles Python del laboratorio y la integración de importación `test/importacion005.cjs`. Esta última es una regresión de dependencia. SPEC-005 queda fuera del dictamen.

Las 261 comprobaciones se contabilizaron por suite, sin sumar repeticiones. Después del ajuste de vigencia en el importador se repitieron Jest, TypeScript, los dos builds, las integraciones documental y de importación, Documentos, Ley 647, Secretaría y Chrome. Smoke, Seguridad, Asistencia y Cierre corresponden a la ronda anterior de 004B. La corrección posterior de la selección del folio de muestra se verificó regenerando el conjunto y ejecutando el cotejo de los siete PDF.

Las rutas de prueba de la tabla parten de `backend/test`. «Unidad» corresponde a `backend/src/modules/secretaria/documentos/documentos.spec.ts` y «Integración» a `documentos004.cjs`. Las filas agrupadas comparten escenario. No representan pruebas adicionales a sumar al total HTTP.

| D4B | Verificación aprobada | Evidencia |
|---|---|---|
| 01, 02 | El seed no acredita. Con catálogo vacío, fecha ausente, autoridad vacía o ámbito inválido no hay habilitación. | Integración 122–145 y `documentos004.e2e.mjs` |
| 03, 04 | Sin permiso, mismo revisor o fundamento vacío se rechaza. Cuatro decisiones con cuatro auditorías por cadena completa. | Integración 145–168 y `acreditacion004b.cjs:14–34` |
| 05, 06 | Superposición de artículos o plantillas y doble decisión rechazadas. Discrepancia 310 A frente a 999 con fuente. Sustitución y propuesta posterior a observación. | Integración 150–171 |
| 07, 08 | Artículo y revista obligatorios en ambos formularios. | Unidad 19–69 y bloque SPEC-004B |
| 09, 10, 11, 12 | Administrativo sin código, dos fechas hasta, cruce de mes y cambio de revista. | Integración 122–131 y 171–225, D04–D08 |
| 13 | Cuatro candidatas excluidas de cuatro, causas y bloqueo. Mes sin filas distinguible de un informe con errores. | Integración 122–131 y D20, HTTP |
| 14, 25 | Sustitución concurrente con emisión, una única revisión en todas las filas. El alta de febrero deja intacta la instantánea de enero. | Integración 227–248 y 405–416 |
| 15 | Reapertura y recierre, nueva revisión, original descargable y doble rectificación rechazada. | Integración 288–315 |
| 16 | Alta, baja y revista del período acreditado en la constancia. | Integración 317–330 |
| 17 | Conciliación mensual de franjas. Cuatro programadas, cuatro pendientes, cero ausentes. | Integración 348–371 |
| 18 | Misma clave y claves en competencia. Cuatro constancias simultáneas con folios 1 a 4. | Integración 227–248 |
| 19 | Fallas de renderizado y almacenamiento quedan en ERROR. Reintento recupera la emisión sin otro folio. | Integración 271–286 |
| 20, 26 | Inspección de PDF, carga del XLSX, tipo de celda, nombres largos, prefijos de fórmula y paginación. DOCX de salida no aplica. | Integración 348–385 y muestras |
| 21 | Descarga y consulta ajenas denegadas, autorización del archivo privado, hash y registro de acceso fallido al alterar bytes. | Integración 250–269, 332–346 y HTTP |
| 22 | Secretaría, junio de 2011 cerrado. Chrome comprueba botón deshabilitado, activa fuentes mediante fixture, confirma una muestra y coteja el historial con un solo documento LISTO. | `navegador004b.e2e.mjs` y `acreditacion004b.cjs:36–62` |
| 23 | Solicitud directa sin fuente rechazada incluso en mes vacío. La bandera de cliente es inválida. | `documentos004.e2e.mjs` |
| 24 | Legado previo a 004, actualización desde 19 y dos restauraciones. | Integración 42–52, `legado004.sql` y sección de migración |
| 27 | Vista, fuente y archivo verificados al aplicar. Código 2.01.01 preservado. Sin alta de revisiones ni cambios de saldos por la importación. El cambio de revistas invalida la referencia posterior. | Integración desde 387, `importacion005.cjs` y suites HTTP |

## Muestras y revisión visual

Los [ocho archivos de prueba](muestras-004b/) contienen únicamente datos ficticios. Cada página de los PDF y cada hoja del libro identifica la muestra como no oficial. Los identificadores, fechas de generación y hashes de nuevos ensayos pueden variar. El control de identidad binaria se hace sobre el mismo documento almacenado.

- [IL-01](muestras-004b/IL-01-enero.pdf) muestra RM del 05 al 09 de enero con hasta establecimiento el 07 y otra fila con ambos hasta el 09. Se distinguieron las dos columnas.
- [IL-02 de enero](muestras-004b/IL-02-enero-folio-1.pdf) presenta cuatro filas. Se contrastaron DNI, texto de las filas, artículos, instrumentos y fechas extraídos con Poppler contra el snapshot. La licencia hasta el 10 de febrero aparece en enero. El [borrador de febrero](muestras-004b/IL-02-febrero-sin-novedades-BORRADOR.pdf) no la duplica.
- [IL-02 de 37 filas](muestras-004b/IL-02-muestra-37-filas.pdf) ocupa tres páginas. Se comprobó una aparición por cada uno de los 37 DNI, encabezado por página, texto multilínea, tildes, diéresis, continuidad, pie y zona de firma.
- [Constancia con baja](muestras-004b/constancia-baja.pdf) y [constancia con folio](muestras-004b/constancia-folio-1.pdf) conservan períodos y espacio para firma. Falta el modelo autorizado para cotejar su diseño.
- [Planilla personal](muestras-004b/planilla-personal.pdf) y [planilla mensual](muestras-004b/planilla-mensual-mayo.xlsx) muestran datos pendientes. Se inspeccionaron las dos hojas impresas con LibreOffice y se leyeron las celdas con ExcelJS. Se conservaron ceros iniciales y prefijos de fórmula como texto. La impresión de prueba mantuvo todas las columnas y totales. El cotejo del modelo 2026 es parcial por falta de glosario y criterios de cómputo.

## Migración y restauración

La referencia anterior solo identificaba institución, planilla, código, fecha y usuario. No permitía identificar la regla congelada, distinguir el escalafón ni registrar decisiones sucesivas sin alterar el registro original. La [migración 20](../backend/prisma/migrations/20261223100000_acreditacion_documental/migration.sql) se aplica en una transacción. Se conservaron los 19 archivos SQL anteriores.

- `ArticuloIL` conserva su clave primaria y agrega versión positiva, escalafón y claves externas opcionales de régimen y regla, con control de integridad de los tres campos. La unicidad por ámbito y versión sustituye al índice anterior. Un índice parcial conserva la unicidad anterior de los registros sin régimen. Solo se admite acortar la vigencia con una decisión de sustitución.
- `RevisionDocumental` enlaza institución, actor, artículo opcional y revisión previa. Índices de artículo y de institución, tipo y estado. Sucesor único, evidencia obligatoria, controles de ámbito y transición, bloqueo de cambios y borrado. La evidencia de plantilla se registra sin artículo. Los snapshots nuevos guardan la versión, la evidencia, las referencias aplicables y la revisión de cierre cuando corresponde.
- No hay relleno normativo retrospectivo. Artículos previos sin cadena siguen como PENDIENTE_REVISION al consultar. La versión técnica inicial es 1. Los originales anteriores se distinguen como legado en el historial. Los pendientes antiguos sin control de acreditación requieren revisión antes de recuperar una emisión. No se regeneran PDFs previos ni se actualizan sus datos con el legajo actual.
- Instalación limpia, actualización 17 → 20 con constancia servicios-v1 y actualización 19 → 20 con documentos emitidos completadas. En D19 se usaron datos mínimos compatibles con las 17 migraciones, seguidos de `legado004.sql`. El hash y los datos de la constancia quedaron intactos y no se crearon emisiones a partir de ella.
- Comparación 19 → 20 → restauración en otra base vacía con `pg_dump -Fc` y `pg_restore --single-transaction`. Coincidieron los resúmenes de filas ordenadas con IDs, relaciones, fechas y hashes, excluyendo solo las cuatro columnas nuevas de `ArticuloIL`. Se conservaron 3 referencias, 11 documentos, 9 accesos, 11 archivos, 2 revisiones de cierre, 1 cierre, 7 movimientos de saldo, 177 reglas, 85 relaciones rol-permiso y 4 secuencias. Hubo 0 revisiones documentales creadas por migración, 4 permisos nuevos sin asignación y 0 FK sin validar.
- Segunda restauración con datos de ensayos 004B acumulados. Se compararon todas las columnas y coincidieron 13 artículos, 88 revisiones documentales, 24 documentos, 21 accesos, 24 archivos, 7 revisiones de cierre, 5 cierres, 14 movimientos, 180 reglas, 85 relaciones rol-permiso y 9 secuencias. Hubo 0 FK sin validar. Los dos ensayos se hicieron en laboratorios separados antes de la última regeneración de muestras.
- El almacenamiento se copió aparte. Se comparó el SHA-256 por ruta de 11 y 24 archivos cifrados respectivamente. El guard genera una clave nueva en cada proceso, por lo que no se ensayó el descifrado después de restaurar. Se probó la lectura con la clave original y la detección de corrupción durante la integración. Para recuperar documentos se necesitan el respaldo de la base, el del almacenamiento y la clave correcta bajo custodia separada.

**Recuperación ante conflictos.** Si falla la transacción de migración, diagnosticar el índice, la referencia o la restricción indicada y corregir hacia adelante con evidencia. Ante incidencias posteriores, suspender escrituras y emisión, conservar los originales y aplicar una corrección aditiva. Restaurar el conjunto anterior en un destino aislado, verificar integridad, permisos y descargas y conciliar las operaciones posteriores al corte antes de considerar una recuperación. Volver al código de 004 reabriría la vía de emisión sin fuentes. No se propone eliminar revisiones, reiniciar bases ni reusar folios.

## Reproducción

Comandos para una copia limpia en Linux con dependencias de ambos proyectos instaladas, Docker, rsync, Poppler, Google Chrome y un puerto libre por base. La instalación de Node se hace dentro del temporal. La ejecución requiere que el entorno permita loopback y Docker. Ejecutar desde la raíz y usar una sola instancia por número de base y puerto. El laboratorio crea usuarios y claves sintéticos.

```bash
set -e
R="$PWD"
python3 -B -m unittest discover -s backend/test -p test_laboratorio001b.py
cd "$(mktemp -d /tmp/lic001b.XXXXXXXX)"
npm install --no-audit --no-fund --ignore-scripts node-linux-x64@22.24.0
laboratorio() { python3 -B "$R/backend/test/laboratorio001b.py" "$@"; }
laboratorio copiar "$R"
laboratorio crear
trap 'laboratorio cerrar' EXIT
laboratorio nueva 1
laboratorio backend 1 prisma validate
laboratorio backend 1 prisma generate
laboratorio backend 1 prisma migrate deploy
laboratorio backend 1 ts-node --transpile-only prisma/seed.ts
laboratorio backend 1 tsc --noEmit
laboratorio backend 1 nest build
laboratorio backend 1 jest --runInBand
laboratorio frontend 1 tsc -b
laboratorio frontend 1 vite build
laboratorio backend 1 node test/documentos004.cjs --muestras
python3 -B "$R/backend/test/verificar_muestras004b.py"
laboratorio backend 1 node test/importacion005.cjs
n=10
for suite in smoke secretaria ley647 seguridad asistencia002 cierre003 documentos004 navegador004b
do
  n=$((n+1))
  laboratorio nueva "$n"
  laboratorio backend "$n" prisma migrate deploy
  laboratorio backend "$n" ts-node --transpile-only prisma/seed.ts
  laboratorio backend "$n" node test/ejecutar-e2e.mjs "$suite"
done
laboratorio backup 1
laboratorio nueva 5
laboratorio restaurar 5
cp -r storage-spec001_test_1 storage-spec001_test_5
for n in 1 5
do
  (cd "storage-spec001_test_$n" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "bytes-$n"
  laboratorio sql "$n" > "datos-$n" <<'SQL'
SELECT format('SELECT %L, count(*), md5(string_agg(to_jsonb(t)::text, '''' ORDER BY to_jsonb(t)::text)) FROM %I t;', x, x)
FROM unnest(ARRAY['ArticuloIL','RevisionDocumental','DocumentoEmitido','AccesoDocumento','archivos','ConstanciaEmitida','CierreRevision','CierreMensual','MovimientoSaldoLicencia','reglas_variantes','rol_permisos','secuencias_documentos']) x
\gexec
SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated;
SQL
done
diff bytes-1 bytes-5
diff datos-1 datos-5
laboratorio cerrar
trap - EXIT
```

Para la línea base se usó el contenido versionado de `4e340ba` en otro temporal, sin la prueba de navegador. Una vez tomadas las medidas previas se agregó solo la migración 20 a esa copia, se ejecutó `prisma migrate deploy` y se repitieron las comparaciones. Para D19 se dejó solo el conjunto 1–17 en la copia temporal antes del primer deploy, se insertaron una institución, un usuario y un docente de prueba, y se ejecutó `laboratorio sql 4 < "$R/backend/test/legado004.sql"`. Con las migraciones 18–20 restituidas en esa copia se ejecutaron el segundo deploy y `laboratorio backend 4 node test/documentos004.cjs --upgrade`.

**Incidencias durante la ejecución.** Se corrigió una proyección mal cerrada detectada por TypeScript. El seed actual requería la columna escalafón todavía ausente en el esquema de D19. Se repitió con la preparación mínima mencionada. Hubo procesos interrumpidos, una ejecución anterior al fin de la compilación y colisiones de puertos locales. Se repitieron las pruebas afectadas. Un intento de Jest dentro del sandbox dio 482/489 con fallos de escucha local y de subprocesos del seed. La repetición con acceso a loopback pasó las 24 suites. Chrome inicialmente agotó el tiempo de espera al ingresar a Secretaría. Se ajustó la prueba para esperar la sesión y navegar por el enlace de Secretaría. El cotejo de texto detectó que la primera promesa de cuatro constancias en paralelo podía devolver el folio 4. Se corrigió la selección de la muestra por folio. Vite advirtió sobre una anotación de Zod descartada por Rollup y el tamaño de algunos paquetes. La conversión de LibreOffice terminó pese al aviso de Java. Ninguna ejecución interrumpida cuenta como aprobada.

## Archivos de la intervención

- `backend/prisma/` incluye `schema.prisma`, `seed.ts`, `bootstrap-admin.ts` y `migrations/20261223100000_acreditacion_documental/migration.sql`.
- `backend/src/` incluye `common/permisos.ts` y en módulos `cargos/tramos.ts`, `nomenclador/{importador,nomenclador.controller,nomenclador.service}.ts`, `reportes/informes-647.ts`, `secretaria/{secretaria.controller,secretaria.module}.ts` y `secretaria/documentos/{acreditacion.service,documentos.service,documentos.spec,emisiones.controller,emisiones.dto,emisiones.service,il,pdf}.ts`.
- `backend/test/` incluye `acreditacion004b.cjs`, `documentos004.cjs`, `documentos004.e2e.mjs`, `ejecutar-e2e.mjs`, `navegador004b.e2e.mjs` y `verificar_muestras004b.py`.
- `frontend/src/` incluye `layouts/AppLayout.tsx`, `routes/index.tsx`, `utils/permisos.ts` y `pages/{Acreditaciones,DocumentosOficiales,Secretaria,admin/NomencladorAdmin,docentes/DocenteDetalle}.tsx`.
- `docs/` incluye ambos informes de resultado y `muestras-004b/`. El archivo de especificación recibido quedó intacto. Trabajo local sin push ni despliegue.
