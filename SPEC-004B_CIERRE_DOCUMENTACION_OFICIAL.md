# SPEC-004B — Cierre documental y acreditación del catálogo oficial

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 20/12/2026  
**Prioridad:** P1 | **Antecedentes:** AUD-001, SPEC-001/001B, SPEC-002, SPEC-003 y SPEC-004.  
**Cobertura:** H-008, H-012, RF-11, RF-12, RF-13 y RF-16; DOC-001..005.  
**Stack de referencia:** Node 22, NestJS 11, Prisma 6, PostgreSQL 16, React 19.

## 1. Objetivo y situación inicial

El informe comunicado por Codex el 20/12/2026 clasifica SPEC-004 como parcial: la generación documental funciona técnicamente, pero falta completar el informe final y acreditar el catálogo oficial. La línea base comunicada de las SPEC-001..005 es 481/481 pruebas unitarias, 256/256 verificaciones E2E, builds aprobados, 19 migraciones y actualización/restauración de PostgreSQL de prueba. Estos resultados no se han verificado independientemente; deben contrastarse con el repositorio.

Cerrar las brechas técnicas y documentales sin reconstruir el módulo. Verificar la exactitud de informes IL-01, IL-02, planillas y constancias, mantener las emisiones históricas inmutables y establecer una puerta de acreditación institucional que impida presentar plantillas o datos no acreditados como oficiales.

**No confundir cierre técnico con conformidad institucional o jurídica.** Si faltan fuentes esenciales, la implementación puede estar preparada y probada con fixtures, pero la aprobación normativa y la emisión oficial deben permanecer bloqueadas.

## 2. Alcance, restricciones y orden de ejecución

- Cambios locales exclusivamente cuando el propietario autorice a Codex a implementar. No modificar bases reales, descargar legajos médicos para fixtures, hacer push ni desplegar.
- Usar Node 22 y PostgreSQL 16 desechable, datos y credenciales sintéticos, guard de destino y exclusión de secretos según DB-008. No leer valores de .env reales.
- Reutilizar catálogo, nomenclador, documentos, snapshots, cierres y permisos existentes. No crear otro catálogo editable que compita con el canónico.
- No modificar las 19 migraciones previamente aplicadas (verificar cantidad real); crear nuevas únicamente si existe una brecha de persistencia demostrada.
- SPEC-005B puede corregirse antes o en una rama de trabajo separada si no altera las dependencias documentales; no afirmar que SPEC-005 está cerrada. Para comenzar SPEC-006, exigir verificación técnica de ambas complementarias y un registro explícito de las decisiones institucionales pendientes.
- Tomar los nombres de modelos, endpoints y campos propuestos como orientativos; contrastarlos con el código real.
- No consultar normativa mediante servicios externos no autorizados ni inventar valores. Usar instructivos originales y catálogo acreditado entregados por el instituto; verificar vigencia y alcance con el responsable institucional. No asumir que un instructivo antiguo basta para certificar normativa actual.

## 3. R0 — Inventario y diagnóstico verificable

Antes de cambiar código:

1. Registrar rama, commit, git status y diferencias locales. No revertir cambios ajenos.
2. Leer docs/SPEC-004_RESULTADO.md, o documentar su ausencia, informes 001..005, schema.prisma, migraciones, documentos.service.ts, il.ts, secretaria.controller.ts, reportes, catálogo/regímenes/variantes, instrumentos legales, emisión, frontend y pruebas.
3. Inventariar versiones de plantillas, generadores y formatos efectivamente disponibles. Para cada campo IL, localizar origen, validador, formato de salida, permisos y cobertura real.
4. Comprobar si existe nomenclador con códigos, artículos, situaciones de revista, escalafón, vigencias y procedencia; distinguir datos de seed/fixture de datos acreditados. No usar la mera existencia de una fila como prueba de acreditación.
5. Ejecutar baseline seguro: builds, TypeScript, Prisma validate, suites pertinentes y generación sintética de cada documento. Guardar resultados y reproducir cualquier defecto nuevo antes de remediarlo.
6. Elaborar matriz DOC-001..005: implementado y verificado, parcial, ausente o bloqueado. Identificar pruebas que solo verifican respuesta HTTP pero no contenido documental.

