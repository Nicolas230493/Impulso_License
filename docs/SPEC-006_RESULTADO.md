# SPEC-006 — Seguridad, calidad, rendimiento y verificación integral: resultado

**Estado: VERIFICADO EN LABORATORIO, con riesgos residuales documentados (§7).** No es una certificación de seguridad
ni de cumplimiento legal (Ley 25.326 incluida): pasar estas suites no prueba ausencia de vulnerabilidades.

Fecha: 20/12/2026. Todo se ejecutó en local, en el laboratorio efímero DB-008 (PostgreSQL 16.16 desechable en tmpfs, rol
`lic_test` sin privilegios, base nueva por prueba, guard `test/destino.cjs` antes de escribir), con datos sintéticos.
Sin push, sin despliegue, sin servicios externos (salvo `npm audit` y la consulta de documentación pública de SPEC-007).
Equipo: Intel Celeron N4020 (2 núcleos), 7,6 GB; Node 22.24.0.

## 1. Resumen

| Tema | Resultado |
|---|---|
| Matriz automática de rutas | 188 rutas desde la metadata real de Nest: todas las no públicas → 401 sin sesión; 7 públicas justificadas |
| Deny por permiso | Docente y Dirección: cada ruta que exige un permiso que no tienen → 403 |
| Objeto ajeno (IDOR) | 19 rutas con ID de otro docente → 403/404, objeto intacto |
| Defectos confirmados y corregidos | 3: comodines LIKE sin escapar (bajo); plan de importación cuadrático (medio, disponibilidad); `unzipper` Zip Slip transitivo (alto en npm audit, no alcanzable) |
| H-015 | Node 22 unificado (`.nvmrc` 22.24.0, engines `>=22.12.0 <23`, CI desde `.nvmrc`) |
| H-016 | Readiness real; CI falla si la API no queda lista; E2E con guard DB-008 en CI |
| H-013 | Revisión del 23/12 en §7. En la escala inicial cumplen la planilla paginada, la grilla diaria (p95 de 717 ms) y el Excel mensual, y se aplicó completa una planilla de 5.000 filas. En el perfil ×5, la grilla (p95 de 3,5 s) y la planilla paginada (918 ms) superan los 800 ms. |
| Tareas programadas | Exclusión entre réplicas e idempotencia por ventana (detalle en SPEC-007) |
| Backup/restore | Ensayado con hashes; RPO/RTO propuestos |

## 2. R0 — inventario

- Roles actuales (seed): ADMIN, SECRETARIA, DIRECTIVO (dirección), RRHH, REPRESENTANTE, DOCENTE; SUPERVISOR existe en la
  política de 2FA. Guards globales: Throttler → JWT (deny por defecto salvo `@Publico`) → Permisos (+ cambio de contraseña/2FA
  pendientes). Control de objeto e institución en los servicios.
- Auth: bcryptjs costo 12 con hash ficticio para tiempo uniforme; JWT HS256 con `tv` (tokenVersion); refresh rotado con
  gracia de 30 s y detección de reutilización; cookie `edu_rt` HttpOnly/SameSite=Strict/Path=/api/auth; anti-CSRF por
  cabecera `X-Requested-With`; TOTP con anti-replay y semilla cifrada; bloqueo escalonado por intentos.
- Superficie: 188 rutas (127 con permiso declarado, 54 solo autenticado, 7 públicas; tabla completa en `docs/SPEC-006_PERMISOS_POR_RUTA.md`); 7 públicas; subida de archivos
  (PDF/PNG/JPG con validación estructural, ClamAV obligatorio en producción, cifrado AES-256-GCM); importación XLSX/DOCX
  con verificación de ZIP; 6 tareas @Cron; sin integraciones salientes (sin SSRF aplicable).
- CI: `wait-on … || true` (H-016); engines admitían Node 20 (H-015); sin ESLint configurado (se mantiene `tsc --noEmit`
  como lint de tipos; incorporar ESLint queda propuesto).

## 3. SEG-001 — Autenticación y sesión (S01–S04)

