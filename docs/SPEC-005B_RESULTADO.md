# SPEC-005B — Resultado: cierre de integración frontend-backend de importaciones

**Fecha:** 20/12/2026 · **Rama:** `main` · **Commit base:** `4e340ba` (con cambios locales sin commit de SPEC-004B, preservados)
**Estado:** **RESUELTO TECNICAMENTE** — pendiente de revisión y aceptación del propietario. Sin push, sin despliegue, sin datos reales.

## Revisión del 22/12/2026 · Importaciones grandes

El mapeo v2 de planilla mensual admite hasta 5.000 filas de datos y 5.050 filas físicas por hoja, incluidos encabezados y firmas. Se conservan los límites de 20 hojas y 60 columnas y las comprobaciones del archivo. Los lotes v1 conservan su mapeo. Volver a subir con v2 un archivo leído con v1 genera un lote de revisión nuevo. La deduplicación por clave de fuente sigue reconociendo filas ya aplicadas.

1. **Validar plan** muestra las primeras 300 filas listas como máximo, ordenadas por fila e ID. Cada fila lógica agrupa las designaciones de un DNI. El listado muestra 100 filas por página y coloca primero las incluidas en el plan.
2. Si quedan filas listas fuera del plan, `restantes` indica cuántas. Solo se ofrece el modo parcial con motivo. La huella vincula el bloque ensayado, la versión de todos los candidatos y los cierres. Se conserva la autorización adicional para fuentes de años anteriores.
3. **Confirmar aplicación** guarda los identificadores aprobados en la operación en curso. El servidor comprueba la versión de cada fila y registra su resultado. Si hay un corte, la misma clave reanuda esa selección. Las operaciones anteriores a este cambio que no tenían selección conservan su alcance original.
4. Si quedan bloques, el lote sigue en `PARCIAL`. Para continuar hay que volver a validar y confirmar. El último bloque de hasta 300 filas admite el modo atómico. Su alcance se limita a esas filas. Las operaciones anteriores conservan sus recibos y su propia compensación.

La prueba `backend/test/importacion005.cjs` incluye una reanudación con una segunda fila fuera de la selección. Verifica que solo la siguiente confirmación la aplique. En `backend/test/perfil006.mjs` se completó un lote de 500 filas en dos confirmaciones (300 y 200). En otro lote de 5.000 se analizaron todas y se aplicaron las primeras 300. La prueba unitaria del lector rechazó una hoja con 5.001 filas de datos dentro del margen de filas físicas.

## 1. Causa raíz y reproducción

Se comprobaron **dos defectos de integración** en la pantalla de importación. Ninguno se detectaba con las pruebas de servicio porque esas pruebas llaman al backend directamente.

| # | Defecto | Ubicación (código auditado) | Efecto |
|---|---|---|---|
| 1 | «Aplicar N sin conflicto» enviaba `POST /secretaria/importaciones/:id/aplicar` **sin cuerpo**. No había vista previa, huella ni clave. | `frontend/src/pages/Secretaria.tsx:246` (`api.post(...)` sin cuerpo) y `:262` (botón) | El DTO rechaza con 400 (`clave` y `planHuella` obligatorios). Nunca se pudo aplicar desde la UI. |
| 2 | La carga pasaba la `FileList` viva a la mutación y luego vaciaba el input (`e.target.value = ''`). Chrome vacía esa `FileList` en el lugar antes de que la mutación asíncrona arme el `FormData`. | `frontend/src/pages/Secretaria.tsx:202-206` (versión auditada) | El backend recibe el formulario sin archivo y responde 400 «Adjunte la planilla mensual (.xlsx)». Tampoco se podía cargar desde la UI. |

**Reproducción (I5B-01) en navegador real** (`backend/test/navegador005b-reproduccion.e2e.mjs`). Se corrió sobre un build de línea base con el `Secretaria.tsx` previo reconstruido solo dentro de la copia del laboratorio, con el mismo backend y el mismo DTO. Peticiones registradas de forma redactada (método, ruta y nombres de campos; sin tokens ni valores):

