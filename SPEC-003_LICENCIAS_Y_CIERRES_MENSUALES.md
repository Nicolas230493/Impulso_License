# SPEC-003 — Licencias y cierres mensuales

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026 | **Prioridad:** P1  
**Dependencia:** SPEC-001/001B y SPEC-002 aceptadas técnicamente.  
**Cobertura:** H-007; RF-07, RF-08, RF-09, RF-10 y regresiones H-001/H-006.  
**Stack:** NestJS 11, Prisma 6, PostgreSQL 16, React 19, Node 22; confirmar versiones.

## 1. Objetivo y R0

Consolidar el ciclo completo de licencias y decisiones, reglas y saldos coherentes, conciliación con asistencia y cierre/reapertura mensual auditado. La auditoría observó circuitos avanzados pero falta de cierre explícito; no reinventar el nomenclador ni las solicitudes existentes.

Leer informes previos, esquema, migraciones, servicios Solicitudes, Autorizaciones, Nomenclador, Reemplazos, Asistencias, Secretaría/Documentos, Notificaciones y tareas Cron. Inventariar modelos, estados y todos los escritores; detectar operaciones que cambian períodos anteriores. Ejecutar baseline.

Solo cambios locales y pruebas sintéticas PostgreSQL 16 aislado conforme DB-008. No bases reales, push, despliegue ni modificación de migraciones históricas. Nuevas migraciones compatibles, preflight, upgrade/instalación limpia, preservación de snapshots, backup/recuperación ensayada. No asumir normativa institucional ni hacer cambios irreversibles sin autorización. No avanzar si SPEC-002 no está aceptada.

## 2. LIC-001 — Nomenclador y cálculo versionado

Reutilizar RegimenLicencia, TipoLicencia, MotivoLicencia, VarianteLicencia, reglas y artículos existentes. Determinar fuente normativa y fecha/vigencia de cada versión; una licencia debe referir a la regla evaluada, no quedar reinterpretada por edición futura. Catálogo diferenciado por régimen, código, artículo, requisitos, incidencia, unidad, cómputo, cupo, autoridad y formalidades de informe cuando se acrediten.

- No inventar límites, artículos, equivalencias ni reglas Ley 647. Documentar política confirmada vs configurable vs pendiente. No activar reglas sin aprobación; conservar versiones anteriores.
- Cálculo inclusivo de días civiles y reglas hábiles con calendario de SPEC-002; soportar rangos que cruzan meses/años, licencias de duración parcial si está previsto y tramos de DB-005.
- Separar período solicitado, autorizado, reconocimiento médico y concesión institucional. Validar fechas y elegibilidad; extensiones, interrupciones, reencuadre y reincorporación conservan historia.
- Determinar consumo de saldo según agente/designación, período y unidad definidos por régimen. Una solicitud segmentada no consume por cada tramo salvo regla explícita. No imputar ausencias o sanciones como licencia automáticamente.
- Simulación libre de efectos; devolver desglose y regla aplicada. Verificar que discrepancias de datos históricos bloqueen decisiones definitivas afectadas.

## 3. LIC-002 — Flujo de autorización robusto

Mapear estados y transiciones reales (borrador, presentada, revisión, observada, autorizada, rechazada, anulada u otros); conservar compatibilidad de API. Definir matriz de transición con precondiciones, roles, pasos, versión y efectos. Reutilizar Autorizacion/CircuitoAutorizacion, no crear circuitos paralelos.