## 4. DOC-006 — Inventario de fuentes y acreditación

### 4.1 Documentos de referencia

| Fuente compartida previamente | Utilidad | Límite |
|---|---|---|
| Instructivo IL-01: 19-INFORME-e-INSTRUCTIVO-Mensual-de-Licencias-por-Enfermedad-IL-01.docx | Estructura, campos y fecha de referencia | No contiene necesariamente todo el catálogo vigente |
| Instructivo IL-02: 20220623_000000_20___INFORME_Mensual_de_Licencias_Permisos_Inasistencias_y_Sanciones___IL_02.docx | Estructura y clasificación documental | Requiere verificación institucional |
| Observaciones | Contexto de docentes, materias y horas | No sustituye la norma |
| PLANILLA MODELO 2026.docx | Asistencia, columnas, totales y firma | Glosario y fórmulas requieren confirmación |
| Constancias de Servicios Prestados 2026 | Formato y atributos históricos | Usar plantilla vacía o anonimizada autorizada |
| Planillas de licencia 2025 | Ejemplos de uso de IL-01/02 | No importar como históricos ni usar datos personales en tests |

Referencias seguras para localizar los originales dentro del Drive previamente autorizado:
- IL-01: https://docs.google.com/document/d/15qn6gAwk3osiEVzipy3H0rM4hR1klhIJ/edit
- IL-02: https://docs.google.com/document/d/10eZmgY5miEHAqmMRpAfapffYwl1BdFG9/edit
- Observaciones: https://docs.google.com/document/d/17vVzIAEnIO0I7olpIklh3-OWAAZIkVIkTYfs3trm5bI/edit
- Planilla modelo: https://docs.google.com/document/d/1ywKVDxzg5Cbig3D5qSEaOFZnM8N_nWsQ/edit

Los instructivos relevados mencionan, entre otras, las resoluciones 872/02, 942/02, 28/02, 37/02 y códigos de oficina/anexo relacionados con 3368/01, 3559/01 y 3137/02. Estas son referencias documentales, no afirmaciones de vigencia normativa. Solicitar las fuentes completas, sus modificaciones y confirmación de jurisdicción, escalafón, institución y fechas aplicables.

### 4.2 Registro de evidencia normativa

Reutilizar entidades existentes; si resultan insuficientes, evaluar:
- FuenteNormativa: identificador, título, autoridad emisora, referencia, versión/hash de archivo autorizado, páginas o sección, fecha de publicación si acreditada, vigencia y ámbito, ubicación privada, procedencia.
- Revisión de acreditación: fuente y versión de catálogo, estado, fecha de revisión, responsable autorizado, decisión, fundamento/evidencia, vigencia, revisión anterior y motivo de rectificación.
- Vínculo a cada versión de código/artículo/regla aplicable y a la versión de plantilla.

Estados conceptuales: SIN_FUENTE, PENDIENTE_REVISION, ACREDITADA, OBSERVADA, SUSTITUIDA (ajustar a enums existentes). No equiparar SUSTITUIDA con inválida en toda fecha; conservar historial y vigencia. El sistema no debe atribuir autoridad oficial automáticamente a un archivo subido, seed, fixture o nombre de resolución.

Crear permisos separados para preparar/revisar/acreditar y activar reglas, con auditoría; no ampliar privilegios ni decidir quién puede acreditar sin autorización institucional. Acreditación exige evidencia y datos de versión suficientes. Bloquear conflictos entre versiones aplicables. Para una fuente sin fecha conocida, no inferir vigencia.

## 5. DOC-007 — Catálogo independiente, reglas y trazabilidad