```
carga desde la UI: POST /api/secretaria/importaciones/planilla-mensual campos=[] (multipart) → 400 «Adjunte la planilla mensual (.xlsx)»
petición:          POST /api/secretaria/importaciones/:id/aplicar     campos=[] (sin cuerpo)  → 400
navegador005b-reproduccion { bien: 3, mal: 0, code: 0 }
```

Estado de la BD antes y después del clic, verificado: sin cambios en aplicaciones, agentes, auditoría `APLICAR_IMPORTACION*` ni estado del lote (sigue `ANALIZADO`). No hubo efectos parciales.
**Control API (mismo lote):** `{clave, planHuella}` con la huella de `GET /plan` → 200, recibo APLICADO, 2 agentes.
**Regresión que falla antes de corregir:** `navegador005b.e2e.mjs` sobre el build de línea base falla en el primer paso, con la carga rechazada por 400. Sobre el build corregido pasa 15/15.

## 2. Contrato efectivo (antes → después)

| Elemento | Backend (sin cambios de contrato) | Frontend antes | Frontend después |
|---|---|---|---|
| Vista previa | `GET /secretaria/importaciones/:id/plan` (`secretaria.controller.ts:88`, `importacion.service.ts:456`). Ensayo completo dentro de una transacción revertida. Devuelve `huella`, `lote`, `version`, `filas`, `totales`, `alcance`, `mesesCerrados` y `requiereAutorizacion`. | No se llamaba | `importaciones.plan()` + `validarPlan()` (`frontend/src/services/importaciones.ts:77`). Exige huella hex de 64 caracteres y el mismo lote; si falta, muestra el error y no habilita la aplicación. |
| `planHuella` | Calculada por el servidor (`huellaPlan`, `importacion.service.ts:405`): lote, versión, mapeo, `[id, versión, estado]` de cada fila, operaciones y registros reutilizados con su huella, errores y estado de todos los cierres. Se recalcula dentro de la transacción de aplicación, bajo lock; si difiere → 409 «El plan cambió». No caduca por tiempo: se invalida por cualquier cambio de esos insumos. | No se enviaba | Se toma de la respuesta del servidor; nunca se calcula en el cliente ni se usa el sha256 del archivo. |
| `clave` | `@Matches(/^[A-Za-z0-9_-]{8,100}$/)` (`secretaria.dto.ts:83`). Única por `(institucionId, clave)` (`schema.prisma:1818`). Repetir clave + lote + huella devuelve el recibo original; misma clave con otro contenido → 409. No se expone en las respuestas. | No se enviaba | `crypto.randomUUID()` una vez por intención confirmada (`importaciones.ts:68`). Se conserva en todos los reintentos. Nunca se regenera por clic, render, timeout ni recarga. |
| Aplicar | `POST /:id/aplicar` `{clave, planHuella, modo?, motivo?, autorizacion?}` (`secretaria.dto.ts:82`, controlador `:96`, permiso `importacion.aplicar`) | `POST` sin cuerpo | `importaciones.aplicar()` (`importaciones.ts:92`). Valida el formato antes de enviar y envía el cuerpo exacto del DTO. |
| Historial / estado | `GET /:id/aplicaciones` (`:90`), `GET /aplicaciones/:aid/cambios` | No se usaban | Historial, recibos por entidad y recuperación tras recarga. |
| Compensación | `GET /aplicaciones/:aid/compensacion` (vista previa con su propia `huella`) y `POST /aplicaciones/:aid/compensar` `{clave, huella, motivo}` (`:76`, permiso `importacion.compensar`) | No había UI | Modal con vista previa, conflictos, motivo obligatorio y clave propia (`Importaciones.tsx:452`). |

No se volvió opcional ningún campo ni se relajó ningún validador, guard, deduplicación, autorización o transacción.