| ID | Resultado | Evidencia (`seguridad006`, salvo indicación) |
|---|---|---|
| S01 | OK | Usuario inexistente y clave errónea → 401 con el mismo mensaje y tiempos comparables (~520–550 ms); 10 intentos por cuenta → 429 aunque rote la IP |
| S02 | OK | Dos refresh concurrentes del mismo cliente → 200/200; token rotado reutilizado tras la gracia → 401 y revoca la familia y los access tokens; logout global, cambio de contraseña y desactivación invalidan tokens vigentes |
| S03 | OK | Código erróneo 400; activación auditada; semilla cifrada en la base y ausente de la auditoría; login exige desafío; replay del mismo paso → 401; desactivación con clave + código |
| S04 | OK | Cookie HttpOnly + SameSite=Strict + Path=/api/auth, refresh no viaja en el cuerpo; refresh sin cabecera anti-CSRF → 403; CORS: origen ajeno sin ACAO, origen exacto con credenciales. Navegador real: `navegador004b`/`navegador005b` |

Recuperación de cuenta: no hay reset por correo (no hay envío de correos); la recuperación es administrativa
(`POST /usuarios/:id/reset-password`, permiso `usuarios.gestionar`, auditada, fuerza cambio). Pendiente de política: códigos
de recuperación de 2FA (hoy la recuperación del segundo factor es administrativa).

## 4. SEG-002 — Autorización y aislamiento (S05–S08)

- **Matriz por ruta:** `test/rutas006.cjs` lee los controladores compilados y genera método, ruta, `@Publico`, permisos
  requeridos y handler. `seguridad006` prueba cada ruta no pública sin sesión (401) y, para docente y Dirección, cada ruta
  cuyo permiso no tienen (403, antes de validar parámetros). 54 rutas quedan «solo autenticado» con control en el servicio
  (propias del usuario, catálogos, o validación de titularidad/permiso interno); las que reciben IDs se prueban con objeto
  ajeno.
- **Públicas (7):** login, login/2fa, logout, refresh, `salud/vivo`, `salud/listo` y `tareas/:nombre/ejecutar` (credencial de
  servicio en tiempo constante; sin `TAREAS_TOKEN` configurado no existe).

| ID | Resultado | Evidencia |
|---|---|---|
| S05 | OK | Docente: crear solicitud para otro agente rechazado sin efecto; PATCH/POST de usuarios y roles → 403; `institucionId`/`docenteId` extra en el cuerpo → 400 (whitelist); rol sin cambios en la base |
| S06 | OK | Legajo, licencias, saldos, planilla personal, constancias, solicitud (ver, editar, presentar, anular, partir, adjuntar, quitar adjunto, disposición) y archivo de otro docente → 403/404, versión/estado/adjuntos intactos; listados sin datos ajenos aunque se pida `docenteId` ajeno |
| S07 | OK | Secretaría cierra y no reabre; Dirección reabre y no cierra; aplicar y compensar importaciones separados (`importacion005b`); certificados confidenciales solo con `datos_sensibles.ver` (`seguridad`) |
| S08 | OK con observación | Ver S06. Observación: archivo ajeno → 403 e inexistente → 404 (revela existencia de un UUID v4 que no se puede enumerar); solicitud ajena e inexistente → 404 ambas. Riesgo bajo, documentado; unificar en 404 queda propuesto |

Mono-institución: los controles de institución se ejercitan por `institucionId` de la sesión en todas las consultas y por
triggers de integridad interinstitucional (`preparar_periodo`, `validar_hecho`), sin multi-tenancy ficticia.

## 5. SEG-003 — Datos sensibles, adjuntos, auditoría (S09–S12) y defectos corregidos