- Autoridad según ámbito, rol y nivel del circuito, con separación de solicitante/decisor según regla validada. Secretaría puede actuar por agente con trazabilidad y autorización. No autoaprobar por permisos de lectura.
- Verificar documentos y datos obligatorios al presentar/aprobar según estado y regla. Certificados privados y accesos trazables.
- Prevenir licencias incompatibles superpuestas por designación; permitir simultáneas distintas o compatibles según catálogo confirmado. No considerar dos solicitudes pendientes como ambas definitivamente válidas.
- Aprobar, anular, rectificar e interrumpir mediante transacciones que incluyan cambios de estado, afectaciones, saldo y auditoría. Si se notifican efectos externos, outbox o mecanismo equivalente idempotente tras commit, no dentro de transacción. Proteger retries y dobles clics con clave y versión.
- Repensar concurrencia entre aprobaciones, cambios de vigencia, registro asistencia y cierre. Establecer orden de bloqueos por institución/mes y agente/designación, documentarlo y usarlo en todos los escritores; reintentos acotados ante serialización.
- Saldos: si modelo existente no conserva movimientos, incorporar ledger conceptual MovimientoSaldoLicencia, con clave de operación, signo/unidad, regla, referencia y reversión compensatoria. No borrar consumos históricos ni permitir saldo negativo cuando regla lo prohíbe. Diferenciar reservado/consumido/devuelto si dominio los necesita.
- Reemplazos y cobertura solo por obligaciones elegibles; no crear reemplazo duplicado ni cancelar uno válido sin revisión.

## 4. CIE-001 — Cierre mensual como invariante transversal

Diseñar o reutilizar CierreMensual con ámbito institucional y alcance de sede/planilla si se confirma, año/mes (clave única), estado, revisión, actor, fecha, motivo, resumen y referencias de versiones emitidas. Validar dimensión para impedir dos cierres efectivos incompatibles. Cierre es fuente única de protección del período, no atributo de un PDF.

Estados propuestos ABIERTO, EN_CIERRE (si se necesita), CERRADO, REABIERTO. Mantener eventos inmutables de transición (CierreEvento o ReaperturaMensual). Un mes aún no materializado debe tener política explícita de apertura y guard; no usar ausencia de fila para eludir bloqueo. Fecha civil y mes local. No usar año como tabla.

### Preflight de cierre

Mostrar obligaciones esperadas/registradas, pendientes, conflictos, licencias no resueltas, incidencias de datos, discrepancias de totales y documentos pendientes. Diferenciar bloqueantes de advertencias mediante reglas aprobadas. No cerrar silenciosamente con ausencia de datos. Exigir resolución o excepción autorizada documentada solo donde se permita; no inventar excepciones normativas. Cierre transaccional con verificación final de versión; si falla snapshot o auditoría, revertir.

### Guard de escritura

Centralizar comprobación de todos los meses afectados por altas/bajas retroactivas, edición de horarios/calendario, escrituras de asistencia, justificaciones, licencias, nomenclador aplicable, importaciones y compensaciones. Si cambio atraviesa meses, bloquear la operación ordinaria si cualquiera está cerrado y el cambio afecta datos consolidados. No bloquear por error cambios exclusivamente futuros. Las consultas históricas y nuevos documentos derivados de snapshots cerrados se permiten según permisos.

Resolver concurrencia: cierre y escritor usan los mismos bloqueos/versión de período, adquiridos en orden estable. Impedir TOCTOU; no depender solo de frontend. Para mutaciones fuera del API, limitar cuenta de aplicación y validar invariantes cuando sea técnicamente posible en BD. No tocar documentos emitidos.

## 5. CIE-002 — Reapertura y revisiones

Reapertura por responsable autorizado con motivo, alcance, fecha, versión esperada e instrumento si procede. Conservar actor, cierre de referencia, contenido anterior, motivo y diferencias. No permitir DELETE del cierre ni cambiar CERRADO→ABIERTO desde endpoint genérico. Una reapertura habilita solo operaciones autorizadas y no invalida automáticamente documentos originales.

Al recerrar: nueva revisión del período, reconciliar diferencias, mantener anteriores consultables, marcar documentos para rectificación conforme a SPEC-004. Registrar qué licencias/obligaciones cambiaron. Usar avisos de estados claros; nunca declarar una revisión nueva como el documento originalmente firmado. Una reapertura simultánea con cierre debe resolver una única transición.

## 6. CIE-003 — Consolidación y reportes internos

Usar solapes temporales de DB-005, obligaciones y calendario de SPEC-002; separar mes de inicio (criterio IL) de días afectados en cada mes (asistencia). La licencia del 28/03 al 03/04 es una solicitud y 7 días corridos: 4 en marzo y 3 en abril en vista de incidencia civil; días hábiles y obligaciones reales podrán ser distintos. No duplicar total ni consumo.

