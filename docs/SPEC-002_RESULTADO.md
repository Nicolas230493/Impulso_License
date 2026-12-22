# SPEC-002 · Resultado de la verificación local

19/12/2026 · Impulso License · rama `main` · base `3eef46d` · cambios sin confirmar (no se hicieron commits, push ni despliegues)

## Decisión

**Cierre técnico propuesto. Aceptación institucional pendiente.** La asistencia se registra por obligación horaria efectiva (designación + franja + fecha + persona), con versión, historial inalterable, recibo idempotente por lote y rectificación con motivo. El calendario es un servicio único por intervalos con alcance de sede, prioridad y conflicto explícito, y lo consumen asistencia, solicitudes, simulación de días y documentos. La conciliación con licencias deriva la clasificación sin destruir el hecho observado. Los totales son provisorios (`oficial: false`): las fórmulas institucionales siguen sin confirmar. No se inició SPEC-003.

### Resultado final

Se verificaron los **20 escenarios A01–A20** con **0 fallos, 0 omisiones y 0 bloqueos** en la ejecución final.

| Verificación | Resultado final |
|---|---|
| Jest | 459/459 en 22/22 suites (incluye `asistencias/asistencias.spec.ts`) |
| Aislamiento del laboratorio | 3/3 pruebas Python |
| Integración PostgreSQL real (A01–A17, A19, A20) | `test/asistencia002.cjs`: 6 bloques OK, dos conexiones para carreras |
| Actualización desde SPEC-001B (A13, A18) | `test/legado002.sql` + `asistencia002.cjs --upgrade` OK |
| E2E | Smoke 49/49 · Secretaría 40/40 · Ley 647 41/41 · Seguridad 52/52 · Asistencia 002 16/16 |
| Regresión SPEC-001/001B | `integridad.cjs` T01–T13, `integridad001b.cjs` B01–B17/B28, `integridad-http` salida 0 |
| PostgreSQL 16 | 16/16 migraciones en instalación limpia; actualización 15→16 con datos; restauración `pg_dump`/`pg_restore` idéntica |
| Compilación y esquema | Prisma validate/generate, `migrate diff` sin diferencias, Nest, `tsc` backend, `tsc -b` y Vite frontend |

### Correcciones en esta reanudación

| Hallazgo | Causa | Corrección |
|---|---|---|
| Jest 457/459: `arquitectura.spec.ts` exigía `@ExponeEntidad` en `AsistenciasController` e `InstitucionesController` | Ambos alcanzan `asistencias/calendario.ts`, que lee `solicitudLicencia` solo para contar el impacto (ids) | Excepción justificada en `src/arquitectura.spec.ts`. Marcar el controlador anularía el `motivo` de las rectificaciones (la política trata `docenteId`+`motivo` como solicitud). Las obligaciones exponen solo `id` y `numero` de la licencia. |
| Pantalla de asistencia con el contrato anterior | `pages/Asistencia.tsx` enviaba `POST /asistencias` sin franja ni versión: fallaba con dos franjas o con un día ya registrado | Reescrita según §8 (ver Frontend). `CalendarioAsistencia.tsx` no estaba montado; ahora es la pestaña Calendario. |
| Frontend sin `NO_APLICA` | Tipo y etiquetas desactualizados | `types/index.ts` y `utils/formato.ts` |
| CI | La suite nueva no estaba en `npm run test:e2e` | Se agregó `test/asistencia002.e2e.mjs` |

## Matriz de requisitos

Las rutas parten de `backend/src/modules/`.