| ID | Resultado | Evidencia |
|---|---|---|
| S09 | OK tras corrección | Inyección SQL/LIKE/HTML en búsquedas de 5 módulos: sin 500 ni efectos; `%` y `_` ahora literales; paginación fuera de rango 400; sin `$queryRawUnsafe` con datos (solo savepoints con nombre fijo); frontend sin `dangerouslySetInnerHTML`; exportaciones XLSX con toda celda de texto en formato `@` y rechazo de fórmulas (`reportes/exportar.ts` `blindarHoja`, SPEC-004 D15; `informes.spec`) |
| S10 | OK | Traversal → 400 (UUID); MIME falso → 400; 11 MB → 413; `/storage` no servido; ruta interna aleatoria sin nombre original; bytes cifrados en reposo; el adaptador de almacenamiento rechaza claves con `..` o absolutas |
| S11 | OK | UPDATE/DELETE de auditoría rechazados por trigger (también tras restore); sin contraseñas, hashes bcrypt, tokens ni semillas en la auditoría; accesos a confidenciales auditados |
| S12 | OK | Sin hash/semilla/versión de token en `/usuarios`; secretos del entorno ausentes de `dist` (frontend y backend), logs del contenedor y sondas; errores sin stack |

**Defectos confirmados y corregidos**

1. **Comodines LIKE sin escapar** (bajo): `contains` de Prisma no escapa `%`/`_`; «%» devolvía todo. Sin fuga fuera de la
   institución. Corrección: `common/like.ts` en 5 servicios. Pruebas: `like.spec`, S09.
2. **Plan de importación cuadrático** (medio, disponibilidad; H-013): `codigoLibre` hacía una consulta por intento; con
   materias de prefijo común el plan crecía cuadráticamente: 500 filas → > 120 s y **HTTP 500** (timeout de transacción).
   Corrección: una consulta por prefijo, mismo resultado. 500 filas → 37,8 s; 1.000 → 78,7 s (lineal, ~79 ms/fila).
   Pruebas: `codigo-libre.spec`, perfil.
3. **`unzipper` ≤ 0.12.4** (GHSA-2756-j7rr-9464, alto en npm audit) transitivo de `exceljs`: no alcanzable (no se usa
   `WorkbookReader`), pero el paso de CI con `--audit-level=high` fallaba. Override acotado a `exceljs → unzipper@0.12.5`.

Datos sensibles: categorías presentes (DNI, CUIL, causas y certificados médicos, motivos) con enmascaramiento sin
`datos_sensibles.ver` en informes/XLSX y motivos fuera de la auditoría (suite `seguridad`). Finalidad, accesos y
**retención quedan pendientes de validación institucional/jurídica**; no se fijan plazos ni se afirma cumplimiento.
`.env`: el laboratorio rechaza copiar `.env*`; los `.env` locales no están versionados (verificado con git).

## 6. CAL-001 — Línea base, CI y calidad (Q01–Q03, Q08)

- **H-015:** `.nvmrc` 22.24.0; engines `>=22.12.0 <23` en raíz/backend/frontend y lockfiles; `preparar.mjs` exige 22;
  CI usa `node-version-file` en los cuatro jobs.
- **H-016:** `GET /api/salud/vivo` (liveness, sin dependencias) y `GET /api/salud/listo` (base, Redis si existe,
  almacenamiento, tareas atrasadas → `degradado`; 503 si falta una esencial o al cerrar). CI: `test/esperar-listo.mjs` con
  límite (sale 1 si no queda lista; probado), sin `|| true`. Nuevo job `e2e-laboratorio` que corre `ci-laboratorio.sh`: base
  y puerto propios por suite, guard DB-008, credenciales aleatorias, navegador; una suite con 0 comprobaciones cuenta como
  fallo. **No ejecutado en GitHub** (sin push): ensayado localmente con el mismo script (§9).
  Primera corrida en GitHub (21/12/2026): el paso E2E del job `backend`, que antes nunca se alcanzaba porque `npm audit`
  fallaba, encadenaba 7 suites sobre un mismo servidor; la segunda recibía 429 del límite real de logins por cuenta y 3
  suites exigían `API_URL`/`PORT`. No se relajó el límite: el job verifica readiness + smoke y `npm run test:e2e` pasa a
  usar el runner aislado (base y API nuevas por suite), igual que `e2e-laboratorio`.
- **npm audit (20/12/2026):** frontend 0; backend 0 altas/críticas tras el override; 23 moderadas y 1 baja documentadas en
  `docs/seguridad.md` (Jest solo desarrollo; `glob`/`archiver` dentro de `exceljs`). Sin `audit fix --force`.
- **Q03:** 21 migraciones desde cero; upgrade 20→21 con datos (md5 idénticos); migración nueva aditiva, ninguna histórica
  modificada; rollback = redeploy de la versión anterior (compatible) o forward-fix.