### Brecha de backend corregida (idempotencia bajo concurrencia)
Con el servicio previo, si dos envíos de la **misma clave** se solapaban (doble envío, o un reintento tras un corte mientras el primero seguía en curso), el segundo esperaba el lock del lote. Al obtenerlo, el lote ya tenía otra versión y respondía **409 «El plan cambió»** en lugar del recibo original. Evidencia, con el servicio de `HEAD` en el laboratorio: tres envíos simultáneos dieron `409 / 200 / 409`.
Corrección mínima, sin cambio de contrato ni de esquema (`importacion.service.ts`):
- `mismaOperacion()` (`:647`) relee la clave **después** del lock (`:530` atómico, `:621` parcial). Si ya existe con el mismo lote, tipo y huella, devuelve esa operación; si difiere → 409.
- `aplicar()` (`:489-505`): si un 409 se produce porque la misma operación se confirmó entre la lectura inicial y la validación, devuelve su recibo (salvo que ese intento haya quedado en `ERROR`).
- `compensar()` (`:808`): la misma relectura bajo lock.

Después de la corrección, los tres envíos simultáneos con la misma clave reciben 200 con el mismo recibo y una sola aplicación (I5B-05/09). Dos compensaciones simultáneas con la misma clave dejan una sola compensación (I5B-24).

## 3. Secuencia y máquina de estados real

```
cargar .xlsx ─► lote ANALIZADO (filas NUEVO/EXISTENTE/CONFLICTO)
   │  Revisar fila (evidencia, alta acreditada) ─► cambia la versión de la fila ─► el plan vigente se invalida
   ▼
«Validar plan» ─► GET /plan ─► plan vigente (lote + versión + firma [id:versión] de las filas candidatas)
   ▼
«Aplicar importación» (habilitado solo con plan vigente, huella y permiso) ─► modal de confirmación
   │  conteos, errores, meses cerrados, modo ATOMICO/PARCIAL (motivo), autorización si la fuente es de un año anterior
   ▼
«Confirmar aplicación» ─► clave = randomUUID() (una por intención) ─► POST /aplicar {clave, planHuella, modo[, motivo, autorizacion]}
   ├─ 200 APLICADO ───────────► «Aplicación confirmada por el servidor» + recibo (id, aplicadas, pendientes, omitidas)
   ├─ 200 PARCIAL ────────────► «Aplicación PARCIAL confirmada», detalle por fila (nunca se presenta como total)
   ├─ sin respuesta / 5xx ────► «Resultado incierto» ─► reintentar la MISMA operación | consultar el historial del servidor
   ├─ 429 ────────────────────► espera Retry-After ─► reintento con la misma clave
   ├─ 409 plan obsoleto ──────► «Revalide el plan» (plan y confirmación descartados)
   ├─ 409 con filas ──────────► nada aplicado; las filas pasan a conciliación (DB-006)
   ├─ 401 (falla el refresh) ─► pantalla de ingreso; al volver: aviso + «Consultar resultado» (nada automático)
   └─ 400 / 403 / 404 ────────► error definitivo, sin reintento automático
```

Estados de UI (`Fase` en `Importaciones.tsx`): `inicial → aplicando → {aplicado | incierto | reintentable | revalidar | error}`. Se apoyan en los estados del backend: lote `ANALIZADO/APLICANDO/PARCIAL/APLICADO/COMPENSADO/DESCARTADO` y aplicación `APLICANDO/APLICADO/PARCIAL/ERROR`; no se duplica la máquina del servidor.
- **Respuestas obsoletas:** cada validación tiene un número de solicitud y un `AbortController`. El detalle se monta con `key={lote}`, y una respuesta de otro lote o una solicitud anterior se ignora (I5B-12).
- **Doble clic:** un candado síncrono (`useRef`) más el botón en carga (I5B-05).
- **Recuperación:** en `sessionStorage` se guardan solo `{clave, planHuella, modo, creada}`, con llave usuario+lote y vencimiento de 24 h. No se guardan expedientes, DNI, motivo ni tokens. El resultado real se consulta siempre al servidor (`GET /aplicaciones`, por `planHuella`). Nunca se aplica automáticamente. La metadata se borra al confirmar el recibo o ante un rechazo definitivo.
- Corrección relacionada en `services/api.ts`: `mensajesError` mostraba `[object Object]` para los errores por fila `{fila, error}`.

## 4. Evidencia de navegador (Chrome headless, build de producción, Nest real, PostgreSQL 16 efímero)

