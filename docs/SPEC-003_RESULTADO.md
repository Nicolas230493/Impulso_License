# SPEC-003 — Licencias y cierres mensuales · Resultado técnico

**Fecha:** 19/12/2026 · **Estado:** cierre técnico local (no es aceptación normativa) · **Dependencia:** SPEC-002 tomada como aceptada técnicamente por el pedido de ejecutar SPEC-003.
**Alcance ejecutado:** solo cambios locales; pruebas con datos sintéticos en PostgreSQL 16 efímero (laboratorio SPEC-001B, `backend/test/laboratorio001b.py`). Sin bases reales, push ni despliegue. Migraciones históricas intactas; una migración nueva. Se detiene antes de SPEC-004.

## 1. Matriz de cumplimiento

| Ítem | Qué se hizo | Dónde | Pruebas |
|---|---|---|---|
| **LIC-001** regla versionada | La regla evaluada queda congelada por designación (`solicitudes_designaciones.regla_id`) al crear, presentar y en altas directas; la evaluación usa la congelada y, si no hay (datos anteriores), la vigente al inicio, sin inferir. Reglas inmutables salvo `vigencia_hasta`, sin DELETE, y la regla debe pertenecer a la variante. | `licencias/solicitudes.service.ts:65` (`conRegla`), `nomenclador/reglas-licencia.service.ts:103`, `licencias/circuito.service.ts:288`, migración `:249-258` | L01 `test/cierre003.cjs:139`, L10 `:121` |
| LIC-001 cálculo y cruce de meses | Desglose sin efectos: regla aplicada (versión, congelada), días civiles por mes, mes de inicio (criterio IL), saldo asentado. 28/03–03/04 = 4 + 3 días. | `solicitudes.service.ts:265` (`simulacion`), `cierres/periodo.ts:56` (`diasPorMes`) | L02 `cierre003.cjs:146`, `cierres/periodo.spec.ts` |
| LIC-001 consumo único | Una solicitud = un consumo, aunque cubra varias designaciones o tramos. | `licencias/saldos.ts:20` | L03 `cierre003.cjs:153` |
| LIC-001 discrepancias históricas | Una licencia heredada "autorizada" sin rastro de autorización no recibe saldo inventado: queda un caso `SALDO_SIN_ACREDITAR` que bloquea toda decisión definitiva hasta resolverlo en Conciliación. | migración `:313`, `solicitudes.service.ts:604` | C10 `cierre003.cjs:62` |
| **LIC-002** transiciones | Se conserva la máquina de estados existente (`reglas-negocio.ts` `TRANSICIONES`) y el único punto de cambio (`cambiarEstado`). Se agregó: serialización por docente y verificación de versión en la aprobación, documentación obligatoria también al **aprobar**, asiento del libro dentro de la misma transacción y auditoría con el movimiento. | `solicitudes.service.ts:598-630` | L04 `:163`, L06 `:184`, L07 `:194`, L08 `:206` |
| LIC-002 saldos (ledger) | `MovimientoSaldoLicencia`: clave de operación `solicitud:vN` (reintento idempotente), tipo CONSUMO/REVERSION/AJUSTE/MIGRACION, unidad, regla, fecha de imputación, actor. Inmutable; sin saldo neto negativo por solicitud; reversión compensatoria. `SaldoLicencia` sigue siendo una caché recalculada. Libro por docente con consumido y "en trámite" (reservado) y motivo reservado para tipos sensibles. | `licencias/saldos.ts`, migración `:261-271`, `GET nomenclador/saldos/:docenteId/movimientos` | L06, L09 `:215`, C10 |
| LIC-002 superposición | Se mantiene la validación existente al presentar; `GET solicitudes/:id/conflictos` separa superposiciones definitivas de las en trámite e informa meses cerrados alcanzados. | `solicitudes.service.ts:290` | L05 `:171` |
| LIC-002 permisos y ámbito | Cierres con permisos propios; ámbito institucional en todas las consultas (404 en institución ajena). | `cierres/cierres.controller.ts`, `common/permisos.ts` | L09, E2E `cierre003.e2e.mjs` |
| **CIE-001** cierre | `CierreMensual` (institución, año, mes únicos; ABIERTO/CERRADO/REABIERTO; revisión; versión), `CierreEvento` (transiciones inmutables con actor, motivo, instrumento) y `CierreRevision` (resumen inmutable con huella SHA-256 canónica). Las transiciones y su documentación las valida la base. | `cierres/cierres.service.ts:141`, migración `:274-300` | C02 `:250`, C11 `:339` |
| CIE-001 preflight | Solo lectura. Bloqueantes: mes en curso, obligaciones pendientes, conflictos, licencias en trámite, casos de conciliación abiertos, totales que no reconcilian. Advertencias (requieren confirmación explícita): sin obligaciones programadas, borradores, documentación sin verificar, registros sin franja. | `cierres.service.ts:114-139` | C01 `:232` |
| CIE-001 guard de escritura | Invariante en la base (triggers) para todo escritor, con 409 legible en la API. Ver §4. | migración `:115-238`, `prisma-exception.filter.ts:17`, `asistencias.service.ts:90` | C03 `:262`, C04 `:273`, C05 `:301`, C09 `:329` |
| **CIE-002** reapertura y recierre | Reapertura solo con `cierres.reabrir`, motivo, versión esperada e instrumento opcional; no hay DELETE ni cambio genérico de estado. El recierre crea la revisión N+1 con diferencias contra la anterior; las anteriores no cambian y quedan consultables; los documentos emitidos quedan marcados para rectificación (SPEC-004). | `cierres.service.ts:173`, `:202` (`comparar`) | C06 `:312`, C07 `:322` |
| **CIE-003** consolidación | Resumen con totales de obligaciones (SPEC-002), licencias efectivas con días en el mes y criterio IL separado, reglas y versiones de fuentes (eventos de calendario, huella de registros). Sin diagnóstico: solo código, reservado si es sensible. | `cierres.service.ts:58` | C08 `:282`, C12 `:349` |
| **H-007** | Cierre explícito y auditado que faltaba. | todo lo anterior | suites completas |