- **Q08:** teclado, foco, sesión restaurada/expirada, errores y estados de operación cubiertos por `navegador005b`; móvil y
  contraste sin prueba automatizada → pendiente de revisión manual.

## 7. CAL-002 — Rendimiento y resiliencia (H-013, Q04–Q06)

### Línea de base del 20/12/2026

`test/perfil006.mjs [chico|inicial|x5]`: genera datos rotulados PERFIL respetando todos los triggers (período inicial,
edición de horario y franjas, obligación por día) y mide con la API real y el throttler real (cada cliente virtual con su
IP detrás de un proxy local de confianza). Perfil **inicial**: 200 agentes, 700 designaciones, 150.500 asistencias, 3.000
licencias (base 296 MB, generación 357 s), 10 clientes concurrentes. Objetivos propuestos por la SPEC (no SLA): lectura
p95 ≤ 800 ms, escritura simple p95 ≤ 1,5 s, informe mensual ≤ 15 s, 0 errores inesperados.

| Escenario | n | p50 ms | p95 ms | req/s | CPU/req | Objetivo |
|---|---|---|---|---|---|---|
| Listado docentes (50/pág.) | 200 | 346 | 506 | 27,7 | 21 ms | cumple |
| Búsqueda docentes | 200 | 287 | 476 | 32,6 | 18 ms | cumple |
| Listado histórico licencias | 200 | 442 | 649 | 21,9 | 22 ms | cumple |
| **Planilla diaria de asistencia** | 200 | 2.924 | **4.267** | 3,2 | 318 ms | **no cumple** |
| Calendario 30 días | 100 | 374 | 708 | 23,5 | 34 ms | cumple |
| Panel | 100 | 190 | 275 | 49,4 | 21 ms | cumple |
| Auditoría | 100 | 99 | 157 | 94 | 12 ms | cumple |
| Alta de borrador (escritura) | 50 | 266 | 497 | 33,2 | 28 ms | cumple |
| Planilla mensual (XLSX) | 3 | 4.955 | 5.550 | — | 4,7 s | cumple (≤ 15 s) |
| IL-02 PDF | 3 | 222 | 232 | — | 0,1 s | cumple |
| Informe licencias XLSX | 3 | 827 | 1.509 | — | 0,9 s | cumple |
| Importación 5.000 filas | 1 | — | — | — | — | rechazada por tope de hoja (400 claro); plan ≈ 79 ms/fila → **> ~1.400 filas excede el timeout de 120 s** |

Errores: 0 (ningún 5xx). RSS de la API 200–440 MB. EXPLAIN ANALYZE: asistencias por día e índice
`(institucion_id, fecha)` 0,07 ms; asistencias del mes por designación con índices 0,45 ms; licencias por estado con
índice 1,8 ms; docentes y licencias por período con seq scan de 0,6–2,3 ms (tablas chicas: un índice adicional no se
justifica todavía; revisar con ×5).

**Problemas observados en la línea de base del 20/12**
- Planilla diaria de asistencia: devuelve todas las designaciones vigentes (700 → 1,5 MB) y su armado cuesta ~318 ms de CPU;
  con 10 clientes simultáneos hay cola en el único hilo. Propuesta: paginar/filtrar por sede o curso y seleccionar campos.
- Planilla mensual: ~4,7 s de CPU que bloquean el hilo; con varias simultáneas afecta a todos. Propuesta: trabajo
  asíncrono con progreso o worker.
- Plan de importación: transacción de ensayo única con timeout 120 s; lotes > ~1.400 filas fallan en este hardware.
  Propuesta: plan asíncrono por lotes con progreso, conservando la huella.
- Perfil ×5 no ejecutado (la generación inicial tomó 6 min en este equipo); el script lo admite.

### Revisión del 22/12/2026

Mismo equipo, Node 22.24.0, PostgreSQL 16.16 en DB-008 y datos sintéticos. La generación de 200 agentes, 700
designaciones, 150.500 asistencias y 3.000 licencias llevó 574 s. La base ocupó 296 MB al inicio y 311 MB tras
ensayar la importación. Los tiempos incluyen la respuesta HTTP. El perfil de lectura usa diez clientes y el de
Excel usa uno. Las lecturas se hicieron sin escrituras concurrentes de usuarios.

