# SPEC-001 — Integridad de la base de datos

**Proyecto:** Impulso License | Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026  
**Base:** AUD-001, commit `3eef46dd66fae29caaed694b93c38cdb00379bee`  
**Stack:** NestJS 11, Prisma 6, PostgreSQL 16, React 19, Node 22.

## 1. Objetivo y autorización

Implementar la remediación de H-001 y H-002 (P1), y H-010 y H-012 (P2), sin reescribir el sistema. La autorización comprende cambios locales de código, migraciones nuevas y pruebas en una base desechable con datos sintéticos. No autoriza despliegues, modificaciones de bases existentes, importación de datos reales, publicación ni push. Si el entorno no permite pruebas reales, declarar el bloqueo y no certificar el resultado.

## 2. Fase R0 — Línea base obligatoria

- Revisar `git status`, commit, `.nvmrc`, `backend/prisma/schema.prisma`, las nueve migraciones existentes, `cargos/cargos.service.ts`, DTO, controladores, importación, asistencia, solicitudes, documentos y pruebas. No sobrescribir cambios ajenos.
- Inventariar todos los lectores y escritores de Designacion, PeriodoDesignacion, Horario, Curso, EspacioCurricular y Carrera. Identificar cascadas y consumidores de fechas, activa, revista y horasCatedra.
- Usar Node 22; validar Prisma, generar cliente, ejecutar builds y suites existentes en entorno aislado. Aplicar migraciones históricas a PostgreSQL 16 desechable. Registrar comandos y resultados; no utilizar credenciales reales.
- Documentar discrepancias del informe AUD-001 respecto del código actual. Si existen decisiones de negocio incompatibles o datos históricos ambiguos, no inventar valores.

## 3. DB-001 — Vigencia laboral única (H-001)

**Prioridad:** P1. `PeriodoDesignacion` será la fuente canónica de vigencia y atributos laborales temporales; `Designacion` conservará identidad y vínculos estables. Revisar el esquema antes de decidir nombres exactos.

Campos conceptuales del período: id, designacionId, alta (DATE), baja nullable (DATE), situación de revista, horas cátedra (Decimal o entero según unidad validada), referencias a instrumentos de alta/baja, motivo, metadatos de creación y rectificación. Preservar también atributos que cambien y sean necesarios para reproducir constancias (cargo, sede, oferta, según evidencia). No copiar datos actuales como si fueran hechos históricos.

- Intervalos administrativos inclusivos [alta,baja]; baja nula significa abierto. Si la institución utiliza baja como primer día no trabajado, documentar y solicitar validación antes de cambiar esa semántica.
- Impedir baja anterior a alta y solapamientos de períodos efectivos de la misma designación. Permitir designaciones distintas simultáneas.
- Crear restricciones SQL CHECK y, cuando sea viable, EXCLUDE con daterange y btree_gist; comprobar soporte del proveedor. Si no está disponible, usar bloqueo transaccional consistente y documentar garantías y límites.
- Prohibir eliminación física de períodos utilizados históricamente. Rectificar con motivo, actor, fecha y registro anterior; mantener historial inmutable. Revisar onDelete Cascade y usar Restrict/NoAction donde corresponda.
- No mantener dos fuentes editables de fechas/horas/revista. Si se conservan campos heredados para compatibilidad, derivarlos de la fuente canónica y evitar escrituras independientes. Retirarlos solo tras migración y verificación de consumidores.
- Centralizar `vigenteEn(fecha)` y `vigentesEnIntervalo(desde,hasta)` en un servicio de dominio; no usar el estado activo actual para consultas históricas.

**Aceptación:** alta, baja, reingreso y rectificación conservan el historial; un docente dado de baja en abril sigue apareciendo en consultas de marzo; no se permiten períodos inválidos ni solapados; las referencias existentes sobreviven.

## 4. DB-002 — Carga horaria temporal y concurrencia (H-002)

**Prioridad:** P1. Calcular la suma de horas cátedra de períodos efectivos concurrentes del mismo docente en el ámbito institucional definido. No sumar cargos futuros o vencidos ni convertir cargos administrativos en horas sin equivalencia aprobada.