## 2. Modelo (ER)

```mermaid
erDiagram
  Institucion ||--o{ CierreMensual : "año+mes único"
  CierreMensual ||--o{ CierreEvento : "versión única, inmutable"
  CierreMensual ||--o{ CierreRevision : "revisión única, inmutable"
  Institucion ||--o{ MovimientoSaldoLicencia : "clave única"
  SolicitudLicencia ||--o{ MovimientoSaldoLicencia : "inmutable, neto >= 0"
  ReglaVariante ||--o{ MovimientoSaldoLicencia : "regla aplicada"
  ReglaVariante ||--o{ SolicitudDesignacion : "regla congelada (regla_id)"
  SolicitudLicencia ||--o{ SolicitudDesignacion : ""
```

Tablas nuevas (mismo criterio de nombres que `EdicionHorario` de SPEC-002): `"CierreMensual"`, `"CierreEvento"`, `"CierreRevision"`, `"MovimientoSaldoLicencia"`. Columna nueva: `solicitudes_designaciones.regla_id` (nullable).

## 3. Máquina de estados del período

```
(sin fila) = ABIERTO ──cerrar──▶ CERRADO ──reabrir──▶ REABIERTO ──recerrar──▶ CERRADO (revisión+1)
```

- Alta: solo `ABIERTO`, versión 1, revisión 0 (se materializa en la misma transacción del primer cierre).
- `ABIERTO|REABIERTO → CERRADO`: revisión +1 con `CierreRevision`; `CERRADO → REABIERTO`: misma revisión. Versión siempre +1.
- Cada cambio exige su `CierreEvento` (trigger diferido `cierre_documentado`); sin DELETE/TRUNCATE.
- **Política de mes no materializado:** un mes sin fila es ABIERTO. No se usa la ausencia de fila para eludir el bloqueo: el guard consulta los meses CERRADOS de la institución bajo el mismo bloqueo que toma el cierre.
- No se agregó `EN_CIERRE`: el cierre es una única transacción.

## 4. Catálogo de escrituras protegidas y bloqueos