| Operación | Solicitudes | p50 en ms | p95 en ms | Solicitudes/s | Errores HTTP |
|---|---:|---:|---:|---:|---:|
| Planilla diaria, 50 designaciones por página | 200 | 432 | 689 | 21,6 | 0 |
| Grilla diaria de la pantalla, hasta 100 obligaciones por página | 100 | 1.024 | **1.492** | 9,1 | 0 |
| Planilla mensual XLSX, marzo de 2026 | 3 | 1.917 | 2.275 | 0,5 | 0 |

- **Planilla diaria.** La nueva opción de paginación cumple el objetivo de 800 ms. Sin `pagina`, la ruta anterior
  mantiene la respuesta completa. Los 4.267 ms históricos corresponden a esa respuesta completa.
- **Grilla por obligación.** La primera medición de esta pantalla dio 3.148 ms de p95 en 30 solicitudes. La última
  dio 1.492 ms en 100 solicitudes. **Sigue por encima de los 800 ms propuestos**. La grilla calcula los conflictos y
  totales de toda la jornada antes de paginar. Se comparte una agenda por proceso durante un máximo de 30 s solo si
  coinciden institución, sede, año e instantánea de PostgreSQL en lecturas `RepeatableRead`. Las escrituras pueden
  reducir la reutilización. Las asistencias, licencias y suplencias se consultan en cada petición. Se compararon las
  2.117 filas con la consulta general del 10/03/2025, 10/03/2026 y 15/03/2026, sin diferencias.
- **Excel mensual.** La agrupación por designación evita recorrer toda la lista por cada docente. Los tres archivos
  se generaron por debajo de 15 s. Sigue pendiente medir varias exportaciones simultáneas.
- **Importación.** La hoja de 5.000 filas de datos y 237.368 bytes se analizó en 7,6 s. La vista previa de las
  primeras 300 filas llevó 20,0 s y su aplicación parcial 49,5 s. El reintento con la misma clave recuperó el
  mismo recibo y dejó 4.700 filas pendientes. El proceso de la API alcanzó 971 MiB de memoria residente.
  Esta prueba cubre la lectura de todo el archivo y la aplicación del primer bloque. Falta medir el proceso hasta
  completar los 17 bloques y revisar memoria y tiempos de espera del servidor antes de desplegar.
- **Cierre del lote.** En otra base se completaron 500 filas en dos confirmaciones, 300 en modo parcial y
  200 en modo atómico, sin pendientes. El servidor rechazó con 409 la primera solicitud de aplicar las 500 de una
  vez. Con otras pruebas en ejecución, la primera aplicación tardó 68,3 s. En esa corrida del perfil chico, los
  p95 fueron 955 ms en la planilla paginada, 717 ms en la grilla y 1.116 ms en el Excel. Los tiempos dependen
  de la carga del equipo. Para reproducir ese ensayo en una base nueva usar `chico 10 --foco`.
- **Reproducción.** En una base DB-008 recién migrada y sembrada, ejecutar `node test/perfil006.mjs inicial 10 --solo-generar`
  mediante el lanzador del laboratorio. En la misma base ejecutar `inicial 10 --reutilizar --foco` una sola vez para
  incluir la importación. Usar `inicial 10 --reutilizar --lecturas` para comparar resultados y repetir las mediciones
  de asistencia. Queda pendiente el perfil ×5.

### Revisión del 23/12/2026

Mismo equipo (Celeron N4020, 2 núcleos, 7,6 GB), Node 22.24.0, PostgreSQL 16.16 en DB-008 y la escala inicial.
La generación llevó entre 264 y 317 s. Cada medición se hizo en una base recién generada.