- Identificar la fuente canónica de código de licencia, artículo, régimen, tipo de cargo y situación de revista. La comparación del artículo del registro contra el de referencia debe consultar una versión independiente del catálogo efectivo para la fecha definida por el instituto; no utilizar el mismo campo como ambos valores.
- Asegurar claves únicas según ámbito, escalafón, código y versión. Un código puede tener significados distintos por régimen o período. Mantener códigos como texto, ceros iniciales, letras y barras. No asumir que los códigos coinciden con los IDs internos.
- Validar ausencia, duplicidad, vigencia incompatible y discrepancia entre código/artículo; diferenciar error de dato, referencia pendiente y conflicto de normativa.
- Las reglas sintéticas o provisionales pueden alimentar simulación, pruebas y vista previa claramente rotulada; no se activan como reglas oficiales. Conservar reglas acreditadas históricas para reproducir decisiones previas.
- La acreditación de una nueva versión no modifica licencias aprobadas, saldos, cierres ni documentos emitidos. Una corrección posterior requiere revisión/rectificación auditada según SPEC-003 y SPEC-004.
- En importación de catálogos, previsualizar, comparar, validar fuentes y aprobar; sin aplicar automáticamente códigos desconocidos ni asignarlos por coincidencia de descripción. Reutilizar staging de SPEC-005 si procede; no depender de una UI de importación todavía defectuosa para probar acreditación.
- Cotejar el límite de horas y las reglas institucionales que afectan reportes con su fuente; no cambiar el límite de 32 ni introducir equivalencias sin acreditación.

## 6. DOC-008 — Matriz de campos y control de emisión

| Campo / criterio | IL-01 | IL-02 | Validación |
|---|---|---|---|
| Mes/año | Sí | Sí | Inicio de licencia según instructivo; confirmar excepciones para otros eventos |
| Oficina/anexo, unidad educativa, folio | Sí | Sí | Identidad y numeración acreditadas |
| DNI, sexo según formulario, apellido y nombre | Sí | Sí | Legajo/snapshot según datos acreditados; no inferir |
| Código de cargo/horas | Condicional | Condicional | Omitir en administrativo/servicios conforme instructivo |
| Descripción cargo, horas cátedra | Sí | Sí | Período laboral, unidad y regla de presentación |
| Situación de revista T/I/S | Según aplicabilidad | Según aplicabilidad | Período histórico, no actual |
| Código licencia, artículo | Sí | Sí | Versión canónica independiente acreditada |
| Instrumento D/R y número | Según aplicabilidad | Según aplicabilidad | Texto y evidencia, no fecha mal convertida |
| Desde y hasta | Reconocimientos Médicos | Período otorgado | Fechas civiles, fuente correcta |
| Hasta establecimiento | Sí | No | Conservar separado incluso si coincide con RM |
| Firmante/sello/fecha | Según formato | Según formato | No simular firma legal |

Confirmar cada fila contra instructivos originales y registrar versión/página/sección. Distinguir obligatorio, condicional, no aplica, advertencia y bloqueante. No rellenar campos desconocidos con 0, fecha actual, datos de otra designación, sexo inferido o código ficticio.

### Discrepancias que requieren decisión institucional
- ¿Se presenta una fila por designación, por tramo laboral o se agregan horas/revista? No duplicar solicitudes ni inventar criterio de consolidación.
- ¿Cómo se informa una licencia cruzando meses? Distinguir mes de inicio en IL de impacto por mes en asistencia.
- ¿Qué código/artículo identifica permisos, sanciones e inasistencias en IL-02? No inferir sanción de una ausencia.
- ¿Qué significa cada sigla CL/OC/J/I/D/H y qué fórmulas de incidencia se aplican?
- ¿Qué campos, firmas, folios/series y formatos son obligatorios para cada autoridad?

Para cada una: fuente requerida, opción técnica provisional, responsable, estado, prueba y efecto sobre emisión. Si afecta una fila, marcarla observada, y bloquear emisión final del informe salvo exclusión explícitamente respaldada por criterio institucional; no omitir filas en silencio.

### Puerta de emisión oficial
Validar en servidor, al confirmar y dentro de un control transaccional coherente: permiso de emisión, ámbito, cierre/revisión cuando aplica, snapshot y plantilla, acreditación efectiva del catálogo, reglas de presentación, todas las filas y numeración. Si falta una condición crítica, rechazar con error estructurado y mantener vista previa no oficial claramente rotulada.

