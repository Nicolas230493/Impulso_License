# SPEC-005B — Cierre de integración frontend-backend de importaciones

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 20/12/2026  
**Prioridad:** P1 bloqueante para pruebas funcionales de importación.  
**Antecedentes:** AUD-001, SPEC-001/001B, 002, 003, 004 y SPEC-005 (IMP-001..005).  
**Cobertura:** H-009, RF-14 y regresiones de integridad, cierre y seguridad.  
**Stack de referencia:** Node 22, React 19/TypeScript, NestJS 11, Prisma 6, PostgreSQL 16.

## 1. Diagnóstico y objetivo

Informe comunicado por Codex el 20/12/2026: SPEC-005 incompleta; backend funcional, frontend no integrado correctamente. En Secretaria.tsx, línea 243 del código auditado, el botón «Aplicar importación» no envía los campos obligatorios clave y planHuella; la API rechaza con HTTP 400. La línea y el contrato deben comprobarse en la revisión actual; no asumir que sean los únicos problemas.

Baseline comunicado para las SPEC-001..005: 481/481 pruebas unitarias, 256/256 verificaciones E2E, builds aprobados, 19 migraciones aplicadas y actualización/restauración de la base desechable. La cobertura reportada no detectó el flujo real de la UI.

Corregir el contrato de extremo a extremo, mantener las garantías de idempotencia y aprobación de un plan exacto, completar las pantallas de conciliación/aplicación/compensación que falten y verificar el flujo desde navegador hasta PostgreSQL.

**No resolver el HTTP 400 haciendo opcionales clave y planHuella, ni desactivando validadores, deduplicación, autorización, guard de cierre o transacciones.**

## 2. Alcance y precauciones

- Autoriza a Codex cambios locales al ejecutar esta SPEC por orden del propietario, no despliegues, push, bases reales, carga de expedientes reales, servicios cloud o lectura de .env real.
- DB-008 obligatorio: copiar solo archivos necesarios, credenciales y fixtures sintéticos, PostgreSQL 16 desechable y guard de destino antes de comandos que muten datos. Node 22.
- Reutilizar importador, DTO, cliente API, staging, incidencias DB-006, snapshots, control de cierre y servicio de compensación existentes. Evitar tablas/endpoints duplicados y cambios en otras pantallas innecesarios.
- Ejecutar preferentemente antes de SPEC-004B si no hay dependencias nuevas. La acreditación documental pendiente no impide reparar el flujo con fixtures, pero no permite importar datos reales ni emitir documentos oficiales.
- No modificar migraciones aplicadas; migración nueva solo si la auditoría revela una brecha persistente.

## 3. R0 — Reproducción y contrato efectivo

1. Registrar commit, rama, estado Git, versiones, docs/SPEC-005_RESULTADO.md y estado de entregables anteriores. Revisar cambios locales sin sobrescribirlos.
2. Localizar Secretaria.tsx y todas las acciones importación/compensación, hooks, services/api.ts, tipos TS, rutas, DTO de NestJS, controlador, guards, importacion.service.ts, prisma schema y pruebas. Confirmar prefijo, método, cuerpo, headers, respuesta, estados y códigos de error reales.
3. Trazar origen de planHuella: quién calcula, en qué endpoint se devuelve, qué datos vincula, cuánto dura y cuándo invalida. Trazar semántica real de clave: quién genera, alcance, formato, persistencia, reintento, unicidad y respuesta ante colisión.
4. Reproducir HTTP 400 desde navegador con archivo sintético en entorno aislado. Registrar petición redactada (solo nombres de campos, método y ruta, no tokens o datos), respuesta, causa y estado BD; comprobar que no hubo efectos parciales.
5. Ejecutar prueba API directa válida como control y comparar. Revisar todos los consumidores de aplicar, compensar y reintentar, no solo un botón. Identificar si otras APIs también requieren clave/huella.
6. Agregar una prueba de regresión que falle con el frontend actual antes de corregirlo. No sustituir navegador real por mocks como única evidencia.
7. Elaborar tabla contrato actual y objetivo con ruta:línea y justificación. Si el backend no implementa alguna garantía requerida por SPEC-005, corregirla sin degradar las existentes.

## 4. IMP-006 — Contrato tipado y validación

El frontend debe enviar los campos obligatorios exactos definidos por DTO. Este ejemplo es conceptual, no una ruta o formato garantizados:

```ts
type AplicarImportacionInput = {
  clave: string;
  planHuella: string;
  // Otros campos obligatorios según el DTO real.
};
```

```json
{
  "clave": "<identificador-de-operacion-valido-segun-DTO>",
  "planHuella": "<huella-devuelta-por-el-backend>"
}
```

Mantener clave y planHuella con los nombres exactos existentes. No calcular huella en cliente ni usar el hash del archivo como sustituto; no confundir huella del plan con hash de bytes original. Recibir y conservar la huella devuelta por la validación del backend, vinculada al lote, versión y selección aprobada. Si el endpoint actual no devuelve huella de forma usable, corregir el contrato compatible y añadir tests.

Centralizar funciones API de preview/validar/aprobar/aplicar/estado/compensación, contratos TS y manejo de errores. Reutilizar tipos generados/OpenAPI si disponibles; no duplicar definiciones incompatibles. Validar respuesta de forma defensiva; si falta clave requerida por protocolo o planHuella, mostrar error y deshabilitar aplicar. Evitar any, casts a ciegas, valores vacíos o placeholders.

La validación de servidor conserva required, tipo/formato, longitud según contrato, autorización, objeto/institución, viabilidad del plan y guard de cierre. La huella es prueba de integridad del plan, no credencial ni reemplazo de autorización.

## 5. IMP-007 — Máquina de estados y persistencia de la operación de UI

Adaptar estados existentes sin duplicar máquina de backend. Estados conceptuales:

```mermaid
stateDiagram-v2
  [*] --> SinLote
  SinLote --> Validando: cargar/seleccionar
  Validando --> EnRevision: conflictos
  Validando --> Listo: plan válido
  EnRevision --> Validando: resolver y revalidar
  Listo --> Aplicando: confirmar con clave y huella
  Aplicando --> Aplicado: recibo confirmado
  Aplicando --> Parcial: solo si modo autorizado
  Aplicando --> ResultadoIncierto: timeout/desconexión
  Aplicando --> Revalidar: plan obsoleto
  Aplicando --> Error: rechazo definitivo
  ResultadoIncierto --> Aplicado: consultar/reintentar misma operación
  ResultadoIncierto --> Parcial: recibo parcial confirmado
  ResultadoIncierto --> Error: fracaso confirmado
  Revalidar --> Validando
  Error --> Validando: corregir y revalidar
  Listo --> Validando: cambio de lote/mapping/selección
```

- Vincular estado de UI a lote ID, revisión del plan, huella y alcance. Evitar que una respuesta antigua de preview sobreescriba la de un lote nuevo; cancelar/ignorar respuestas obsoletas.
- Solo habilitar «Aplicar importación» si existe plan vigente, huella, aprobación y permiso según política; mostrar advertencias y conteos de altas/cambios/conflictos. Bloquear doble clic y mostrar estado/progreso. Un botón deshabilitado no sustituye permiso en backend.
- Invalidar plan y confirmación si cambia archivo, tipo/mapeo, sede, selección, resolución de conflicto o revisión de origen. No actualizar huella silenciosamente y aplicar sin consentimiento del operador.
- Separar modal de confirmación, petición pendiente, resultado incierto, error definitivo y éxito confirmado. Nunca mostrar «Aplicado» por estado local sin recibo del servidor.
- Restaurar estado consultando backend por lote/operación tras recarga y navegación; no persistir expedientes, tokens ni datos sensibles en localStorage. Si se guarda metadata mínima de recovery, evaluar alcance/expiración y evitar acceso cruzado al cambiar usuario. El mecanismo preferido es la identidad persistida y autorizada en servidor.
- Mostrar resultado real: cambios aplicados, omitidos, fallidos, pendientes, tipo de operación y correlación. Importación parcial nunca se presenta como total ni se reejecuta sin protocolo.

## 6. IMP-008 — Idempotencia y huella de plan

### 6.1 Clave de operación
Seguir el mecanismo efectivo del backend. Si el cliente debe generar la clave, generarla al confirmar un intento lógico con función segura disponible y formato aceptado por DTO (por ejemplo UUID si contrato lo permite). Si la emite backend, usarla exactamente. Mantener misma clave para reintentos de la misma intención y huella; no regenerar por clic, render, timeout o refresh automático.