**Invariante:** ninguna escritura que cambie datos de un mes CERRADO se confirma. La base lo aplica con `exigir_meses_abiertos` (`MES_CERRADO aaaa-mm`, SQLSTATE 23514); la API responde 409 con el período.

| Escritura | Trigger | Alcance verificado |
|---|---|---|
| Asistencia (alta, rectificación, vínculo) | `mes_asistencia` | fecha anterior y nueva |
| Calendario (feriados, asuetos, excepciones) | `mes_evento` | rango anterior y nuevo |
| Horario acreditado | `mes_horario` | desde la vigencia (o el día de la excepción) |
| Vigencia de designación (alta, baja, revista, horas; importación y conciliación) | `mes_periodo` | diferencia de alta/baja; rango completo si cambian otros atributos |
| Licencia (estado, fechas, días, reincorporación) | `mes_licencia` | diferencia simétrica del intervalo efectivo |
| Designaciones/regla de una licencia efectiva | `mes_licencia_designacion` | intervalo efectivo |
| Reemplazos y suplencias | `mes_reemplazo`, `mes_suplencia` | intervalo del reemplazo |
| Movimiento de saldo | `movimiento_saldo` | fecha de imputación (salvo MIGRACION) |
| Reglas del nomenclador | `regla_inmutable`, `regla_conservada` | siempre (versionado) |

Lo exclusivamente futuro o en meses abiertos no se bloquea (C12). Las consultas y la generación de vistas desde revisiones cerradas no se bloquean.

**Orden de bloqueos (todos los escritores):** docente `FOR UPDATE` → institución `FOR SHARE` → fila. El cierre y la reapertura toman la institución `FOR UPDATE` y no bloquean docentes: sin ciclos. Un escritor en curso retiene `FOR SHARE` hasta su commit, así que el cierre lo espera y lo incluye en el resumen; un escritor posterior ve el mes cerrado (sin TOCTOU). Reintento acotado (3) ante P2034 en cierre y reapertura. La aprobación serializa por docente y verifica versión (L04).

**Notificaciones:** siguen siendo filas escritas en la misma transacción, sin envío externo dentro de ella (equivalente a outbox).

## 5. Migración y actualización

`backend/prisma/migrations/20261220100000_licencias_cierres/migration.sql`, transaccional:

- DDL de las cuatro tablas, `regla_id`, CHECKs, funciones y triggers de §4.
- Backfill del libro **solo con evidencia**: movimiento `MIGRACION` (clave `migracion:<id>`, actor `migracion-003`) para licencias efectivas del nomenclador con historial de autorización. Si no hay rastro de autorización, se crea un caso `SALDO_SIN_ACREDITAR` y no se registra ningún saldo.
- No se crean cierres: ningún mes histórico queda cerrado por existir PDF o planilla (C10). Las reglas de solicitudes anteriores quedan sin congelar (NULL) y no se infieren.
- Permisos `cierres.ver`, `cierres.cerrar` y `cierres.reabrir`. Seed: Secretaría ver+cerrar; Dirección ver+reabrir (separación entre quien cierra y quien reabre); Supervisión y RR.HH. ver; ADMIN todos. En instituciones existentes, la asignación a roles la decide la institución.

**Upgrade ensayado (C10):** base con las 16 migraciones previas, el seed y licencias heredadas (`backend/test/legado003.sql`) → `migrate deploy` → `node test/cierre003.cjs --upgrade`. Resultado: 0 cierres, 1 MIGRACION, 1 caso ambiguo bloqueante, libro continuo. Luego `migrate diff` sin diferencias.

**Backup y restauración ensayados:** `lab backup` de la base actualizada → `lab restaurar` en base nueva: conteos y hashes idénticos (cierres, movimientos, incidencias, solicitudes, reglas), 71 triggers, 0 restricciones sin validar, 17 migraciones; las protecciones siguen activas tras restaurar ("Historia protegida").

**Restauración ante falla:** la migración es una sola transacción (si falla, no deja nada aplicado). Antes de aplicarla en un entorno real: `pg_dump -Fc` y, ante problemas, `pg_restore --single-transaction` sobre una base vacía, igual que en el ensayo. No hay vuelta atrás destructiva automatizada: las tablas nuevas son inmutables a propósito.