| ID | Resultado | Evidencia |
|---|---|---|
| ASI-001 / H-003 | RESUELTO | `EdicionHorario` versiona horarios (vigencia `desde`, excepción por fecha, revisión, actor y motivo); `asistencias/horario.ts` (`edicion`, `franjas`, `validarFranjas`, `publicarHorario`): varias franjas por día, cruce de medianoche, solapamiento semanal y nocturno. Unidad `MINUTOS/CATEDRA/DIA/OBLIGACION` sin conversión automática; actividad `LECTIVA/CARGO/NO_LECTIVA/ESPECIAL`. `asistencias/obligaciones.ts:proyectarObligaciones` deriva obligaciones de períodos (`cargos/tramos.ts`) y no de `activa`. Sin horario acreditado: `SIN_ACREDITAR`, nunca se inventa franja. A01, A03, A11, A19. |
| ASI-002 / H-004 | RESUELTO | Unicidad `(horarioId, fecha, docenteId)` + índice parcial para el legado diario. Trigger `validar_hecho`: versión +1, motivo en rectificación, franja vigente, período y revisión, institución, suplencia, fecha no futura, tardanza/retiro dentro de la franja. `CambioAsistencia` por trigger, inalterable. `ReciboAsistencia` por (institución, actor, clave) con huella: reintento devuelve el mismo recibo, otro contenido con la misma clave → 409. Lote atómico, duplicados rechazados antes de escribir. Punto único `verificarEscritura` para CierreMensual (SPEC-003); hoy no protege meses. A02, A04, A12, A14. |
| ASI-003 / H-005, H-006 | RESUELTO | `asistencias/calendario.ts`: selección por solape (`fecha<=hasta` y `fechaHasta>=desde`), recorte y deduplicación por fecha, alcance sede, prioridad 0–100, empate contradictorio → conflicto (no se adivina). Separa `administrativo` y `lectivo`. `CambioCalendario` versiona con actor; baja lógica (`activo`). `paraLicencia` para corridos/hábiles/laborables, reutilizado en `licencias/solicitudes.service.ts`, `nomenclador/reglas-licencia.service.ts`, `nomenclador/calendario.service.ts`, documentos y actas. Cambios retroactivos crean casos `CALENDARIO` para asistencias y licencias afectadas. A08, A09, A10, A19. |
| ASI-004 / H-011 | RESUELTO | `obligaciones.ts:clasificar`: licencia solo si la solicitud está autorizada (o finalizada/interrumpida/cesada con días) y alcanza la designación; pendiente ≠ autorizada. Presente/paro con licencia → conflicto y caso `ASISTENCIA`, el hecho queda intacto. Cobertura aprobada contrastada con período y revisión. Suplente con registro propio (`reemplazoDocenteId`) y conflicto si el titular figura presente con suplente. Bloqueo por docente (`bloquearDocente`) y calendario compartido entre escritores. A05, A06, A07, A15, A20. |
| ASI-005 | RESUELTO, valores provisorios | `obligaciones.ts:totales`: programadas (denominador), registradas, pendientes, presentes, ausentes, justificadas, licencias, paros, minutos reloj, horas cátedra, días, tardanza/retiro en minutos, conflictos, cobertura de datos. Ausentismo `null` si hay pendientes, conflictos o denominador 0. Filtros día…mes, agente, sede, cargo, carrera, designación con el mismo servicio. `oficial: false`. A16. |

## API

Desde el 22/12/2026, `GET /api/asistencias?fecha=AAAA-MM-DD&pagina=1` devuelve hasta 50 designaciones y agrega `pagina`, `porPagina` y `total`. Sin `pagina` se conserva la respuesta completa de la ruta anterior. La grilla del frontend usa `/api/asistencias/obligaciones`, que pagina por franja y calcula el resumen del período completo.

Prefijo `/api`, guards y permisos existentes. Nuevo permiso `asistencia.rectificar` (migración y `common/permisos.ts`).

| Método y ruta | Permiso | Uso |
|---|---|---|
| `GET asistencias/obligaciones?desde&hasta&sedeId&docenteId&designacionId&cargoId&carrera&pagina&soloConFranjaORegistro` | ver o registrar | Obligaciones con clasificación, conflictos y registro (máx. 62 días, 100 por página). Con `soloConFranjaORegistro=true`, se filtra antes de paginar. `total` cuenta las filas visibles y `resumen` conserva toda la jornada. Si se omite el filtro o se envía `false`, devuelve todas las jornadas. |
| `GET asistencias/resumen` · `GET asistencias/conflictos` | ver o registrar | Totales; solo filas con conflicto |
| `GET asistencias/:id/historial` | ver o registrar | Versiones y casos vinculados |
| `POST asistencias/lote` | registrar | `{fecha, clave, registros:[{designacionId, obligacionId, version:0, estado, tardanza, retiro, …}]}` |
| `POST asistencias/:id/rectificar` | rectificar (+ `historia.acreditar` para vincular legado) | Motivo, versión esperada; evidencia al mover de franja |
| `GET calendario` · `POST calendario/impacto` · `POST calendario` · `PATCH calendario/:id` | ver / `institucion.gestionar` | Días y eventos; vista previa de impacto; alta; edición con versión y motivo |
| `POST designaciones/:id/horarios` | `cargos.gestionar` | Nueva edición de horario con vigencia o excepción |
| `GET/POST asistencias` (anterior) | igual que antes | Compatibilidad solo si la designación tiene una única franja inequívoca |

## Frontend

### Actualización del 22/12/2026