- Calcular máximos por puntos de cambio de los intervalos, no solo en la fecha actual. Usar fechas administrativas sin desplazamiento de zona horaria.
- El valor 32 es una regla provisional del relevamiento, no una norma certificada. Configurar umbral, ámbito, vigencia y política de advertencia/bloqueo. Hasta validación institucional, advertir y registrar excesos; no rechazar ni alterar históricos automáticamente.
- Diseñar excepciones autorizadas con motivo, instrumento cuando corresponda, responsable y vigencia. No permitir que el cliente decida si se omite el control.
- Centralizar altas, cambios, importaciones y rectificaciones en el mismo servicio transaccional. Serializar operaciones por docente e institución mediante bloqueo de fila estable o aislamiento Serializable con reintentos acotados; todos los escritores deben respetar el protocolo. Probar dos conexiones reales.

**Aceptación:** 20+12 horas simultáneas totalizan 32; 20+13 generan la respuesta configurada; dos períodos no concurrentes no se suman; un alta futura no altera el total actual; dos altas simultáneas no eluden la política de bloqueo cuando está habilitada.

## 5. DB-003 — Estructura académica versionada (H-010)

**Prioridad:** P2. Reutilizar Institucion, Sede, Carrera, Curso y EspacioCurricular. Evaluar PlanEstudio (versión, vigencia, instrumento), vínculo PlanUnidadCurricular y OfertaAcademica (ciclo lectivo, sede, unidad, comisión/curso). No duplicar Curso con Comision si ya representa esa entidad.

- Permitir que una unidad curricular aparezca en distintos planes mediante vínculo explícito si el dominio lo requiere.
- Una oferta pertenece a una combinación institucional coherente; impedir referencias cruzadas entre instituciones. Mantener planes anteriores y designaciones vinculadas a su contexto histórico.
- Crear claves únicas compuestas e índices según consultas reales; evitar imponer códigos o equivalencias que no estén documentados.
- Migrar relaciones existentes únicamente cuando sean inequívocas. Dejar registros ambiguos en un informe de conciliación, sin asignaciones ficticias.

**Aceptación:** dos versiones de plan y dos comisiones de una materia pueden coexistir; modificar el plan vigente no altera la oferta ni designaciones históricas; no se admiten relaciones interinstitucionales inválidas.

## 6. DB-004 — Fidelidad histórica de constancias (H-012)

**Prioridad:** P2. Revisar `secretaria/documentos/documentos.service.ts:240-269` según el commit auditado. Generar constancias a partir de períodos y atributos vigentes en la fecha consultada, no de valores actuales.

- Diferenciar consulta histórica recalculada de documento ya emitido. Para nuevas emisiones, conservar snapshot de datos, versión de plantilla, fecha de corte, emisor, identificador y hash del archivo si se almacena. No duplicar un modelo de emisión si ya existe uno adecuado.
- Una rectificación posterior genera una nueva versión; no modifica el documento emitido. Restringir acceso y evitar información médica innecesaria.
- No certificar formato oficial hasta contrastar los modelos documentales originales. No regenerar constancias antiguas como si fueran originales.

**Aceptación:** cambios de revista, horas, materia o baja posteriores no modifican una constancia emitida; una consulta histórica reconstruye los atributos conocidos y señala datos faltantes.

## 7. Migraciones seguras (R1)

1. Añadir campos y tablas de forma compatible; no editar migraciones aplicadas.
2. Ejecutar diagnóstico de inconsistencias: fechas contradictorias, solapamientos, períodos ausentes, horas nulas, referencias inválidas y cascadas peligrosas.
3. Backfill determinista e idempotente para registros inequívocos. Registrar procedencia; no inventar historia. Los conflictos requieren resolución explícita.
4. Migrar consumidores a la fuente canónica; mantener compatibilidad de API durante la transición.
5. Activar restricciones definitivas solo después de verificar datos. Si existen conflictos sin resolver, bloquear la fase de endurecimiento.
6. Probar instalación limpia y actualización desde la versión anterior con fixtures sintéticos. Verificar conteos, FK, índices, restricciones y equivalencia del esquema. Documentar restauración y estrategia de rollback/forward fix. Nunca ejecutar `prisma migrate reset` sobre una base no desechable ni `db push` como sustituto de migraciones.