La prueba técnica puede generar documentos marcados "MUESTRA — DATOS FICTICIOS — NO OFICIAL", sin confundirlos con emisiones oficiales, firmas válidas ni consumir su serie de folios reales. No autorizar operación definitiva por una bandera enviada por React. Cualquier excepción de acreditación requiere decisión institucional explícita y no debe simular cumplimiento.

## 7. DOC-009 — Reproducibilidad e interfaz

- Revisar snapshots existentes de constancias e informes (SPEC-001/003/004), versionar plantilla/catálogo/regla y revisión de cierre; conservar hash y artefacto original emitido. No reconstruir el pasado a partir de valores actuales ni alterar PDFs anteriores.
- Folios, estado de emisión, confirmación y recuperación de archivo idempotentes; diferenciar borrador, generado/emitido, error y rectificación. Si una generación falla, reintentar sin duplicar efectos ni declarar un archivo inexistente disponible.
- UI Secretaría: mostrar estado de acreditación y fuentes faltantes, validación por fila, conteo de incluidos/excluidos con causa, vista previa, cierre/revisión de referencia, versión, historial y bloqueo de emisión oficial en servidor y UI. Separar rol responsable de aprobación del acceso clínico.
- Revisar PDF, DOCX y XLSX realmente soportados según SPEC-004; usar datos sintéticos, nombres largos, caracteres especiales y múltiples páginas. Verificar visualmente que no faltan columnas ni filas, cotejar valores y totales con payload/snapshot. Conservar códigos como texto, proteger exportación de fórmulas y almacenamiento privado.
- No añadir una segunda implementación de generación ni exportar diagnósticos/documentos médicos no exigidos por formularios.

## 8. Migraciones, si corresponden

Preferir corregir validadores, mapeos, configuración y documentación sin ampliar esquema. Si falta persistencia de acreditación, procedencia o vínculo de versión, justificar y crear migración aditiva nueva. Inventariar FK, claves, índices, usos de catálogo y snapshots. Backfill únicamente desde evidencia demostrable; para catálogos legacy sin fuente, marcar PENDIENTE_REVISION, nunca ACREDITADA por defecto. No bloquear destructivamente consultas históricas ni fingir que documentos emitidos antes cumplieron la nueva puerta; distinguir su estado legado y exigir acreditación para nuevas emisiones oficiales.

Aplicar expandir → backfill idempotente → diagnóstico → validar → restringir según casos. Ensayar instalación limpia, actualización desde la línea base de 19 migraciones (o cantidad observada) y restauración sintética; comparar IDs, conteos, relaciones, hashes, vigencias y permisos. No editar migraciones antiguas, no db push ni reset de base no desechable. Documentar forward-fix/rollback y conflictos.

## 9. DOC-010 — Pruebas obligatorias