Una nueva intención explícitamente confirmada sobre un nuevo plan puede tener nueva clave; no crear otra a causa de resultado incierto. Guardar clave vinculada a operación, usuario/ámbito, lote, tipo de acción y plan/versión en la entidad de idempotencia existente. No ejecutar dos veces efectos por clave diferente si el mismo plan/lote ya se aplicó; la deduplicación de negocio de SPEC-005 sigue vigente.

Backend: misma clave + mismo alcance + mismo plan devuelve estado/recibo original o estado en curso; misma clave con contenido/huella distinta produce conflicto controlado (preferir HTTP 409 según contrato). No devolver recibos ajenos ni revelar existencia por clave adivinada. Asegurar restricción/lock y transacción; un retry tras commit y pérdida de respuesta debe recuperar resultado sin duplicación. Evitar registrar éxito antes de commit.

### 6.2 Huella del plan
Validar cálculo canónico del servidor: representar lote, mapeo/selección, elementos y operaciones planificadas, versiones de registros e insumos relevantes, y contexto de cierres/ámbito conforme contrato. Mantener orden determinista y algoritmo existente cuando sea correcto. No incluir datos sensibles en logs ni tratar hash como autenticación.

Al aplicar, verificar huella contra plan persistido/autorizado y estado de dominio actual; hacer preflight bajo garantías transaccionales/locks coherentes con SPEC-003 y 005, para evitar cambios entre validación y commit. Un plan con huella correcta puede estar obsoleto por cambio de vigencia, cierre, catálogo o un operador. Devolver error estructurado y exigir revalidación; no aplicar una versión diferente en silencio. Si plan ya se aplicó con éxito y el cliente repite la misma operación, devolver recibo original después de revalidar permisos, no recalcular y repetir efectos.

## 7. IMP-009 — Errores, confirmación y conciliación desde UI

Ajustar códigos al contrato real sin perder semántica; no convertir errores en 200.

| Resultado | Comportamiento esperado |
|---|---|
| 400 (DTO inválido/campo faltante) | Mensaje comprensible, revisar campos; sin reintento automático |
| 401 (sesión vencida) | Flujo auth existente; recuperar estado seguro tras autenticar, no aplicar automáticamente |
| 403/404 (acceso/objeto no permitido) | Bloquear acción sin revelar entidad ajena |
| 409 (huella/versión obsoleta o conflicto de idempotencia) | Mostrar conflicto y exigir revalidación/confirmación; si es operación en curso consultar estado |
| 413/415 o error de formato | Mostrar límite/formato real; no iniciar aplicación |
| 422 u otro error de negocio según API | Fila, categoría y causa, conciliación; no omitir fila automáticamente |
| 429 | Respetar Retry-After si existe y política acotada; conservar clave y no eludir rate limiter |
| 5xx/timeout/desconexión | Si puede haber commit: resultado incierto, consultar estado o reintentar misma clave/huella |
| Confirmación de aplicación parcial | Recibo y pendientes por fila; reintento autorizado solo según protocolo |
| Confirmación de éxito | Actualizar historial/listados, conservar recibo, evitar nueva aplicación del mismo lote |

Errores deben incluir código de dominio y correlación, sin stack, DNI, certificados, valores originales sensibles ni secretos. Mostrar detalles por fila solo a usuario autorizado. Si no hay endpoint de consulta de operación y no se puede distinguir timeout antes/después de commit, añadir mecanismo de consulta autorizado o recuperación idempotente usando el actual.

Verificar integración de pantalla: carga segura, mapping, preview, errores y conflictos DB-006, revalidación tras conciliación, aprobación, aplicación, historial, diferencias y exportación. No ampliar permisos para que un usuario de lectura pueda aplicar o compensar. Usar fixtures para toda demostración.

## 8. IMP-010 — Compensación y protección de datos

Verificar si frontend y backend existentes soportan preview de compensación, dependencias, huella/versión y clave. Integrar acciones completas donde falten sin copiar contrato de aplicar incorrectamente. Presentar qué se revertirá, qué se bloqueará por modificaciones posteriores, meses cerrados o documentos emitidos. Motivo obligatorio según reglas. Confirmación separada de la aplicación.