La grilla diaria envía `version: 0` en cada alta. La selección se conserva entre páginas y al incluir o excluir jornadas sin horario. Cambiar de fecha o sede inicia una selección nueva. La vista previa reúne hasta 200 filas y permite quitar una antes de confirmar. Ante un corte, reintentar desde la misma ventana reutiliza la clave y los datos del lote. Para vincular un registro anterior se consultan las franjas libres de la persona, designación y fecha, independientemente de la página visible.

La suite `backend/test/navegador002.e2e.mjs` se ejecuta con `NAVEGADOR=1` en el laboratorio DB-008. Usa 201 designaciones sintéticas, de las cuales 100 carecen de horario. Comprueba el filtro, el guardado desde dos páginas, el reintento después de perder la respuesta del servidor y la vinculación de una franja a un registro de la página siguiente.

En la verificación local con Node 22.24.0 pasaron 510 pruebas unitarias, los 6 bloques de integración de `asistencia002.cjs`, 22 comprobaciones HTTP de `asistencia002.e2e.mjs` y 3 de Chrome de `navegador002.e2e.mjs`. También pasaron Prisma validate/generate, la compilación de Nest, TypeScript del frontend y Vite. El [perfil de rendimiento](SPEC-006_RESULTADO.md#7-cal-002--rendimiento-y-resiliencia-h-013-q04q06) midió tanto la planilla por designación como la grilla de la pantalla. Con diez clientes, el p95 de la grilla fue de 1.492 ms y superó los 800 ms propuestos. El 23/12 la consulta de novedades pasó a leer directamente los hechos del día y el p95 bajó a 717 ms. Volvieron a pasar `asistencia002` y las suites de navegador 002, 004B y 005B, además de las 511 pruebas unitarias.

### Pantallas

`pages/Asistencia.tsx`, pestañas:

- **Grilla diaria**: una fila por obligación con franja, minutos, actividad, sede, clasificación, licencia, eventos del calendario y conflictos. Carga por fila (presente/ausente/paro/sin actividad, tardanza y retiro en minutos, aviso, justificación con causa) validada igual que el servidor. **Previsualizar lote** → confirmación → envío atómico con clave idempotente que se reutiliza en reintentos. Rectificación con motivo, evidencia y versión; vinculación del registro diario anterior a una franja acreditada. Historial por registro. No ofrece "Licencia": la licencia se deriva de la autorización.
- **Conflictos**: mes, paginado, con acceso al historial.
- **Resumen mensual**: totales con denominador, cobertura y la leyenda de valores no oficiales.
- **Calendario**: `CalendarioAsistencia.tsx` por mes y sede, con vista previa de impacto antes de confirmar.

## Modelo (ER resumido)

```
Designacion 1─* EdicionHorario 1─* Horario 1─* Asistencia *─1 PeriodoDesignacion
                                                  │  └─*1 ReemplazoDocente (suplente)
                                                  ├─* CambioAsistencia   (versión, anterior/nuevo, actor)
                                                  └─* Incidencia         (ASISTENCIA, ASISTENCIA_DIARIA, CALENDARIO, CAMBIO_HORARIO)
Institucion 1─* Feriado(evento: rango, tipo, sede?, prioridad, lectivo, administrativo, activo, versión) 1─* CambioCalendario
Institucion 1─* ReciboAsistencia(actor, clave, huella, respuesta)
```

## Migración `20261219200000_asistencia_calendario`

- Añade valores de enum (`NO_APLICA`; `PARO/JORNADA/EXCEPCION`), columnas, tablas y triggers; no modifica migraciones previas.
- Cada asistencia previa conserva su ID y precisión diaria (`horarioId` nulo) y recibe una incidencia `ASISTENCIA_DIARIA` (DB-006); no se replica en franjas. La unicidad anterior `(designacion_id, fecha)` se reemplaza recién después de verificar que todo registro diario quedó con su caso, y se mantiene como índice parcial para el legado.
- Historial inicial de cada asistencia y evento. `TARDANZA`, `RETIRO` y `LICENCIA` quedan en el enum para lectura del legado; las escrituras nuevas los rechazan.
- Forward-fix: ante un problema, migración correctiva hacia adelante; la historia es inalterable por trigger.

## Reproducción

Mismo laboratorio de SPEC-001B (`backend/test/laboratorio001b.py`, contenedor `postgres:16-alpine` efímero, credenciales sintéticas). Desde la raíz, siguiendo la preparación de `docs/SPEC-001B_RESULTADO.md` (§ Reproducción local) hasta `lab copiar`:

```bash
lab nueva 11; lab backend 11 prisma validate; lab backend 11 prisma generate
lab backend 11 prisma migrate deploy
lab backend 11 prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
lab backend 11 nest build; lab backend 11 tsc --noEmit; lab backend 11 jest --runInBand
lab frontend 11 tsc -b; lab frontend 11 vite build
for i in 12 13 14 15 16 17 22 23 24; do lab nueva $i; lab backend $i prisma migrate deploy; lab backend $i ts-node --transpile-only prisma/seed.ts; done
lab backend 12 node test/asistencia002.cjs
lab backend 13 node test/ejecutar-e2e.mjs smoke
lab backend 14 node test/ejecutar-e2e.mjs secretaria
lab backend 15 node test/ejecutar-e2e.mjs ley647
lab backend 16 node test/ejecutar-e2e.mjs seguridad
lab backend 17 node test/ejecutar-e2e.mjs asistencia002
lab backend 22 node test/integridad.cjs; lab backend 22 node test/ejecutar-e2e.mjs integridad-http
lab backend 23 node test/integridad001b.cjs
```

**Actualización (A13, A18).** En la copia del laboratorio, nunca en el repositorio: se apartó la migración 16 y se usó un `schema.prisma` previo reconstruido revirtiendo exactamente lo que ella agrega (verificado con `migrate diff` sin diferencias contra las 15 migraciones) y el seed previo (horarios sin edición). Luego:

```bash
lab nueva 20; lab backend 20 prisma migrate deploy; lab backend 20 prisma generate
lab backend 20 ts-node --transpile-only prisma/seed.ts
lab sql 20 < backend/test/legado002.sql            # 2 registros diarios ambiguos
# restaurar migración 16, esquema y seed actuales; prisma generate
lab backend 20 prisma migrate deploy               # 2 incidencias ASISTENCIA_DIARIA, IDs conservados
lab backend 20 node test/asistencia002.cjs --upgrade
lab backup 20; lab nueva 21; lab restaurar 21      # conteos, huella de IDs/versiones, 53 triggers, 0 FK sin validar: idénticos
```

## Limitaciones y decisiones pendientes

| Responsable | Pendiente | Comportamiento provisional |
|---|---|---|
| Secretaría | Glosario CL/OC/J/I/D/H y columnas de la planilla modelo | Se informan magnitudes separadas; no se emiten columnas sin glosario |
| Secretaría / RR. HH. | Fórmula de incidencia (horas semanales × 4 vs. días efectivos) y equivalencia de unidades | Sin conversión automática; `oficial: false` |
| Autoridad | Régimen de días hábiles por tipo de licencia y precedencia de calendarios provinciales/institucionales | Prioridad explícita; empate contradictorio = conflicto que bloquea el cómputo hábil |
| Secretaría | Política de registro retroactivo y plazos | Se rechaza solo fecha futura y fuera de vigencia; CierreMensual llega en SPEC-003 |
| Técnico | Proyección en memoria por ventana (≤ 62 días, 100 filas por página) | Suficiente para el volumen sintético; medir con datos reales antes de producción |
| Técnico | Revisión visual en navegador de la nueva pantalla | Validada por compilación y por las suites que ejercitan los mismos contratos; falta recorrido manual |

No se usaron datos ni bases reales. Detenido antes de SPEC-003, a la espera de revisión.

## Archivos

Backend nuevos: `prisma/migrations/20261219200000_asistencia_calendario/migration.sql`, `src/modules/asistencias/{calendario,horario,obligaciones}.ts`, `src/modules/asistencias/asistencias.spec.ts`, `test/asistencia002.cjs`, `test/asistencia002.e2e.mjs`, `test/legado002.sql`.
Backend modificados para SPEC-002: `prisma/schema.prisma`, `prisma/seed.ts`, `package.json` (test:e2e), `src/arquitectura.spec.ts`, `src/common/permisos.ts`, `src/modules/asistencias/asistencias.{controller,dto,service}.ts`, `src/modules/cargos/cargos.{controller,dto,service}.ts`, `src/modules/instituciones/instituciones.controller.ts`, `src/modules/nomenclador/{calendario.service,reglas-licencia.service,calculo}.ts`, `src/modules/licencias/solicitudes.service.ts`, `src/modules/secretaria/{actas.service,documentos/documentos.service}.ts`, `test/ejecutar-e2e.mjs`.
Frontend: `src/pages/Asistencia.tsx` (reescrita), `src/pages/CalendarioAsistencia.tsx` (nuevo), `src/types/index.ts`, `src/utils/formato.ts`.