| Operación | Solicitudes | p50 en ms | p95 en ms | Solicitudes/s | Errores HTTP |
|---|---:|---:|---:|---:|---:|
| Planilla diaria, 50 designaciones por página | 200 | 322 | 521 | 29,2 | 0 |
| Grilla diaria, antes del cambio | 100 | 758 | 1.301 | 11,8 | 0 |
| Grilla diaria, después del cambio | 100 | 354 | **717** | 23,6 | 0 |
| Planilla mensual XLSX, 1 cliente | 2 | 1.577 | 2.013 | 0,6 | 0 |
| Planilla mensual XLSX, 3 clientes simultáneos | 6 | 3.148 | 3.685 | 0,9 | 0 |
| Planilla mensual XLSX, 5 clientes simultáneos | 10 | 5.341 | 5.633 | 0,9 | 0 |

- **Grilla por obligación.** `test/perfil-grilla.mjs` mide la proyección en un hilo y registra el tiempo de cada
  consulta. Con la agenda en memoria, la proyección tardaba unos 100 ms. El JavaScript usaba unos 25 ms y el resto
  era espera de la base. La consulta de novedades partía de las 700 designaciones del año y evaluaba un `OR` de tres
  `EXISTS` correlacionados por cada una: 110 ms por llamada. Ahora se consultan directamente las asistencias del día,
  los reemplazos vigentes y las licencias del período, cada una con su índice, y se agrupan por designación. Las
  tres consultas suman unos 11 ms y la proyección bajó a 55 ms. Las licencias de cada designación se ordenan por
  solicitud en ambas rutas. `--lecturas` comparó la grilla con la consulta general el 10/03/2025, el 10/03/2026 y
  el 15/03/2026, sin diferencias (705, 706 y 706 filas). **Cumple el objetivo de 800 ms.**
- **Excel mensual simultáneo.** Las exportaciones no corren en paralelo: el rendimiento queda en 0,9 por segundo y
  cada cliente adicional espera al anterior. Con cinco simultáneas, el p95 fue de 5,6 s, dentro de los 15 s. La API
  llegó a 693 MB de memoria residente.
- **Importación completa.** `--pendientes` aplicó la planilla de 5.000 filas hasta el final: 16 bloques de 300 en modo
  parcial y un último bloque de 200 en modo atómico. El lote quedó `APLICADO` con las 5.000 filas. Validar y aplicar
  todos los bloques llevó 1.140 s (19 min), sin contar los 6,6 s del análisis inicial. El tiempo de cada bloque
  crece con las filas ya aplicadas: validar pasó de 15,6 a 25,9 s y aplicar, de 37,8 a 59,0 s. Ninguna petición
  superó los 60 s. La API alcanzó un pico de 1.195 MB de memoria residente y terminó en 873 MB.
- **Crecimiento por bloque.** La planilla sintética crea una materia distinta por fila y todos los códigos comparten
  los mismos 16 caracteres (`UC---UNIDAD-SINT…`). Así, `codigoLibre` y la búsqueda de la materia por nombre recorren
  todas las materias ya creadas. Con `--materias=40`, que reparte 3.000 filas entre 40 materias como una planilla
  real, el tiempo quedó estable: validar tardó entre 13,3 y 13,5 s y aplicar entre 32,2 y 32,8 s en los bloques 2 a 9.
  El lote completo tardó 443 s, contra 610 s con una materia por fila, y la memoria llegó a 718 MB. Se probó resolver
  `codigoLibre` en PostgreSQL con tandas de candidatos y `NOT EXISTS`. Resultó más lento que el código actual a partir
  de unas 1.500 materias con el mismo prefijo (28,6 s contra 20,0 s para validar el bloque 7), así que se descartó.
- **Pendientes.** El servidor necesita margen para picos de 1,2 GB por importación de 5.000 filas. No se midieron
  importaciones simultáneas.

**Perfil ×5 (23/12/2026).** 1.000 agentes, 3.500 designaciones, 752.500 asistencias y 15.000 licencias. La base
ocupó 1.424 MB y la generación llevó 1.580 s. Lecturas con diez clientes y Excel con uno:

| Operación | Solicitudes | p50 en ms | p95 en ms | Solicitudes/s | Errores HTTP |
|---|---:|---:|---:|---:|---:|
| Planilla diaria, 50 designaciones por página | 200 | 723 | **918** | 13,5 | 0 |
| Grilla diaria, primera corrida | 100 | 1.450 | 2.284 | 6,1 | **5** |
| Grilla diaria, con espera de conexión | 100 | 1.510 | **3.524** | 5,7 | 0 |
| Planilla mensual XLSX, marzo de 2026 | 3 | 10.410 | 11.459 | 0,1 | 0 |