Compensación usa su propia identidad idempotente, mismo guard temporal y permisos. No eliminar físicamente agentes/períodos/documentos utilizados, no sobrescribir cambios ajenos ni alterar snapshots o saldos sin movimiento compensatorio autorizado. Conservar recibos y trazabilidad; reintentar devuelve mismo resultado. Los casos que no pueden revertirse requieren conciliación, no fuerza bruta ni bypass mediante SQL.

Backend y UI deben diferenciar alta nueva, update, no-op, parcial, conflicto y compensado. Toda escritura sigue servicios canónicos de designación, control horas, licencias, asistencia, cierres y auditoría.

## 9. Migraciones — solo si se demuestra necesidad

**Resultado esperado inicialmente:** corrección de código y pruebas, sin migración de BD, dado que el backend reportado ya exige clave y planHuella. Comprobar la implementación: ¿persiste clave/huella, scope, estado y recibo? ¿hay unicidad, vínculo plan-versión, transacción y consulta de resultado? ¿cada registro fuente conserva operaciones y revisiones?

Si faltan garantías, justificar una nueva migración aditiva (adaptar modelos existentes, no duplicar entidades):
- Operación o registro de idempotencia con clave, institución, tipo de acción, lote, planHuella, versión, estado, recibo/resultado minimizado, timestamps y referencia a cambios; índices/clave única en ámbito definido por contrato.
- Restricciones referenciales, compatibilidad de versiones y control de operaciones efectivas por lote/plan; no depender únicamente de la clave del cliente.
- Preservar datos legacy y recibos existentes; no fabricar claves/huellas de operaciones ejecutadas ni etiquetar como aplicadas las que estén indeterminadas. Conciliar conflictos antes de endurecer restricciones.
- Ensayar instalación limpia, upgrade desde baseline de 19 migraciones (confirmar número), reintentos, concurrencia y restauración. Comparar conteos, efectos y snapshots. Prohibido db push en lugar de migraciones, editar migraciones aplicadas o reset sobre base no desechable.
- Si no hay migración, documentar «No requerida» con evidencia del schema/constraints y pruebas PostgreSQL que lo demuestran.

## 10. R3 — Pruebas obligatorias y cobertura real

Usar Node 22, PostgreSQL 16 aislado y frontend/backend reales. Reutilizar runner del proyecto; si no tiene navegador E2E, introducir Playwright u opción equivalente previa justificación, con instalación aprobada si faltan dependencias. Ningún mock de API sustituye el escenario browser→Nest→Prisma→PostgreSQL. Testear Chromium como mínimo y otros navegadores según soporte acordado. Evidencias redactadas, fixtures sintéticos, sesión y rate limiter reales.

| ID | Nivel | Escenario | Resultado requerido |
|---|---|---|---|
| I5B-01 | Browser | Reproducir botón defectuoso previo | 400 por campos faltantes, sin escrituras |
| I5B-02 | Browser | Cargar, validar, aprobar y aplicar | Payload correcto con clave y planHuella, recibo y BD verificables |
| I5B-03 | Unit/API | Falta clave o huella | DTO 400 y cero efectos |
| I5B-04 | UI | Preview no devuelve huella | Botón no habilitado, error visible |
| I5B-05 | Browser | Doble clic rápido | Una intención, una aplicación efectiva |
| I5B-06 | API/BD | Repetición exacta de clave/huella | Mismo recibo, sin duplicar filas/saldos |
| I5B-07 | API/BD | Misma clave con otra huella | Conflicto, sin efectos |
| I5B-08 | API/BD | Dos claves para mismo plan ya aplicado | Deduplicación de negocio, sin duplicación |
| I5B-09 | Browser | Timeout simulado tras commit | Resultado incierto y recuperación con misma clave |
| I5B-10 | Browser | Recarga/navegación tras timeout | Recuperar estado desde backend, sin aplicación nueva |
| I5B-11 | UI | Cambiar archivo/mapeo/selección | Huella/confirmación invalidada, nueva validación |
| I5B-12 | UI | Respuesta antigua de otro lote | No sobreescribe plan actual |
| I5B-13 | API/BD | Huella manipulada | Rechazo y cero efectos |
| I5B-14 | Browser/API | Cambio de datos entre preview y apply | Conflicto; exige revalidación y confirmar |
| I5B-15 | API/BD | Cierre concurrente al aplicar | Serialización coherente; no bypass ni parcial |
| I5B-16 | API/BD | Dos operadores aplican simultáneamente | Una aplicación efectiva, recibos/conflictos coherentes |
| I5B-17 | Browser | Incidencia de fechas/DNI no resuelta | Se concilia, no se inventan datos |
| I5B-18 | Browser | Resolver incidencia y revalidar | Nuevo plan explícito, aplicación válida |
| I5B-19 | API/BD | Fallo intermedio en modo atómico | Rollback total |
| I5B-20 | Browser | Modo parcial autorizado | Recibo por fila y estado parcial visible |
| I5B-21 | Browser | Sesión vencida/403 | Sin aplicación automática ni fuga |
| I5B-22 | API/BD | Operador de otra institución | No preview, apply, recibo o compensación ajenos |
| I5B-23 | Browser | 429/5xx/error de red | Feedback, retry seguro y clave conservada |
| I5B-24 | Browser | Compensación válida y repetición | Una compensación auditada |
| I5B-25 | API/BD | Compensación con modificación posterior/cierre | Conflicto documentado, originales intactos |
| I5B-26 | Browser | Historial y contadores tras aplicación | Coinciden con recibo y datos BD |
| I5B-27 | API | Archivo no soportado/oversize | Rechazo seguro y mensaje claro |
| I5B-28 | API/BD | Migración o no migración, upgrade/restore | Garantías y conteos preservados |
| I5B-29 | Regresión | Cargos, licencias, saldos, asistencia, cierres y reportes | Sin regresión ni efectos duplicados |
| I5B-30 | UI | Teclado, carga, progreso, error y bloqueo | Acciones accesibles y estados comprensibles |