## 6. API y UI

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/cierres?anio=` (12 meses, materializados o no) | cierres.ver / cerrar / reabrir |
| POST | `/cierres/preflight` `{anio, mes}` (sin escritura) | cierres.ver / cerrar |
| POST | `/cierres/cerrar` `{anio, mes, version, motivo, confirmarAdvertencias}` | cierres.cerrar |
| POST | `/cierres/:id/reabrir` `{version, motivo, instrumento?}` | cierres.reabrir |
| POST | `/cierres/:id/recerrar` `{version, motivo, confirmarAdvertencias}` | cierres.cerrar |
| GET | `/cierres/:id` (eventos y revisiones), `/cierres/:id/revisiones/:n/diferencias` | cierres.* |
| GET | `/solicitudes/:id/simulacion`, `/solicitudes/:id/conflictos` | visibilidad de la solicitud |
| GET | `/nomenclador/saldos/:docenteId/movimientos` | propio o docentes.ver / licencias.ver_todas |

Errores: 400 (validación o motivo vacío), 403, 404 (ámbito), 409 (versión, estado, mes cerrado con período), 422 (bloqueantes, advertencias sin confirmar, documentación obligatoria faltante).

Frontend:
- Secretaría → pestaña **Cierre mensual** (`frontend/src/pages/Cierres.tsx`): tablero por año, verificación con bloqueantes y advertencias, cierre/recierre con confirmación de advertencias, reapertura con motivo e instrumento, historial de eventos y revisiones con huella y diferencias.
- Solicitud → tarjeta **Desglose y saldo**: regla congelada, días por mes, criterio IL, saldo asentado, superposiciones y meses cerrados.
- Legajo → pestaña Licencias → **Libro de saldos**.

Las acciones se muestran según permiso y el servidor valida todo igual.

## 7. Criterios no confirmados (pendientes de decisión institucional)

1. **Alcance por sede/planilla:** el cierre es institucional; no hay definición confirmada para cerrar por sede.
2. **Clasificación bloqueante/advertencia:** propuesta técnica (§1 CIE-001). No se agregaron excepciones normativas; cualquier excepción autorizada requiere definirla.
3. **Saldos:** consumo = `diasComputados` en la unidad de la regla congelada; período del tope según el nomenclador existente. No se inventaron cupos ni equivalencias. Reservado = solicitudes en trámite (informativo, no descuenta).
4. **Resolución de `SALDO_SIN_ACREDITAR`:** cómo acreditar un saldo histórico (con qué evidencia y quién) es una decisión pendiente; hoy el caso bloquea las decisiones definitivas de esa licencia.
5. **Compatibilidad de licencias simultáneas:** se mantiene la regla existente (superposición por designación y `excluyeCon` del nomenclador); no se definieron compatibilidades nuevas.
6. **Documentos emitidos tras recierre:** se marcan para rectificación (`requiereRectificacion`); emitir y firmar corresponde a SPEC-004.

## 8. Pruebas ejecutadas (laboratorio, PostgreSQL 16 efímero)

Puerta final (todas en verde, 19/12/2026, código final):

| Verificación | Resultado |
|---|---|
| `prisma validate` / `generate` | válido / OK |
| `nest build`, `tsc --noEmit` (backend), `tsc -b` + `vite build` (frontend) | OK |
| Jest (unitarias + arquitectura) | 23 suites, **467/467** |
| Pruebas del laboratorio (Python) | OK |
| `migrate deploy` limpio (17 migraciones) + `migrate diff` | sin diferencias |
| `asistencia002.cjs` (SPEC-002) | A01–A20 OK |
| `integridad.cjs` + `integridad-http` | T01–T13 OK, exit 0 |
| `integridad001b.cjs` | B01–B17 OK |
| `cierre003.cjs` | L01–L10, C01–C09, C11, C12 OK |
| `cierre003.cjs --upgrade` (C10) + `migrate diff` posterior | OK, sin diferencias |
| Backup/restauración de la base actualizada | idéntica (§5) |
| E2E HTTP | smoke 49/49, secretaria 40/40, ley647 41/41, seguridad 52/52, asistencia002 16/16, **cierre003 27/27** |

Ajuste a fixtures previos: `asistencia002.cjs:81` e `integridad001b.cjs:28` creaban licencias con un tipo cualquiera y las aprobaban; ahora eligen un tipo sin documentación obligatoria, porque aprobar exige esa documentación (L08). No cambia lo que verifican.

Archivos de prueba: `backend/src/modules/cierres/periodo.spec.ts` (unitarias), `backend/test/cierre003.cjs` (integración con PostgreSQL y concurrencia real: L01–L10, C01–C09, C11, C12; `--upgrade` para C10), `backend/test/legado003.sql` (fixture de actualización), `backend/test/cierre003.e2e.mjs` (HTTP), registrado en `test/ejecutar-e2e.mjs` y `npm run test:e2e`.

Reproducción:
```bash
R=<raíz del repo>; cd "$(mktemp -d)"; lab() { python3 -B "$R/backend/test/laboratorio001b.py" "$@"; }
lab copiar "$R"; lab nueva 1; lab backend 1 prisma migrate deploy; lab backend 1 ts-node --transpile-only prisma/seed.ts
lab backend 1 nest build; lab backend 1 node test/cierre003.cjs; lab backend 1 node test/ejecutar-e2e.mjs cierre003
# C10: con la migración 20261220100000 fuera de la copia del laboratorio: deploy + seed + lab sql N < backend/test/legado003.sql;
# restaurarla, deploy y: lab backend N node test/cierre003.cjs --upgrade
lab cerrar
```

## 9. Riesgos y limitaciones

- **Escrituras fuera de la API:** los triggers protegen cualquier cliente de la base, pero un rol con permisos de dueño puede desactivarlos. Se recomienda que la cuenta de la aplicación no sea dueña del esquema ni pueda desactivar triggers (a verificar en cada despliegue).
- **Contención:** cerrar toma la institución `FOR UPDATE` durante el consolidado; las escrituras de esa institución esperan hasta que termine (no se midió con volumen real). Es razonable para una operación mensual, pero conviene medirla con datos reales.
- **Consolidación:** el resumen usa las obligaciones de SPEC-002; si una institución no acreditó horarios, el preflight muestra conflictos y el mes no se puede cerrar (por diseño).
- **Reemplazos:** están protegidos por trigger, pero sin un caso dedicado en la suite (se ejercitan indirectamente). Conviene agregarlo en SPEC-004.
- **Seed demo:** sus horarios desde 2012 dejan pendientes en todos los meses; el E2E cierra junio de 2011 (sin designaciones) para cubrir el camino completo.

## 10. Archivos

Backend nuevos:
- `src/modules/cierres/{cierres.service,cierres.controller,cierres.dto,cierres.module,periodo,periodo.spec}.ts`
- `src/modules/licencias/saldos.ts`
- `prisma/migrations/20261220100000_licencias_cierres/migration.sql`
- `test/{cierre003.cjs,cierre003.e2e.mjs,legado003.sql}`

Backend modificados:
- `prisma/schema.prisma`, `prisma/seed.ts`, `src/app.module.ts`, `src/common/permisos.ts`, `src/common/prisma-exception.filter.ts`, `src/arquitectura.spec.ts`
- `src/modules/licencias/{solicitudes.service,solicitudes.controller,circuito.service}.ts`
- `src/modules/nomenclador/{reglas-licencia.service,nomenclador.controller}.ts`
- `src/modules/asistencias/asistencias.service.ts`
- `test/ejecutar-e2e.mjs`, `package.json`

Frontend:
- `src/pages/Cierres.tsx` (nuevo)
- `src/pages/Secretaria.tsx`, `src/pages/solicitudes/SolicitudDetalle.tsx`, `src/pages/docentes/DocenteDetalle.tsx`, `src/utils/permisos.ts`, `src/layouts/AppLayout.tsx`, `src/routes/index.tsx`

**Detención:** no se inició SPEC-004.