- **Errores 500 corregidos.** En la primera corrida, 5 solicitudes de la grilla fallaron con `P2028`: la transacción
  `RepeatableRead` esperaba más de los 2 s que Prisma concede por defecto para obtener una conexión del pool. La
  grilla y la evaluación de cierres esperan ahora hasta 10 s (`maxWait`), igual que la importación. Bajo carga, la
  solicitud tarda más en lugar de fallar. La comparación con la consulta general no mostró diferencias (3.505 y
  3.506 filas por día).
- **Rendimiento a ×5.** Una jornada tiene 3.506 filas, cinco veces más que en la escala inicial. La grilla calcula el
  resumen y los conflictos de toda la jornada en el único hilo de Node antes de paginar, así que con diez clientes
  hay cola. Para cumplir 800 ms a esta escala habría que calcular el resumen aparte o filtrar la grilla por sede o
  turno. La planilla mensual tardó 11,5 s, por debajo de los 15 s. El script renueva la sesión
  cada 8 minutos porque el token de acceso dura 15 y el lote completo tarda más.
- **Reproducción.** En una base nueva generada con `--solo-generar`, ejecutar `inicial 10 --reutilizar --pendientes` para el
  Excel simultáneo y la importación completa, y `inicial 10 --reutilizar --lecturas` para la grilla. El desglose de la
  grilla se obtiene con `node --cpu-prof test/perfil-grilla.mjs 30` sobre la misma base. Para la importación con
  materias repetidas usar `chico 10 --reutilizar --pendientes --filas=3000 --materias=40`.

**Resiliencia (Q06):** tareas programadas con lease y unicidad por ventana (dos instancias, caída con lease vencido,
reintentos 5/10/20 min con tope 3, catch-up y atrasos — `tareas007`); importación idempotente por clave y huella
(`importacion005b`); errores de tareas en una línea sin stack ni PII; sin keep-alive artificial.

## 8. CAL-003 — Backup y restauración (Q07)

Procedimiento: `pg_dump -Fc` de la base + copia de los objetos (cifrados) + **`CLAVE_CIFRADO` respaldada aparte** en el
gestor de secretos; versión de esquema = `_prisma_migrations`. Ensayo `respaldo006` (base sembrada con adjuntos ficticios):
78 tablas idénticas en conteo y md5, 0 FK sin validar, 92 triggers, objetos idénticos por SHA-256 y cada fila de
`archivos` con su objeto, auditoría inalterable tras restaurar, API operativa. Con una clave distinta los adjuntos fallan
cerrado (500 «verificación de integridad», sin bytes). A escala (perfil inicial, 296 MB): dump 6,4 s (13 MiB), restore
13,8 s, conteos y md5 de 150.500 asistencias idénticos. RPO/RTO propuestos en `docs/RUNBOOK_STAGING.md` §7 (a validar
institucionalmente). Ningún dump sale del laboratorio; se borra al cerrarlo.

## 9. Regresión completa (Q02)

Corrida final con el mismo script del nuevo job de CI (`NAVEGADOR=1 bash backend/test/ci-laboratorio.sh`): laboratorio
nuevo, Node 22.24.0, `prisma validate/generate`, `nest build`, `vite build`, base nueva migrada (21) y sembrada por suite.

| Suite | ✔ | ✘ | | Suite | ✔ | ✘ |
|---|---|---|---|---|---|---|
| smoke | 49 | 0 | | documentos004 | 34 | 0 |
| seguridad | 52 | 0 | | importacion005b | 16 | 0 |
| ley647 | 41 | 0 | | seguridad006 | 17 | 0 |
| secretaria | 42 | 0 | | tareas007 | 10 | 0 |
| asistencia002 | 16 | 0 | | navegador004b (Chrome) | 2 | 0 |
| cierre003 | 27 | 0 | | navegador005b (Chrome) | 15 | 0 |