`backend/test/navegador005b.e2e.mjs` → **15/15**. Payload redactado de la aplicación exitosa:
```
POST /api/secretaria/importaciones/:id/aplicar campos=["clave","modo","planHuella"] → 200
```
Verificaciones contra la BD en cada escenario: la clave enviada es la registrada, `planHuella` es la de `GET /plan`, el id del recibo en pantalla es el de la BD, el número de aplicaciones y agentes es el esperado, y los contadores del historial coinciden con `ImportacionCambio`. Los cortes, 429, 503 y 401 se simulan con el dominio Fetch de CDP: el corte se aplica a la respuesta (después del commit del servidor) o a la petición. El resto de las peticiones llega al backend real.

## 5. Migraciones, constraints y entorno

**Migración: no requerida.** Evidencia del esquema: `ImportacionAplicacion` ya persiste clave, institución, tipo, lote, `planHuella`, estado, resultado minimizado, actor y fechas, con `@@unique([institucionId, clave])` y `compensaId @unique` (una compensación por aplicación). Los recibos están en `ImportacionCambio`. Los triggers de inmutabilidad y de cierre de SPEC-003/005 siguen vigentes. Las pruebas sobre PostgreSQL (I5B-05/06/07/08/16/24) muestran que la unicidad, los locks y las transacciones bastan con la corrección de código. Migraciones: 20 (las 19 de SPEC-001..005 más la de SPEC-004B, sin commit). No se agregó ninguna ni se editó una aplicada.
- **Actualización (I22):** una base con 18 migraciones (estado SPEC-004) + `legado005.sql` + deploy a 20 → `importacion005.cjs --upgrade` OK.
- **Respaldo y restauración (I5B-28):** `pg_dump` de la base con todos los casos de SPEC-005, restaurado en una base vacía. Conteos y md5 idénticos en `importaciones_lotes` (11), `importaciones_items` (22), `ImportacionAplicacion` (11), `ImportacionCambio` (47), `MapeoImportacion`, `docentes`, `designaciones`, `periodos_designacion`, `auditoria` y `_prisma_migrations` (20). 0 FK sin validar; índice único de clave presente.
- **Entorno (DB-008):** `laboratorio001b.py` con Node 22.24.0 instalado en el temporal, PostgreSQL 16-alpine en tmpfs, rol `lic_test` sin privilegios, destino verificado por nombre, marcador y puerto de loopback, y copia por lista permitida sin `.env`. Contenedores y red eliminados al terminar. Sin datos reales, push ni despliegue.

## 6. Archivos intervenidos

| Archivo | Cambio |
|---|---|
| `backend/src/modules/secretaria/importacion/importacion.service.ts` | Relectura de la clave bajo lock (aplicar atómico/parcial y compensar) y recuperación del recibo ante un 409 de la misma operación |
| `frontend/src/services/importaciones.ts` (nuevo) | Contratos TS del DTO, API centralizada, validación defensiva del plan, clasificación de errores (IMP-009) y metadata mínima de recuperación |
| `frontend/src/pages/Importaciones.tsx` (nuevo) | Carga (con el arreglo de `FileList`), plan, confirmación, aplicación, estados, recuperación, historial, cambios y compensación |
| `frontend/src/pages/Secretaria.tsx` | Usa `Importaciones.tsx`; se quitó la implementación defectuosa |
| `frontend/src/services/api.ts` | `mensajesError` con errores por fila `{fila, error}` |
| `backend/test/importacion005b.e2e.mjs`, `navegador005b.e2e.mjs`, `navegador005b-reproduccion.e2e.mjs`, `cdp005b.mjs`, `fixtures005b.mjs` (nuevos) | Suites HTTP y de navegador, arnés CDP, fixtures sintéticos |
| `backend/test/ejecutar-e2e.mjs` | Registra las suites nuevas; para ellas muestra las líneas informativas redactadas |

## 7. Matriz I5B-01..30