Generar snapshot de resumen del cierre con identificadores de reglas y versiones de fuentes, conteos, fechas, unidades y actor; proteger integridad e historial. No incorporar diagnóstico médico innecesario. Mantener filtros/exportaciones internas, paginación y trazabilidad. La validación de plantillas oficiales y firmas corresponde a SPEC-004.

## 7. API y UI

Adaptar rutas existentes. Propuesta: GET solicitudes/:id/simulacion y conflictos; operaciones de transición con version; GET cierres?anio&mes&sede; POST cierres/preflight, /cerrar, /:id/reabrir y /:id/recerrar; GET historial y diferencias. Validar ámbito de objetos, estados, motivos y campos en servidor; aplicar contrato de errores vigente (400, 403/404, 409).

Pantallas: solicitud con cargos/tramos, simulación y revisión; bandeja de autorización; ficha de saldo y movimientos; tablero mensual por estado con detalle de bloqueantes; previsualización de cierre y diferencias; reapertura auditada. Mostrar qué datos permanecen pendientes; no habilitar acciones por simple acceso a ruta. Permisos específicos de cerrar/reabrir (no asumir que ADMIN tiene acceso clínico).

## 8. Migraciones y pruebas

No inferir que meses anteriores estaban cerrados por existir PDF o planilla. Preservar estado histórico desconocido; solo importar cierres acreditados con procedencia. Backfill de saldos únicamente desde movimientos demostrables, registrar diferencia pendiente. Probar transacciones y restricciones sobre BD real.

| ID | Escenario / criterio |
|---|---|
| L01 | Regla versionada: licencia anterior conserva valoración. |
| L02 | Rango hábil y corrido, feriado extendido: desglose correcto. |
| L03 | Licencia multid­esignación y tramos: consumo no duplicado. |
| L04 | Aprobación doble/simultánea: una decisión efectiva y saldo consistente. |
| L05 | Solapes incompatibles: rechazo; casos compatibles según configuración. |
| L06 | Rechazo/anulación/interrupción: reversión idempotente cuando corresponde. |
| L07 | Reencuadre o ampliación: auditoría y cálculo incremental correcto. |
| L08 | Documento requerido faltante o dato histórico ambiguo: no aprobación final. |
| L09 | Usuario sin permiso o institución ajena: rechazo. |
| L10 | Simulación no escribe datos ni notificaciones. |
| C01 | Preflight con faltas/conflictos: bloqueo explícito. |
| C02 | Cierre válido: snapshot inmutable y trazabilidad. |
| C03 | Escribir asistencia/licencia/importación en mes cerrado: rechazo. |
| C04 | Licencia cruza meses con uno cerrado: no mutación parcial. |
| C05 | Cierre simultáneo a escritura: una serialización coherente. |
| C06 | Reapertura no autorizada: rechazo; válida con motivo y versión. |
| C07 | Recierre: nueva revisión, originales no modificados. |
| C08 | Corte entre meses no duplica saldo ni confunde criterio IL. |
| C09 | Interrupción tras cierre: revisión/reapertura, no cambio silencioso. |
| C10 | Upgrade con meses históricos desconocidos: sin cierre ficticio. |
| C11 | Error al generar snapshot/outbox: rollback o reintento seguro. |
| C12 | Cambios futuros no afectan cierre anterior. |

## 9. Entregables y salida

docs/SPEC-003_RESULTADO.md: matriz LIC-001..002/CIE-001..003 y H-007, diagrama ER, máquina de estados, catálogo de bloqueos y escrituras protegidas, scripts/migraciones, criterios no confirmados, pruebas y ruta:línea, restauración y riesgos. Ejecutar unitarias, integración PostgreSQL, concurrencia real, E2E existentes y nuevas, builds y Prisma validate. Mantener abierta si hay P1, protección de cierre incompleta o tests bloqueados. Cierre técnico no equivale a aceptación normativa. Detenerse antes de SPEC-004.