**12/12 suites, 321 comprobaciones, 0 fallas; ninguna omitida.** Además: Jest 506/506 (28 suites), `tsc` backend y
frontend OK, build del frontend OK; `contenedor007` 5/5, `respaldo006` 1+4, upgrade 20→21 OK, perfil chico e inicial sin
5xx (ejecutados aparte en el laboratorio). No ejecutadas en esta corrida: `integridad-http` (requiere `integridad.cjs`
previo; última corrida OK en SPEC-005B) y `importacion005.cjs` (I22, sin cambios de esquema que lo afecten).
Concurrencia PostgreSQL cubierta por `importacion005b` (claves simultáneas), `tareas007` (dos instancias) y `seguridad`
[16] (edición concurrente).

## 10. Matriz RF-01..16

Estado = verificado por pruebas automatizadas en este ciclo; no implica validación normativa ni institucional.

| RF | Requisito | Estado | Evidencia principal |
|---|---|---|---|
| RF-01 | Padrón de agentes | Verificado | smoke, secretaria; S06/S09 (`seguridad006`) |
| RF-02 | Designaciones múltiples | Verificado | secretaria, asistencia002; triggers de período (perfil respeta `periodo_inicial`) |
| RF-03 | Altas/bajas con instrumento e historial | Verificado | secretaria, importacion005b; `RevisionPeriodo` |
| RF-04 | Carreras, planes, unidades | Verificado | secretaria, importacion005b; `codigoLibre` corregido |
| RF-05 | Control de carga horaria (32 hs) | Verificado técnicamente; referencia normativa pendiente | asistencia002 (`carga_temporal`) |
| RF-06 | Asistencia por fecha/horario | Verificado; grilla diaria con p95 de 717 ms con 10 clientes (3,5 s en ×5) | asistencia002, navegador002; perfil §7 |
| RF-07 | Licencias, paros, feriados | Verificado | ley647, cierre003 |
| RF-08 | Licencias por designación, artículos, instrumentos | Verificado | ley647 |
| RF-09 | Historial de licencias y documentos | Verificado | ley647, seguridad; S06 |
| RF-10 | Planillas mensuales y cierres | Verificado | cierre003; S07 (cierre ≠ reapertura); planilla mensual XLSX p95 de 2,3 s |
| RF-11 | IL-01 | Verificado | documentos004 |
| RF-12 | IL-02 | Verificado | documentos004; perfil (PDF 0,2 s) |
| RF-13 | Constancias de servicios | Verificado | documentos004; S06 (constancia ajena 403) |
| RF-14 | Importación controlada | Planilla de 5.000 filas aplicada completa en 17 bloques (19 min) | importacion005b, navegador005b; §7 |
| RF-15 | Usuarios, roles, trazabilidad, datos sensibles | Verificado; retención/finalidad pendientes de validación jurídica | seguridad, seguridad006 (S01–S12), matriz de rutas |
| RF-16 | Reportes, filtros, búsquedas, exportaciones | Verificado tras corrección LIKE | seguridad006 S09, documentos004, perfil |

## 11. Archivos

Nuevos: `backend/src/common/like.ts`, `backend/src/modules/{salud,tareas}/*`, `backend/src/modules/archivos/almacenamiento.ts`,
migración `20261227100000_ejecuciones_tarea`, `backend/Dockerfile`, `backend/.dockerignore`, `backend/test/{rutas006.cjs,
seguridad006.e2e.mjs, tareas007.e2e.mjs, contenedor007.e2e.mjs, perfil006.mjs, respaldo006.mjs, esperar-listo.mjs,
ci-laboratorio.sh}`, specs unitarias (`like`, `almacenamiento`, `calendario-tareas`, `codigo-libre`), `deploy/staging/*`,
`docs/RUNBOOK_STAGING.md`. Modificados: servicios con búsqueda (5), `importacion.service.ts` (`codigoLibre`),
`archivos.service.ts` (adaptador), 4 servicios con @Cron, `app.module.ts`, `config/entorno.ts`, `ejecutar-e2e.mjs`,
`.github/workflows/ci.yml`, engines/lockfiles, `.nvmrc`, `scripts/preparar.mjs`, README, `.env.example`, `docs/seguridad.md`.