## 8. API, permisos y frontend (R2)

Conservar rutas actuales de cargos/designaciones/períodos y contratos compatibles; documentar cambios necesarios en DTO y OpenAPI si existe. Incorporar fecha de corte y consulta histórica, rectificación auditada y cálculo temporal de horas. Validar UUID, fechas, intervalos, institución, permisos y pertenencia de objetos en servidor. Usar errores 400/403/404/409 según contrato existente. Evitar exponer datos personales en logs.

Adaptar formularios de designaciones y períodos: historial visible, fecha de corte, advertencia de horas, motivo obligatorio de rectificación y errores comprensibles. No permitir borrado destructivo desde UI o API. No ampliar privilegios existentes; validar roles efectivos y aislamiento institucional.

## 9. Pruebas obligatorias (R3)

| ID | Escenario | Resultado esperado |
|---|---|---|
| T01 | Alta/baja/reingreso | Historia completa y consultas correctas |
| T02 | Baja anterior a alta | Rechazo API y BD |
| T03 | Períodos solapados de misma designación | Rechazo incluso con concurrencia |
| T04 | Períodos contiguos no solapados | Aceptados |
| T05 | Rectificación y eliminación | Auditoría preservada; borrado histórico rechazado |
| T06 | Carga concurrente 20+12 y 20+13 | Política configurable aplicada |
| T07 | Cargas no concurrentes y futuras | Totales temporales correctos |
| T08 | Dos altas simultáneas | Sin evasión del control ni escrituras parciales |
| T09 | Excepción de carga | Solo rol autorizado, motivo y vigencia |
| T10 | Consulta histórica tras baja | Mismos hechos históricos |
| T11 | Cambio de plan y comisión | Vínculos históricos conservados |
| T12 | Constancia emitida y cambio posterior | Snapshot original intacto |
| T13 | Acceso de otra institución | Rechazado sin filtración |
| T14 | Migración limpia y actualización | Sin pérdida ni referencias huérfanas |
| T15 | Backfill repetido y conflictos | Sin duplicados; conflictos reportados |
| T16 | Regresión licencias/asistencia/importación | Contratos preservados; fallos preexistentes identificados |

Ejecutar unitarias, integración PostgreSQL real, E2E aplicables, `prisma validate`, builds y comprobación TypeScript de ambos proyectos. Incluir fechas límite, año bisiesto, períodos abiertos y zona America/Argentina/Buenos_Aires para presentación cuando corresponda. No afirmar cobertura o éxito sin resultados.

## 10. Fuera de alcance

No resolver integralmente H-003 a H-009 en este SPEC: franjas de asistencia, conciliación completa, feriados, cierres, validación IL e idempotencia global de importaciones pertenecen a etapas posteriores. Sí adaptar sus consumidores de vigencia para evitar regresiones. No configurar Vercel, Neon, Render, Netlify o Supabase todavía.

## 11. Entregables y puerta de salida

- Código local y migraciones nuevas, pruebas automatizadas y diagrama ER actualizado.
- `docs/SPEC-001_RESULTADO.md` con matriz H-001/H-002/H-010/H-012: estado (resuelto/parcial/bloqueado), evidencia archivo:línea, cambios, pruebas, comandos y resultados reales.
- Informe de conciliación de migración, decisiones de diseño, riesgos residuales, instrucciones de rollback y lista de archivos modificados.
- No cerrar SPEC-001 si hay P1 pendientes, pruebas PostgreSQL sin ejecutar, migración no verificada o regresiones nuevas. Las reglas institucionales no confirmadas deben quedar explícitamente pendientes; separar preparación técnica de autorización institucional.

## 12. Instrucción final a Codex

Ejecutar R0 primero y luego R1–R3 en orden. Antes de una decisión irreversible o una interpretación institucional ambigua, detener esa parte y solicitar autorización; continuar tareas independientes seguras. No cambiar el stack ni introducir dependencias innecesarias. No hacer push ni desplegar. Entregar el informe final y esperar revisión antes de comenzar SPEC-002.