| ID | Escenario | Criterio |
|---|---|---|
| D4B-01 | Seed sin fuente acreditada | No se considera catálogo oficial |
| D4B-02 | Fuente incompleta o sin vigencia | Pendiente; no activación ni emisión oficial |
| D4B-03 | Acreditar versión sin permiso/evidencia | Rechazo, sin mutación |
| D4B-04 | Acreditación autorizada con fixture | Registro versionado y auditable; fixture no oficial real |
| D4B-05 | Código duplicado o vigencias contradictorias | Error o conciliación explícita |
| D4B-06 | Código/artículo discrepantes | Validador independiente los detecta |
| D4B-07 | Artículo/revista faltantes IL-01 | Bloqueante donde corresponde |
| D4B-08 | Artículo/revista faltantes IL-02 | Bloqueante donde corresponde |
| D4B-09 | Personal administrativo | Omisión del código según plantilla, sin código ficticio |
| D4B-10 | IL-01 dos fechas hasta iguales/distintas | Ambas preservadas y visibles |
| D4B-11 | Licencia cruza mes | Inclusión por criterio acreditado, sin duplicación accidental |
| D4B-12 | Cambio de revista durante licencia | Regla acreditada o bloqueo de emisión |
| D4B-13 | Filas inválidas o excluidas | Conteo y motivos; no informe final incompleto |
| D4B-14 | Catálogo nuevo tras emisión anterior | Snapshot/hash anterior intacto |
| D4B-15 | Rectificación/reapertura y recierre | Nueva revisión, originales consultables |
| D4B-16 | Constancia de agente con alta/baja | Atributos históricos, no valores actuales |
| D4B-17 | Planilla con faltantes y totales mensuales | Conciliación sin inferir ausencias diarias |
| D4B-18 | Dos emisiones simultáneas/retry | Folios de serie correspondiente únicos, sin doble operación |
| D4B-19 | Error de render o almacenamiento | Estado recuperable, no falso emitido |
| D4B-20 | PDF/DOCX/XLSX sintéticos | Campos/valores y diseño cotejados; marca de prueba |
| D4B-21 | Descarga/validación de otra institución | Rechazo sin PII ni datos médicos filtrados |
| D4B-22 | Preview y emisión desde navegador | UI y API reflejan misma puerta de acreditación |
| D4B-23 | Intento API directo para evadir bloqueo | Rechazo aunque cliente manipulado |
| D4B-24 | Upgrade legacy y restauración | Datos, revisiones y archivos anteriores preservados |
| D4B-25 | Catálogo cambiado concurrentemente a emisión | Snapshot coherente o conflicto/revalidación |
| D4B-26 | Export con texto tipo fórmula y nombres largos | Seguro, legible, sin clipping |
| D4B-27 | Dependencias de licencia/asistencia/cierre/importación | Sin regresiones ni alteraciones de saldos |

Ejecutar regresión D01..D20 de SPEC-004, unitarias, integración PostgreSQL real, concurrencia cuando aplique, navegador real con backend activo (herramienta existente o Playwright si autorizada), E2E Smoke/Secretaría/Ley 647/Seguridad, TypeScript, builds, Prisma validate/generate y migraciones. Comparar con baseline 481 unitarias/256 verificaciones E2E; aclarar cambios de cantidad, qué constituye una verificación y qué no se ejecutó. No eliminar tests ni ocultar fallos.

## 10. Entregables y criterios de aceptación

Entregar docs/SPEC-004B_RESULTADO.md y completar docs/SPEC-004_RESULTADO.md conservando la evidencia anterior:
1. Commit, estado Git, entorno, baseline y archivos modificados.
2. Matriz DOC-001..010 y H-008/H-012/RF-11..13/16 con evidencia ruta:línea y estado.
3. Inventario de fuentes/versions, matriz campo-fuente-validación, estado acreditación y decisiones institucionales pendientes.
4. Muestras sintéticas, comparación con instructivos disponibles, resultados de revisión visual y contrato API/UI.
5. Migraciones si aplican, pruebas D4B-01..27, regresión, comandos, resultados, restauración y riesgos.
6. Checklist de aprobación institucional: responsable, evidencia, alcance y fecha, sin simular aprobación.
7. Indicar qué queda habilitado para pruebas y qué bloqueado para emisión oficial.

### Puerta de salida
- [ ] Validadores independientes, campos requeridos y control de emisión probados.
- [ ] Fuentes/versiones rastreables; datos no acreditados no se utilizan como oficiales.
- [ ] Documentos de muestra reproducibles, originales históricos intactos.
- [ ] Informe SPEC-004 completo, pruebas críticas ejecutadas y sin P1 técnicos pendientes.
- [ ] Acreditación institucional real registrada o declarada pendiente con emisión oficial bloqueada.
- [ ] Seguridad de adjuntos, autorización, migraciones y restauración verificadas cuando aplican.

Estados finales: BLOQUEADO / PARCIAL / CIERRE TECNICO VERIFICADO — ACREDITACION INSTITUCIONAL PENDIENTE / CIERRE TECNICO E INSTITUCIONAL ACREDITADO (solo con evidencia y aprobación real). No equiparar estado técnico verde con validez oficial. No avanzar a despliegue ni emitir documentación oficial real; detenerse y presentar informe al propietario.