| ID | Resultado | Prueba |
|---|---|---|
| I5B-01 | OK. 400 sin cuerpo y sin escrituras; además, la carga llegaba sin archivo | `navegador005b-reproduccion` (línea base) |
| I5B-02 | OK. Payload `{clave, modo, planHuella}`, 200, recibo = BD | `navegador005b` |
| I5B-03 | OK. 7 variantes → 400, cero efectos | `importacion005b` |
| I5B-04 | OK. Huella ausente → error visible, botón deshabilitado | `navegador005b` |
| I5B-05 | OK. Doble clic = 1 petición; 3 envíos simultáneos con la misma clave = 1 efecto y el mismo recibo | ambas |
| I5B-06 | OK. Mismo recibo, sin filas ni recibos nuevos | `importacion005b`, `importacion005` I21 |
| I5B-07 | OK. 409 «clave ya se usó» | `importacion005b` |
| I5B-08 | OK. 409, deduplicación de negocio | `importacion005b`, `importacion005` I09 |
| I5B-09 | OK. Corte después del commit → «Resultado incierto» → misma clave → recibo original | `navegador005b` |
| I5B-10 | OK. Recarga → consulta al servidor, sin un POST nuevo | `navegador005b` |
| I5B-11 | OK. Una corrección invalida el plan y la confirmación | `navegador005b` |
| I5B-12 | OK. Respuesta retenida de otro lote ignorada | `navegador005b` |
| I5B-13 | OK. 409 sin aplicación registrada | `importacion005b` |
| I5B-14 | OK. Descarte de otro operador → 409 → «Revalide», cero efectos | `navegador005b`, `importacion005` I13 |
| I5B-15 | OK. Cierre concurrente (2011-08): serialización coherente, todo o nada, guard sin bypass | `importacion005b`, `importacion005` I14 |
| I5B-16 | OK. Dos operadores: una aplicación efectiva y la otra 409 | `importacion005b`, `importacion005` I10 |
| I5B-17 | OK. Alta desconocida → conflicto, no se inventa | `navegador005b` |
| I5B-18 | OK. Alta acreditada, plan nuevo y aplicación válida (alta = la acreditada) | `navegador005b` |
| I5B-19 | OK. Rollback total, intento `ERROR` sin recibos | `importacion005b`, `importacion005` I11 |
| I5B-20 | OK. PARCIAL visible, recibo CONFLICT por fila; sin motivo → 400 | ambas, `importacion005` I12 |
| I5B-21 | OK. 401 → ingreso, sin aplicación automática; 403 sin permiso | ambas |
| I5B-22 | OK. 403/404 por HTTP; acceso de otra institución → 404 (I19 a nivel de servicio) | `importacion005b`, `importacion005` I19 |
| I5B-23 | OK. 429 (Retry-After 2 s) → 503 → 200 con la misma clave | `navegador005b` |
| I5B-24 | OK. Compensación desde el navegador, una sola (doble clic y envío simultáneo), auditada, repetición = mismo recibo | ambas |
| I5B-25 | OK. 409 «no se sobrescribe», originales intactos | `importacion005b`, `importacion005` I16 |
| I5B-26 | OK. Historial = recibo = BD | ambas |
| I5B-27 | OK. CSV y PDF 400 con mensaje; 11 MB → 413 | `importacion005b` |
| I5B-28 | OK. Sin migración; upgrade I22 y restauración idénticos | laboratorio |
| I5B-29 | ver §8 | regresión completa |
| I5B-30 | OK. Enter abre la confirmación con el foco dentro, Escape cancela sin efectos, `aria-live` y `aria-describedby` | `navegador005b` |

## 8. Pruebas ejecutadas y regresión

Todo en el laboratorio efímero, con una base recién migrada (20) y sembrada por suite. «Verificaciones» = líneas de éxito del ejecutor con salida del proceso igual a 0.

