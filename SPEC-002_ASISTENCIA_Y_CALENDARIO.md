# SPEC-002 — Asistencia y calendario institucional

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026 | **Prioridad:** P1  
**Dependencia:** SPEC-001 y SPEC-001B aceptadas (cierre técnico comprobado).  
**Auditoría:** H-003, H-004, H-005, H-006, H-011; RF-06, RF-07, RF-10.  
**Stack:** NestJS 11, Prisma 6, PostgreSQL 16, React 19, Node 22 (verificar versiones reales).

## 1. Objetivo

Registrar asistencia por obligación efectiva, no solamente por agente o designación y día. Reconstruir la asistencia histórica con las vigencias laborales, conciliar licencias, horarios y calendario, y producir totales consistentes para Secretaría. La granularidad definitiva y las fórmulas de incidencia dependen de decisiones institucionales.

La auditoría encontró una unicidad histórica de Asistencia por designacionId/fecha, escritura mediante upsert sin suficiente conciliación, filtros por estado activo actual y tratamiento incompleto de feriados extendidos. Revisar el código posterior a SPEC-001B; las rutas y hallazgos del informe son referencias históricas, no pruebas de su estado actual.

## 2. Restricciones y fase R0

- Leer informes AUD-001, SPEC-001 y SPEC-001B, esquema Prisma, migraciones y pruebas; verificar la puerta de salida anterior y estado Git. No avanzar ante riesgos P1 abiertos de integridad. No sobrescribir cambios ajenos.
- Trabajar localmente y con PostgreSQL 16 desechable, datos y credenciales sintéticos, destino de prueba validado y exclusión de secretos según DB-008. Ninguna base real, push, despliegue o nueva infraestructura cloud.
- No modificar migraciones aplicadas. Añadir migraciones compatibles, probar instalación limpia y upgrade con fixtures; preservar historia, IDs, registros pendientes y mecanismos de rectificación.
- Inventariar Asistencia, Novedad, Horario, Feriado, PeriodoDesignacion, SolicitudLicencia, Reemplazo, Cobertura, servicios de asistencia/solicitudes/documentos y contratos frontend. Identificar cada lector y escritor. Registrar métricas y suites de línea base.

## 3. ASI-001 — Obligación horaria efectiva

Introducir o adaptar una entidad conceptual ObligacionHoraria con identidad estable: institución/sede, designación, período/revisión laboral, fecha civil, referencia a horario vigente, inicio y fin de franja, unidad de carga, estado y procedencia. Reutilizar Horario y sus versiones; no duplicar fuentes editables. Si se materializan obligaciones, asegurar generación determinista, idempotente y transaccional, sin inventar horas históricas.

- Horarios recurrentes con vigencia y excepciones; múltiples franjas por fecha, comisiones y turnos. Permitir una designación con dos franjas independientes.
- Jornada administrativa sin materia: obligación de cargo, no asignación ficticia de horas cátedra. Actividades no lectivas y tareas especiales deben poder distinguirse.
- Diferenciar minutos reloj, horas cátedra, días y cantidad de obligaciones. No convertir automáticamente entre unidades; parametrizar equivalencia y cómputo según institución.
- Verificar pertenencia institucional y vigencia en la fecha. No usar activa actual para reconstruir pasado. Revisar solapamientos compatibles/incompatibles y turnos que cruzan medianoche.
- No generar obligaciones retroactivas de horario desconocido. Marcar pendiente de acreditación y conservar la precisión que permita la fuente. Para día sin clases, diferenciar feriado/asueto/receso, jornada no programada y cancelación.
- Si cambia un horario tras registrarse asistencia, no sobrescribir referencias históricas; usar revisión auditable y nuevas obligaciones cuando corresponda. Feriados o cambios retroactivos generan casos de conciliación.

## 4. ASI-002 — Registro y rectificación

Asistencia debe vincularse a una obligación identificable (o a registro legado con granularidad explícita). Un estado efectivo por obligación y versión; conservar transiciones y campos anterior/nuevo, usuario, momento, causal y evidencias. Usar clave única e integridad SQL para impedir duplicados.