Ejecutar I01..I22 de SPEC-005, unitarias, integración, concurrencia con dos conexiones reales, E2E Smoke/Secretaría/Ley 647/Seguridad, pruebas browser especificadas, builds backend/frontend, TypeScript y Prisma validate/generate. Reproducir la prueba negativa sin campos y la prueba positiva desde UI tras el cambio. Diferenciar tests, assertions/verificaciones y flujos; informar variaciones respecto de 481/256. No sustituir código de estado esperado por un assert genérico, ni omitir escenarios difíciles, ni relajar límites de seguridad.

## 11. R4 — Criterios de aceptación y entrega

Entregar docs/SPEC-005B_RESULTADO.md y completar docs/SPEC-005_RESULTADO.md, preservando evidencia previa:
1. Causa raíz comprobada y reproducción del HTTP 400; contrato antes/después, rutas/líneas de Secretaria.tsx, cliente API, DTO y servicio.
2. Matriz IMP-001..010, H-009 y RF-14 con estado, pruebas y evidencias.
3. Secuencia preview→confirmación→aplicación→recibo y máquina de estados real.
4. Evidencia de navegador con payload redactado, resultado y reconciliación BD; reintento, plan obsoleto y compensación.
5. Decisión de migraciones, constraints, actualización/restauración, archivos intervenidos, riesgos.
6. Matriz I5B-01..30 y regresión; comandos, entorno, resultados, limitaciones y estado Git.
7. Pendientes de formatos/fuentes institucionales y autorización para importación real.

### Puerta de salida obligatoria
- [ ] Botón envía clave y planHuella válidas según DTO y plan aprobado; flujo real de navegador exitoso.
- [ ] Backend sigue rechazando campos faltantes, huellas manipuladas/obsoletas y accesos indebidos.
- [ ] Reintento después de commit, doble clic, concurrencia y compensación no duplican efectos.
- [ ] Modo atómico y parcial (si aplica) coherentes, recibos e historial rastreables.
- [ ] Guards de cierre, reglas laborales, conciliación y autorización intactos.
- [ ] Pruebas obligatorias sobre PostgreSQL y navegador ejecutadas; sin P0/P1 técnicos ni regresiones.
- [ ] Migración justificada y verificada o no requerida con evidencia; entorno seguro y limpio.
- [ ] Informe SPEC-005 completo y revisión del propietario pendiente de aceptación.

Estados: RESUELTO TECNICAMENTE / PARCIAL / BLOQUEADO. Un backend verde con UI rota, un browser test pendiente o una caída no resuelta de idempotencia no cumplen cierre técnico.

Detenerse tras entregar informe. No avanzar a SPEC-006 sin revisión de SPEC-004B y 005B, ni desplegar o cargar documentación real. Las fuentes institucionales pendientes se mantienen explícitas y separadas del cierre técnico.