| Nivel | Comando | Resultado |
|---|---|---|
| Prisma | `prisma validate` / `generate` / `migrate deploy` | válido / generado / 20 migraciones aplicadas |
| Builds | backend `tsc --noEmit` + `nest build`; frontend `tsc -b` + `vite build` | OK (Vite solo advierte el tamaño de chunks, igual que antes) |
| Unitarias | `jest --runInBand` | **489/489** tests, 24/24 suites (baseline comunicado: 481; +8 de SPEC-004B) |
| Servicio SPEC-005 | `node test/importacion005.cjs` | IMP-001, I02, I05–I21 y compensación con mes cerrado OK |
| Upgrade | 18 migraciones + `legado005.sql` → 20; `importacion005.cjs --upgrade` | I22 OK |
| E2E smoke | `ejecutar-e2e.mjs smoke` | 49/49 |
| E2E secretaría | `secretaria` | 42/42 |
| E2E Ley 647 | `ley647` | 41/41 |
| E2E seguridad | `seguridad` | 52/52 |
| E2E asistencia | `asistencia002` | 16/16 |
| E2E cierres | `cierre003` | 27/27 |
| E2E integridad | `integridad.cjs` + `integridad-http` (misma base) | T01–T13 OK; salida 0 (sus aserciones no emiten líneas ✔) |
| E2E documentos | `documentos004` | 34/34 |
| Navegador 004B | `navegador004b` | 2/2 |
| **HTTP 005B** | `importacion005b` | **16/16** |
| **Navegador 005B** | `navegador005b` | **15/15** |
| Reproducción 005B (línea base) | `navegador005b-reproduccion` | 3/3 (defectos reproducidos y control API) |
| Regresión antes de corregir | `navegador005b` sobre la línea base | falla, como se esperaba |
| Concurrencia sin la corrección | `importacion005b` con el servicio de `HEAD` | falla: misma clave simultánea → 409/200/409 |

Suites anteriores: 263 verificaciones (smoke…navegador004b), frente al baseline comunicado de 256 de SPEC-001..005. La diferencia viene de las suites ampliadas en SPEC-004B (`documentos004`, `navegador004b`); ninguna suite previa perdió verificaciones. SPEC-005B agrega 31 verificaciones E2E (16 HTTP + 15 navegador).
Incidencias de ejecución: `integridad-http` falló la primera vez porque se lanzó sobre una base sin la preparación de `integridad.cjs`, que exige SPEC-001B. Se repitió con la preparación documentada y pasó. Las demás fallas intermedias fueron del arnés de prueba (nombre de relación Prisma, serialización CDP, eventos de teclado y elección de un mes cerrable para I5B-15); se corrigieron y se repitieron las suites completas. Ninguna ejecución interrumpida cuenta como aprobada.

## 9. Limitaciones y riesgos

- La recuperación tras recarga depende de `sessionStorage`, por pestaña. En otra pestaña o dispositivo, el historial del servidor muestra igual si la operación se registró; solo se pierde la opción de reintentar con la misma clave, y un nuevo intento queda bloqueado por la versión del lote y la deduplicación.
- En una petición sin respuesta, si la transacción sigue en curso, la consulta puede todavía no verla. La UI lo dice y conserva la clave; reintentar nunca duplica.
- El interceptor de sesión existente reenvía la petición original una vez tras renovar el token (un 401 del guard no tiene efectos). Si la renovación falla, no se reintenta nada.
- I5B-15 observó en esta corrida el orden «cierre primero». El orden inverso está cubierto por la rama del mismo test y por `importacion005` I13/I14.
- Solo se probó Chromium (Chrome estable instalado). No hay otros navegadores acordados.

## 10. Pendientes fuera del cierre técnico

- **Formatos y fuentes institucionales:** confirmar con Secretaría la planilla mensual real y las constancias (.docx). PDF/OCR y .doc siguen sin soporte, por diseño.
- **Autorización para importar datos reales:** no se importaron expedientes reales. Hace falta autorización formal del propietario, la acreditación documental de SPEC-004B y un respaldo previo.
- No avanzar a SPEC-006 hasta revisar SPEC-004B y SPEC-005B.

## Puerta de salida

- [x] El botón envía `clave` y `planHuella` válidas según el DTO y el plan aprobado; el flujo real de navegador es exitoso.
- [x] El backend sigue rechazando campos faltantes, huellas manipuladas u obsoletas y accesos indebidos.
- [x] El reintento después del commit, el doble clic, la concurrencia y la compensación no duplican efectos.
- [x] Los modos atómico y parcial son coherentes; los recibos y el historial son rastreables.
- [x] Guards de cierre, reglas laborales, conciliación y autorización intactos.
- [x] Pruebas obligatorias sobre PostgreSQL y navegador ejecutadas; sin P0/P1 técnicos.
- [x] Migración no requerida, con evidencia; entorno efímero eliminado.
- [ ] Revisión y aceptación del propietario (pendiente).