Estados de referencia: PENDIENTE_DE_REGISTRO, PRESENTE, AUSENTE, LICENCIA, NO_APLICA; modelar tardanza y retiro anticipado como novedades con duración, cuando exista información, y justificación como decisión, no como presencia. Mapear enums actuales antes de modificarlos. Ausencia de registro no significa ausencia confirmada.

- Registro desde Secretaría por fecha/sede/designación/franja. Validar vigencia, alcance, fechas futuras, duración dentro de obligación y permisos.
- Lotes: detectar IDs repetidos antes de escribir; modo atómico por defecto. Si se admite modo parcial, aprobación explícita, recibo por fila y reintentos idempotentes. Evitar upsert que reemplace decisiones sin control de versión.
- Rectificaciones exigen motivo y permiso; historial previo intacto. Usar versión esperada o bloqueo; una edición simultánea incompatible devuelve conflicto.
- Integrar regla de cierre: en esta etapa definir punto único de verificación de escritura para consumir CierreMensual en SPEC-003. Si aún no existe cierre, no simular que protege meses.
- Mantener registro original de importaciones mensuales sin fabricar faltas diarias. Compatibilidad de API antigua solo si una única obligación inequívoca; para varias franjas solicitar identificador explícito.

## 5. ASI-003 — Calendario unificado (H-006)

Servicio único que consulta intervalos inclusivos de Feriado/DiaCalendario según institución y sede. Separar día hábil administrativo, día lectivo, obligación programada y régimen de licencia. Feriado general, asueto, receso, paro, jornada institucional y excepción no son sinónimos.

- Seleccionar intervalos por solape (inicio <= finConsulta y fin >= inicioConsulta), no solo por fecha inicial. Recortar a la ventana y deduplicar fechas superpuestas.
- Configurar alcance y precedencia de calendarios y excepciones; si son contradictorios, mostrar conflicto en vez de adivinar. Versionar cambios con actor y vigencia; fechas civiles DATE, calendario local institucional.
- Reutilizar en solicitudes, simulación de días, asistencia y documentos. Para licencia de días corridos no descontar feriados salvo regla acreditada; para hábiles aplicar régimen autorizado y devolver desglose. Proteger saldos y licencias aprobadas ante cambios retroactivos.
- Ejemplo sintético: asueto lunes–miércoles y consulta martes–jueves; dos días excluidos si el régimen es hábil y no hay otra excepción. No duplicar exclusión por feriados superpuestos.

## 6. ASI-004 — Conciliación asistencia/licencias

Consumir los tramos internos de DB-005 y revisiones de períodos laborales. Resolver si la obligación cae en licencia autorizada y alcanza su designación; una licencia pendiente no equivale a autorización. No extender afectación a materias no seleccionadas.

- Definir matriz de compatibilidad: presencia vs licencia aprobada, ausencia justificada, paro, tareas especiales, cobertura, feriado. Casos ambiguos se presentan como conflicto de revisión, no se destruye el registro original.
- Diferenciar hecho observado y clasificación administrativa derivada. Cuando se aprueba, anula, rectifica o interrumpe licencia, recalcular proyecciones idempotentes; registrar conflicto con hechos previos y no cambiar datos aprobados sin decisión autorizada.
- Reemplazo/cobertura: no confundir asistencia del suplente con la del titular. Conservar vínculos y vigencia.
- Transacciones y bloqueo de la misma obligación/ámbito entre escritores de licencia y asistencia; evitar que operaciones simultáneas eludan la conciliación.

## 7. ASI-005 — Consultas y totales históricos

Consultar día, semana, mes, agente, sede, carrera, cargo y designación con mismo servicio de vigencia y calendario. Baja posterior no altera consultas previas. Desglosar programadas, registradas, presentes, ausentes, justificadas, horas/minutos, pendientes y conflictos; no sumar magnitudes diferentes. Totales no deben contar dos veces una obligación con novedad y licencia.

La planilla modelo contiene calendario escolar, asistencia, inasistencias, tardanzas, retiros, licencias que no inciden, instrumento, paros, asuetos y feriados. Conservar columnas necesarias, con términos CL/OC/J/I/D/H pendientes de glosario confirmado. No afirmar equivalencia de horas semanales × 4 con días efectivos; validar fórmula institucional. Mostrar denominador de ausentismo y cobertura de datos; sin denominador no informar 0% por defecto.

## 8. API y frontend

Mantener prefijo y guards existentes. Contratos orientativos, adaptar a rutas actuales:
- GET asistencias/obligaciones?desde&hasta&sedeId: jornada/franjas y estado.
- POST asistencias/lote: obligación, estado, observación, versión esperada, clave idempotente.
- POST asistencias/:id/rectificar: causal y versión.
- GET asistencias/resumen y conflictos: filtros, total, paginación.
- GET/POST/PATCH calendario: rangos, ámbito y auditoría.

Pantallas: grilla diaria por franja, filtros y navegación histórica; carga masiva con previsualización; detalle de conflicto; calendario mensual con rangos y vista previa de impacto; resumen mensual. Proteger acceso a datos de otros agentes e instituciones. Reportar errores de campo y evitar interfaces que supongan licencia aprobada por acción local.

## 9. Migración y pruebas

Migrar registro diario legado a obligación única solo si comprobable. Si varias alternativas o horario ausente, conservar registro de origen y crear incidencia DB-006; no duplicar asistencia en cada franja. Eliminar unicidad antigua únicamente tras validar compatibilidad y nueva restricción. Probar fixtures de registros ambiguos, reconversión y rollback/forward-fix.

| ID | Prueba y resultado exigido |
|---|---|
| A01 | Dos franjas misma designación/fecha: presente y ausente independientes. |
| A02 | Registro simultáneo duplicado: uno efectivo, conflicto controlado. |
| A03 | Baja en abril: jornada de marzo sigue reconstruible. |
| A04 | Fecha fuera de vigencia/futura: rechazo según política. |
| A05 | Licencia parcial solo afecta designaciones seleccionadas. |
| A06 | Presente vs licencia aprobada: conflicto, hechos intactos. |
| A07 | Anulación/rectificación: reclasifica sin duplicar ni borrar historia. |
| A08 | Asueto de tres días, rango iniciado antes de consulta: exclusión de todos los días solapados. |
| A09 | Feriados solapados: deduplicación y alcance sede. |
| A10 | Días corridos y hábiles: resultados coherentes entre servicios. |
| A11 | Pendiente, ausente y día no programado diferenciados. |
| A12 | Tardanza y retiro: duración válida, no doble conteo. |
| A13 | Registro legado ambiguo: no imputar franjas ficticias. |
| A14 | Lote con duplicados o error: atomicidad; reintento seguro. |
| A15 | Cambios simultáneos de licencia/asistencia: sin inconsistencia silenciosa. |
| A16 | Totales mensuales y consulta diaria reconciliados. |
| A17 | Acceso a institución ajena: rechazo. |
| A18 | Upgrade desde SPEC-001B y restauración: IDs, historia y reglas intactos. |
| A19 | Cambio retroactivo de horario/calendario: alerta y rectificación, no sobrescritura. |
| A20 | Reemplazo: asistencia personal independiente. |

## 10. Puerta de salida

Ejecutar unitarias, integración PostgreSQL real, E2E Smoke/Secretaría/Ley 647/Seguridad y nuevos escenarios, builds, Prisma validate, migraciones limpia/upgrade. Entregar docs/SPEC-002_RESULTADO.md con matriz ASI-001..005/H-003..006/H-011, pruebas y comandos, ER, rutas, archivos, conciliación y limitaciones. Marcar fórmulas institucionales pendientes explícitamente; no emitir resultados oficiales si falta confirmación. No cerrar con P1 técnicos, regresiones o pruebas obligatorias bloqueadas. Detenerse antes de SPEC-003 y esperar revisión.
