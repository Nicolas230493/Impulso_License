# SPEC-001B · Resultado de la verificación local

19/12/2026 · Impulso License · rama `main` · base `3eef46dd66fae29caaed694b93c38cdb00379bee`

## Decisión

**Cierre técnico propuesto. Aceptación institucional pendiente.** Los tramos permiten distinguir cobertura incompleta de cambios de atributos. Una solicitud mantiene un solo cómputo. Las rectificaciones preservan la versión aprobada y las constancias previas. Se incorporó la bandeja de conciliación y se reprodujo el fallo de Smoke. No se autoriza producción ni se inició SPEC-002.

La acreditación de datos reales sigue pendiente. Cuando falta el contexto histórico del cargo, la aplicación identifica y bloquea el uso definitivo. La bandeja permite acreditar el primer contexto con el cargo y la materia documentados, la disposición de alta y la referencia a la evidencia. La base comprueba la propuesta revisada y conserva el registro anterior. Para referencias interinstitucionales incompatibles se exige una corrección de origen. Se conserva el estado pendiente hasta que exista evidencia. No se infirió historia a partir de la asignación de hoy.

### Resultado final

Se verificaron los **28 escenarios B01–B28**. En la ejecución final hubo **0 fallos, 0 omisiones y 0 bloqueos** en las pruebas enumeradas. Los intentos previos y sus correcciones se detallan más abajo.

| Verificación | Resultado final |
|---|---|
| Jest | 448/448 en 21/21 suites |
| Aislamiento del laboratorio | 3/3 pruebas Python |
| Smoke en dos bases nuevas | 49/49 y 49/49 |
| Secretaría, Ley 647 y Seguridad | 40/40, 41/41 y 52/52 |
| Integridad | T01–T13, controles HTTP, legado, concurrencia con dos conexiones y reversión transaccional aprobados |
| PostgreSQL 16 | 15/15 migraciones en instalación limpia, actualización sintética y dos restauraciones verificadas |
| Compilación y esquema | Nest, Vite, TypeScript en ambos proyectos, validación y generación de Prisma aprobados. Comparación del esquema sin diferencias. |

En total se contaron 231 comprobaciones E2E entre las cuatro suites, incluyendo ambas ejecuciones de Smoke. La prueba adicional de integridad por HTTP usa aserciones directas y terminó con código 0. La matriz B01–B28 referencia estas pruebas y no se suma a sus totales.

### Punto de partida y alcance

Al retomar había 27 archivos modificados (613 inserciones y 220 eliminaciones contra HEAD), 21 entradas sin seguimiento en `git status -sb` y 13 migraciones locales. La base Git contiene nueve. Las tres de SPEC-001, el informe anterior y parte de 001B estaban sin confirmar, incluida la migración 13. Se conservaron las trece. La línea base de esta reanudación pasó 442 pruebas en 21 suites, incluidas cuatro pruebas de tramos ya presentes. El informe de SPEC-001 había registrado 438 en 20 suites. No se reconstruyó un supuesto commit intermedio ni se hizo checkout.

Se usaron exclusivamente fixtures sintéticos locales y un contenedor nuevo. Sin push, deploy, servicios externos del sistema, expedientes reales, cambios a bases existentes ni rotación de credenciales. Los números de línea siguientes corresponden al árbol de trabajo de la verificación. Las rutas de módulos parten de `backend/src/modules/`.

| ID | Resultado | Evidencia principal |
|---|---|---|
| DB-005 | RESUELTO para proyección y bloqueo preventivo | `cargos/tramos.ts:16–74`, `licencias/solicitudes.service.ts:36,175,399–412,536`, `secretaria/documentos/documentos.service.ts:81–123,193–222,272–346,490`, B01–B12 |
| DB-006 | RESUELTO en el circuito sintético | `cargos/conciliacion.service.ts:23–135`, `cargos/incidencias.ts:26–66`, `secretaria/importacion/importacion.service.ts:91–116,180–285`, B13–B17. La prueba de legado acredita el primer contexto y conserva el previo. Los vínculos interinstitucionales incompatibles se rechazan. |
| DB-007 | RESUELTO en entornos independientes | `backend/test/smoke.e2e.mjs:165–179`, `primer-ingreso.mjs:27–49`, `seguridad.e2e.mjs:130–149`, B22–B23 |
| DB-008 | RESUELTO en el laboratorio local | `backend/test/laboratorio001b.py:9–149`, `destino.cjs:1–13`, `test_laboratorio001b.py:5–43`, B20–B21. Alcance externo sin verificar. |
| DB-009 | RESUELTO en laboratorio | `backend/test/preflight-001b.sql:1–25`, `migracion-001.sh:1–80`, `recuperacion-001b.sh:1–31` y `ejecutar-e2e.mjs:1–49`. Instalación, actualización, restauración y regresión en B18, B19, B24–B27. |
| H-001 | RESUELTO técnicamente en los casos probados | Fuente canónica, segmentación, acreditación explícita del legado y casos pendientes protegidos. Ver también `backend/test/legado001b.cjs:9–32`. |
| H-002 | RESUELTO dentro de la institución | `cargos/vigencia.ts:29–74`, migración 11 líneas 114 en adelante, `backend/test/integridad.cjs:58–84`, B24 |
| H-010 | RESUELTO en el modelo | `backend/prisma/schema.prisma:1331–1366`, migraciones 10–12, B25. La institución debe asignar planes y ofertas reales. |
| H-012 | RESUELTO para constancias nuevas | `secretaria/documentos/documentos.service.ts:272–346`, `backend/prisma/schema.prisma:1368–1382`, B10 y B25. Se conserva contenido lógico y hash. No se archiva el PDF. |

## Modelo y consumidores

```mermaid
erDiagram
  Institucion ||--o{ Docente : registra
  Docente ||--o{ Designacion : ocupa
  Designacion ||--|{ PeriodoDesignacion : conserva
  PeriodoDesignacion ||--o{ RevisionPeriodo : documenta
  OfertaAcademica o|--o{ PeriodoDesignacion : contextualiza
  SolicitudLicencia ||--o{ SolicitudDesignacion : afecta
  Designacion ||--o{ SolicitudDesignacion : vincula
  SolicitudLicencia ||--o| CoberturaAprobada : congela
  Docente ||--o{ ConstanciaEmitida : acredita
  Institucion ||--o{ Incidencia : administra
  ImportacionLote ||--o{ ImportacionItem : contiene
  ImportacionItem o|--o{ Incidencia : origina
  PeriodoDesignacion o|--o{ Incidencia : motiva
  SolicitudLicencia o|--o{ Incidencia : requiere
  Incidencia ||--|{ CambioIncidencia : registra
```

**Proyección.** El vínculo existente no tiene rango propio. Se intersectan las fechas civiles inclusivas de la solicitud con cada vigencia y la ventana consultada. Se ordenan inicios y finales más un día. En cada frontera se retiran bajas y se incorporan altas. Cero períodos activos da `SIN_COBERTURA`, más de uno da `SOLAPAMIENTO` y una fuente incompleta da `SIN_ACREDITAR`. Se conserva cada límite aun con atributos idénticos. El barrido cuesta O(p log p) para p períodos. El extremo abierto queda limitado por la consulta. Se rechazan rangos invertidos o mayores de 36.600 días. La zona horaria no desplaza las columnas DATE.

**Ejemplo sintético.** Del 10 al 20 de marzo se proyectan 10–15 (interino, 12 h, 6 días) y 16–20 (titular, 18 h, 5 días). El mismo agente con una segunda designación sigue teniendo una solicitud de 11 días corridos. `completa` y `requiereRevision` son independientes. Si los atributos cambian, se pueden inspeccionar ambos tramos. Hasta confirmar la regla aplicable, se bloquea la decisión que exige una única clasificación y la emisión ambigua. No hay prorrateo ni nueva fórmula para saldos, horarios o haberes.

**Lecturas y escrituras.** El inventario extenso está en [SPEC-001_RESULTADO](SPEC-001_RESULTADO.md#inventario-de-acceso). Los puntos relevantes para 001B son los siguientes.

| Consumidor | Contrato observado o actualizado |
|---|---|
| `cargos/cargos.service.ts:88–100,119–226` y `cargos/vigencia.ts:29–74` | Corte operativo, alta, rectificación, horarios y baja. Bloqueo por docente, revisión esperada dentro de la transacción, GiST contra solapamientos, auditoría y barrido de carga. La rectificación idéntica devuelve 409. La baja retroactiva conserva las decisiones. El cese ordinario sigue el circuito existente. |
| `autorizaciones/autorizaciones.service.ts:135–194`, `licencias/circuito.service.ts:71–141,283–317,372–410` | La autorización final y las altas directas leen con bloqueo e insertan una cobertura por solicitud. Las derivadas conservan su identidad. Se mantiene la versión optimista de la solicitud. |
| `nomenclador/reglas-licencia.service.ts:54–102,144–195`, `licencias/solicitudes.service.ts:275–327,545–575` | La simulación inicial usa una revista por designación. La decisión definitiva contrasta la revista presentada con todos los tramos. El saldo continúa regido por el catálogo y por la solicitud. |
| `asistencias/asistencias.service.ts:16–64`, `reemplazos/reemplazos.service.ts:57–145` | Consulta diaria y escritura de asistencia con bloqueos ordenados. El reemplazo comprueba la cobertura al crear y activar. La importación mensual no genera asistencias diarias. |
| `reportes/reportes.service.ts:22–46,71–100`, `docentes/docentes.service.ts:173–186` | Listas operativas por estado y fechas. El historial de licencias conserva el cómputo de la solicitud. No constituyen versiones emitidas. |
| `secretaria/documentos/il.ts:75–149`, `licencias/disposiciones.service.ts:74–102,131–136` | IL mantiene mes de inicio, fin de RM y fin concedido separados. El PDF se bloquea ante cobertura ambigua. La disposición utiliza el cargo, la materia y la revista de la cobertura aprobada. Si falta esa evidencia se rechaza su regeneración. |
| `secretaria/importacion/analisis.ts:53–126`, `importacion.service.ts:180–285,360–426` | Filas agrupadas por DNI válido con originales protegidos. Las altas sin fecha quedan pendientes. Las correcciones con evidencia conservan los demás conflictos. La aplicación es atómica por ítem. |

La cobertura aprobada conserva los tramos en JSON con identificadores y revisiones. Las proyecciones recalculadas no son editables. Una rectificación guarda el período anterior, revisa dependencias y crea incidencias y avisos genéricos sin reescribir decisiones, importes ni constancias. Una corrección compensatoria debe volver a pasar por el servicio y quedar auditada. No se automatizaron ajustes económicos ni se reconstruyeron horarios históricos. La identificación del agente y algunos rótulos de catálogo en documentos regenerados siguen dependiendo de la ficha disponible.

## API y pantallas

Todas las rutas llevan prefijo `/api`. El servidor obtiene la institución del actor.

| Operación | Resultado |
|---|---|
| `GET solicitudes/:id` | `coberturaLaboral[]`, `coberturaAprobada` cuando existe y `revisionPendiente`. El detalle muestra la consulta y la versión aprobada. |
| `GET secretaria/documentos/planilla-mensual/tramos?anio=2026&mes=3&pagina=1` | 50 designaciones por página, fechas, días, fuente y advertencia. Requiere `reportes.ver`. Se incluyen licencias y asistencias cuya vigencia quedó fuera del mes. |
| `GET secretaria/documentos/docentes/:id/constancias?corte=2026-03-31&pagina=1` | 20 emisiones por página. Compara revisiones modificadas, nuevas y fuera del corte. Acceso propio o `docentes.ver`. Las antiguas sin fuentes se muestran sin comparación. |
| `GET conciliacion?clase=FECHAS&estado=PENDIENTE&pagina=1` | Bandeja por institución, 50 casos, últimos diez cambios por caso. Requiere `docentes.gestionar`. |
| `GET` y `POST conciliacion/diagnostico?cursor=…` | Vista previa de 100 períodos por página y registro explícito respectivamente. Las incidencias de archivo surgen al analizar el lote. Repetir la misma fuente conserva su huella. |
| `POST conciliacion/:id/decision` | `version`, `accion`, `motivo`, `evidencia` y `propuesta` opcional al revisar un período. Acciones REVISAR, RESOLVER, DESCARTAR y REABRIR. Para cerrar se exige evidencia. Para cerrar o reabrir se exige `historia.acreditar`. Aplicar un período requiere además `cargos.gestionar`. Con `Institucion.dobleRevision` el autorizante debe ser otra persona. |
| `PATCH secretaria/importaciones/:id/items/:itemId` | Corrección o descarte con `evidencia`. La interfaz envía `version` para detectar una vista obsoleta. `filaAlta` y `altaConfirmada` identifican la fecha individual. Los clientes anteriores deben incluir evidencia. |

Para LEGADO, la propuesta de revisión admite `cargoAcreditado`, `materiaAcreditada` y `carreraAcreditada`. El cargo y la disposición son obligatorios, y se exige la materia si hay espacio curricular asociado. Los campos históricos se transcriben de una fuente autorizada. El sistema conserva el motivo y los identificadores del revisor y el autorizante. La fecha de vigencia, el momento del registro y la fecha de decisión se conservan por separado.

Las pantallas están en `frontend/src/pages/Conciliacion.tsx:23–131`, `Tramos.tsx:14–44`, `Secretaria.tsx:15–46,100–125,250–310`, `solicitudes/SolicitudDetalle.tsx:136–152` y `docentes/DocenteDetalle.tsx:303–348`. La asignación de permisos en una instalación existente corresponde a su administrador. No se asignan por migración. El ADMIN de demostración recibe el catálogo completo en el seed.

## Migraciones y recuperación

La expansión conserva los IDs anteriores. La migración 13, `20261219160000_cobertura_conciliacion/migration.sql:1–120`, añade revisión laboral inicial 1, doble revisión, cobertura aprobada, incidencias y cambios. Las FK, la huella única por institución, el incremento de versión y los triggers de inmutabilidad resguardan la evidencia. La migración 14, `20261219170000_evidencia/migration.sql:1–46`, añade versión y original de ítem, protege lotes e ítems y controla pertenencia de nuevas vinculaciones, cambios y decisiones. La vista `conflictos_vinculo` permite contar las incompatibilidades previas sin descartarlas. La migración 15, `20261219180000_acreditar_legado/migration.sql:1–33`, sustituye el trigger de protección de contexto para admitir exclusivamente la primera acreditación de una fuente nula o heredada. La función coteja la propuesta del cambio anterior, el período y su versión, el instrumento, el autorizante y los identificadores estables. Mantiene protegidos el origen y la fecha de registro. No cambia los archivos de las migraciones anteriores. Las comprobaciones SQL complementan el diff de Prisma.

1. En un entorno autorizado futuro, tomar respaldo completo, detener escritores y probar la recuperación en otra base. Antes de 001B ejecutar `backend/test/preflight-001b.sql` después de las doce migraciones de SPEC-001. Revisar conteos de intervalos, vínculos, lotes, estados, ofertas, instrumentos y FK. Ante conflictos conservar los registros en revisión. No aplicar un endurecimiento destructivo.
2. En el ensayo sintético desde las nueve primeras migraciones, dos designaciones y dos períodos previos produjeron tres períodos tras completar dos veces. Se detectaron fechas incompatibles, solapamiento y atributos sin confirmar. La migración 11 rechazó el primer intento. Con datos explícitos del fixture se aplicaron 11 y 12. Los períodos p y q sobrevivieron. Antes de 13 se agregó una constancia y un ítem en conflicto. Después de 14 y 15 permanecieron tres períodos sin contexto acreditado, una constancia con su contenido y hash y un ítem en conflicto con original desconocido. Cero coberturas reconstruidas artificialmente. La consulta previa devolvió 3 períodos, 3 contextos pendientes, 3 sin oferta, 3 sin instrumento y ningún vínculo incompatible. Una propuesta incompleta se rechazó con 400. La acreditación de uno de esos períodos conservó su contexto previo en la revisión y el hash de la constancia. Se rechazaron escrituras directas antes y después de acreditar.
3. Una instalación nueva aplicó las 15 migraciones mediante Prisma. La actualización adversa usa los SQL en orden para comprobar la reversión transaccional. No usa `db push`. El registro original de ítems antiguos queda nulo, y la revisión inicial no certifica el pasado. Los pendientes se revisan por fuente antes de darles uso definitivo.
4. Se ejecutó `pg_dump -Fc` y `pg_restore --exit-on-error --single-transaction` en dos bases del laboratorio. Coincidieron conteos y resúmenes de filas completas ordenadas por ID de 9 períodos, 3 revisiones, 17 incidencias, 20 cambios y 1 cobertura aprobada. Se verificaron 40 triggers no internos, cero FK sin validar y cero vínculos incompatibles. Una segunda restauración con la migración 15 comparó 7 incidencias, 10 cambios, 1 revisión, 3 períodos, 0 decisiones, 1 constancia y 1 fila de importación, con los mismos 40 triggers. La instalación limpia confirmó las tres restricciones de intervalo y atributos y siete triggers específicos de las migraciones de integridad. En un incidente real, conservar el original, comparar estados y movimientos posteriores y preparar una migración correctiva hacia adelante antes de cambiar de base. No se promete una reversión destructiva de la historia.

### Recuentos SQL después de las pruebas

| Base sintética | Observaciones al terminar |
|---|---|
| 13 · Integridad 001B | Una solicitud anulada y una autorizada, una cobertura aprobada y tres revisiones de períodos. Quedaron 17 incidencias pendientes con 20 cambios registrados. El ensayo incluye una reapertura deliberada. |
| 14 · Regresión de integridad | Dos planes y cuatro ofertas. Una incidencia de dependencias quedó pendiente después de rectificar una vigencia. |
| 15 · Secretaría | Tres filas aplicadas con sus tres originales, cero asistencias diarias y cuatro incidencias pendientes, una por identidad y tres por fechas. |

Los pendientes pertenecen a los casos sintéticos de revisión. El resultado esperado es conservarlos visibles sin resolverlos por inferencia.

## Smoke y controles negativos

En una copia temporal se usó el archivo de Smoke de HEAD (`git show HEAD:backend/test/smoke.e2e.mjs`) con el adaptador de ingreso separado, una base nueva y el comando `lab backend 1 node test/ejecutar-e2e.mjs smoke`. La traza redactada fue `comprobación 48, esperado 401, observado 200, 47 OK, 1 fallo, salida 1`. El usuario había rotado la cookie en el mismo contexto. `auth/auth.service.ts:27,220–225` acepta una solicitud concurrente dentro de 30 segundos. El archivo de prueba y el contrato de autenticación ya estaban presentes en HEAD. La reproducción actual se hizo contra el backend en curso. El informe de SPEC-001 registra además la ejecución histórica.

Se mantuvo la comprobación 403 sin encabezado CSRF, se comprobó 200 en la ventana permitida y se exigió el 401 original después de la gracia configurada más 250 ms. El problema era la expectativa temporal del arnés. Un límite de ingreso por IP distinto (10 por minuto) podía interrumpir la preparación. Se reservan hasta tres ingresos por usuario y se espera una ventana cuando corresponde. Seguridad abre una ventana independiente antes de comprobar el bloqueo y los 429. No se cambiaron los límites ni se reintentaron aserciones fallidas.

El ejecutor inicia una API de prueba en loopback, verifica disponibilidad vía `GET /api/auth/me` con 401, acota la espera de arranque y registra recuentos y ubicaciones de error. Las bases 3 y 6 dieron 49/49 cada una. La repetición final de Smoke en las bases 21 y 22 volvió a dar **49/49 en cada una**, con salida 0. Secretaría en la 15 dio 40/40, Ley 647 en la 16 dio 41/41 y Seguridad en la 20 dio 52/52. Se ejecutaron los archivos completos con sesiones y bases independientes. No se ejecutó la secuencia compartida de CI `npm run test:e2e`.

## Aislamiento y seguridad preventiva

La búsqueda por rutas en el árbol, el índice, el historial Git local accesible y nombres temporales identificó `.env` y `backend/.env` locales con modo 0664. Solo los dos ejemplos aparecen en las rutas del historial. Se revisaron los nombres de archivos de configuración, CI, compose, scripts de semilla, conexiones, tests y artefactos locales. El escaneo de patrones de URL y claves en código e informes indicó ejemplos sintéticos en las pruebas y la construcción de la URL del laboratorio. No se abrieron los archivos de entorno reales ni se copiaron sus valores. No se inspeccionaron registros externos, artefactos remotos de CI, capas históricas de imágenes, copias de terceros ni volúmenes ajenos. No hay evidencia local nueva de exposición. No puede descartarse el acceso de terceros a la copia informada en SPEC-001. El responsable debe verificar los permisos locales y esos ámbitos antes de desplegar, y rotar credenciales si confirma exposición.

Se usó un directorio privado de modo 0700, lista positiva, dependencias locales filtradas, enlaces internos recreados, entorno de aplicación construido desde cero, almacenamiento temporal, red exclusiva y datos PostgreSQL en tmpfs. El rol propietario de la base `lic_test` carece de superusuario, creación de roles y creación de bases. El administrador del contenedor solo prepara las bases nuevas, su marca y el rol. El guard verifica el contenedor etiquetado, loopback, puerto publicado, URL exacta y marca en el catálogo antes de migrar, restaurar o probar. Las pruebas negativas incluyen marcador ausente, rol privilegiado, host, puerto, usuario, base y parámetros ajenos, un archivo simulado y un enlace. El análisis de archivos del proyecto excluye `.env*`. No se agregaron credenciales ni respaldos al repositorio.

**Limpieza confirmada.** Tras detener PostgreSQL y retirar la red, la primera consulta de Docker todavía devolvió un contenedor con la marca de la prueba. La comprobación posterior por marca y por nombre dio cero contenedores y cero redes. Se ajustó el control para esperar la eliminación automática hasta diez segundos y seguir fallando si queda algún recurso. Se probó la espera con respuestas simuladas y se repitió el ciclo de creación y cierre con un contenedor vacío. El cierre devolvió código 0. Se verificó la eliminación de ambos directorios privados, incluidos el respaldo sintético, las credenciales de prueba y la copia de trabajo temporal.

## Matriz de verificación

Se usan las abreviaturas T para `backend/src/modules/cargos/tramos.spec.ts`, B para `backend/test/integridad001b.cjs`, A para `backend/test/integridad.cjs` y S para `backend/test/secretaria.e2e.mjs`. Los códigos de la matriz son escenarios, no pruebas unitarias adicionales.

| Caso | Comprobación | Evidencia |
|---|---|---|
| B01 | Una licencia de 11 días, dos períodos de 6 y 5 días | T y B líneas 34–47 |
| B02 | Día dentro de un período | T líneas 15–21 |
| B03 | Fronteras contiguas y atributos iguales sin perder procedencia | T líneas 15–21 |
| B04 | Año, mes y 29 de febrero, incluidas dos revisiones del mes | T líneas 21–34 |
| B05 | Fin abierto recortado por la solicitud | T líneas 21–26 |
| B06 | Hueco visible, superposición, legado y rechazo de autorización y planilla | T y B líneas 34–47 |
| B07 | Dos vínculos y un cómputo de 11 días | B líneas 34–47 |
| B08 | Dos clientes Prisma, autorización detrás del bloqueo del escritor. La cobertura guarda la nueva carga | B líneas 57–70 |
| B09 | Recorte retroactivo sin alterar decisión ni días, una incidencia y un aviso | B líneas 71–81 |
| B10 | Hash del PDF y constancia inmutables, comparación por revisión | A líneas 42–60 |
| B11 | Anulación repetida rechazada, una transición y cero avisos adicionales | B líneas 48–54 y Smoke |
| B12 | Planilla sintética con totales y cero asistencias inferidas | S y recuento SQL posterior |
| B13 | DNI y fecha ambiguos bloqueados. La fecha no elimina el problema de identidad | S y pruebas de normalización e importación |
| B14 | Dos diagnósticos y reenvío del mismo archivo sin duplicar casos | B líneas 83–90 y S |
| B15 | Dos autorizantes, una confirmación y un 409 | B líneas 107–112 |
| B16 | Excepción inyectada en auditoría tras la modificación. Se revierten fila, estado y versión | B líneas 101–106 |
| B17 | 403 sin permiso y 404 fuera de institución, doble revisión y reapertura | B líneas 93–118 y S |
| B18 | Instalación nueva y actualización con constancia, ítem previo e IDs | `migracion-001.sh` y Prisma |
| B19 | Repetición del completado y rechazo controlado de contradicciones | `migracion-001.sh:23–47` |
| B20 | Guard cerrado ante destino y marcador incorrectos | `test_laboratorio001b.py` |
| B21 | Exclusión de archivo sensible simulado y enlace | `test_laboratorio001b.py` |
| B22 | Dos Smoke limpios | 49 + 49 comprobaciones |
| B23 | 429 en autenticación y refresh, controles de permisos y CSRF | Seguridad y Smoke |
| B24 | Dos altas simultáneas de 20 h con bloqueo configurado. Solo una confirma | A líneas 59–84 |
| B25 | Dos planes, cuatro ofertas y constancias independientes | A líneas 42–60 y 86–112 |
| B26 | Restauración en base nueva, igualdad por tabla y controles SQL | Ensayo de recuperación |
| B27 | Secretaría, Ley 647 y Seguridad | 40/40, 41/41 y 52/52 por separado |
| B28 | Repetición de rectificación y recálculo, sin doble escritura ni segundo aviso | B líneas 71–81 y 101–112 |

### Ejecuciones y diagnóstico de fallos intermedios

Se usaron Node 22.24.0, PostgreSQL 16.16 Alpine, Prisma 6.19.3 y TypeScript 5.9.3 en el backend. Las 448 unitarias finales se distribuyen en 21 suites. La diferencia frente a 438 es de seis pruebas de tramos, tres entradas de DNI ambiguo y una asignación duplicada. Se mantuvieron las comprobaciones preexistentes. También pasaron las tres pruebas Python de aislamiento y cierre. Prisma validó y generó el cliente y la comparación no detectó diferencias. El backend pasó Nest y TypeScript. El frontend pasó TypeScript y Vite. Quedaron advertencias por la configuración Prisma en package.json, anotaciones de dependencias y el tamaño del paquete principal de Vite.

| Intento | Observado | Corrección y verificación |
|---|---|---|
| Smoke inicial | 47 aprobadas, 1 fallida | Espera acotada por la gracia de rotación, ver sección Smoke |
| Secretaría inicial | 33 aprobadas, 2 fallidas | La fila se marcaba APLICADO antes de asociar su entidad. Ahora la toma transaccional comprueba la versión y la escritura final almacena estado y vínculo juntos. En una base nueva pasaron 38 pruebas, tres filas conservaron su original y se midieron cero asistencias. Se sumaron dos negativas de evidencia y versión. |
| Integridad HTTP | El helper intentaba leer JSON de una respuesta 204 | Manejo de cuerpo vacío y repetición completa con salida 0 |
| Jest en sandbox restringido | 441 aprobadas y 7 fallidas en subprocesos de seed y pruebas locales de clamd | Se repitió en el entorno Docker autorizado con el mismo código de pruebas, sin cambiar límites ni eliminar controles. |
| Jest tras añadir verificación de reemplazos | 447 aprobadas y una fallida. El doble de la transacción carecía de bloqueo y lectura de períodos | Se completó el fixture en `licencias/flujo.spec.ts:103–125`. Se conservó el conflicto esperado y se verificó la lectura. Dos ejecuciones posteriores dieron 448/448. |

### Reproducción local

Desde la raíz, con Bash, Docker local, rsync, Python 3.12, dependencias de ambos proyectos ya instaladas y la imagen local `postgres:16-alpine`. El ejemplo utiliza un directorio nuevo por ejecución. npm solo instala el binario Node en ese directorio. La instalación offline aquí no encontró los metadatos, y se completó con `--prefer-offline`. El script del laboratorio requiere Linux x64. Se usan los binarios de los scripts de package.json directamente con la ruta aislada.

```bash
set -euo pipefail
umask 077
R="$PWD"
python3 -B "$R/backend/test/test_laboratorio001b.py"
L="$(mktemp -d /tmp/lic001b.XXXXXXXX)"
cd "$L"
npm install --ignore-scripts --no-audit --no-fund --no-save --prefer-offline node-linux-x64@22.24.0
lab() { python3 -B "$R/backend/test/laboratorio001b.py" "$@"; }
lab copiar "$R"
lab crear
lab nueva 1
lab backend 1 prisma validate
lab backend 1 prisma generate
lab backend 1 prisma migrate deploy
lab backend 1 prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
lab backend 1 nest build
lab backend 1 tsc --noEmit
lab backend 1 jest --runInBand
lab frontend 1 tsc -b
lab frontend 1 tsc --noEmit --incremental false
lab frontend 1 vite build
bash "$R/backend/test/migracion-001.sh" 9
lab backend 9 node test/legado001b.cjs
for i in 2 3 4 5 6 7 8; do
  lab nueva "$i"
  lab backend "$i" prisma migrate deploy
  lab backend "$i" ts-node --transpile-only prisma/seed.ts
done
lab backend 7 node test/integridad.cjs
lab backend 7 node test/ejecutar-e2e.mjs integridad-http
lab backend 8 node test/integridad001b.cjs
lab backend 3 node test/ejecutar-e2e.mjs smoke
lab backend 6 node test/ejecutar-e2e.mjs smoke
lab backend 4 node test/ejecutar-e2e.mjs secretaria
lab backend 5 node test/ejecutar-e2e.mjs ley647
lab backend 2 node test/ejecutar-e2e.mjs seguridad
bash "$R/backend/test/recuperacion-001b.sh" 8 10
for i in 8 10; do
  lab sql "$i" < "$R/backend/test/preflight-001b.sql"
done
lab cerrar
cd "$R"
```

Después de verificar el cierre se retira únicamente el directorio privado creado en esta ejecución. Si se interrumpe el ensayo, conservar su ruta hasta cerrar desde ese mismo directorio. Nunca reutilizar el nombre de una base externa.

## Decisiones pendientes

| Responsable | Confirmación requerida | Comportamiento provisional |
|---|---|---|
| Secretaría y autoridad emisora | Clasificación en IL y planillas cuando cambian revista u horas | Mostrar tramos y bloquear la emisión ambigua sin dividir automáticamente el documento |
| RR. HH. y autoridad de licencias | Baja durante una licencia, alcance parcial, cómputo por agente o cargo | Conservar la decisión aprobada ante una rectificación, abrir revisión y mantener las reglas vigentes |
| Institución | Alcance de 32 horas, excepciones y unidades | Aplicar política configurable institucional, advertir sin bloqueo por defecto |
| Administración institucional | Quién puede acreditar y cuándo exigir segunda firma | Permiso explícito, historial y doble revisión configurable |
| Responsable de seguridad | Acceso a archivos locales y posibles copias históricas | Verificación antes de producción |

No se realizó una prueba interactiva de navegador, validación de formatos oficiales, migración de datos reales ni prueba con roles PostgreSQL separados de propietario y aplicación.

**Siguiente paso recomendado.** Revisar con Secretaría y RR. HH. el ejemplo de marzo y los casos pendientes de la tabla. Registrar la decisión sobre documentos y cómputos, verificar el alcance de la copia previa de entorno y obtener la aceptación del propietario. El inicio de SPEC-002 requiere autorización explícita.


## Estado Git y archivos

Se mantuvo la rama y el commit de partida, sin preparar cambios en el índice. El estado final reúne trabajo previo y de esta reanudación. Son 39 archivos seguidos modificados (907 inserciones, 267 eliminaciones) y 31 sin seguimiento, incluidos los tres documentos de especificación recibidos. El inventario muestra la diferencia acumulada contra HEAD. Los archivos de entrada y el informe de SPEC-001 se conservaron.

### Modificados

- `backend/prisma/schema.prisma`
- `backend/prisma/seed.ts`
- `backend/src/common/permisos.ts`
- `backend/src/common/prisma-exception.filter.ts`
- `backend/src/main.ts`
- `backend/src/modules/asistencias/asistencias.service.ts`
- `backend/src/modules/autorizaciones/autorizaciones.service.ts`
- `backend/src/modules/cargos/cargos.controller.ts`
- `backend/src/modules/cargos/cargos.dto.ts`
- `backend/src/modules/cargos/cargos.module.ts`
- `backend/src/modules/cargos/cargos.service.ts`
- `backend/src/modules/docentes/docentes.service.ts`
- `backend/src/modules/licencias/circuito.service.ts`
- `backend/src/modules/licencias/disposiciones.service.ts`
- `backend/src/modules/licencias/flujo.spec.ts`
- `backend/src/modules/licencias/solicitudes.service.ts`
- `backend/src/modules/nomenclador/reglas-licencia.service.ts`
- `backend/src/modules/reemplazos/reemplazos.service.ts`
- `backend/src/modules/secretaria/documentos/documentos.service.ts`
- `backend/src/modules/secretaria/documentos/il.ts`
- `backend/src/modules/secretaria/importacion/analisis.ts`
- `backend/src/modules/secretaria/importacion/constancia.ts`
- `backend/src/modules/secretaria/importacion/importacion.service.ts`
- `backend/src/modules/secretaria/importacion/importacion.spec.ts`
- `backend/src/modules/secretaria/importacion/planilla-mensual.ts`
- `backend/src/modules/secretaria/normalizacion.ts`
- `backend/src/modules/secretaria/secretaria.controller.ts`
- `backend/src/modules/secretaria/secretaria.dto.ts`
- `backend/src/modules/secretaria/secretaria.spec.ts`
- `backend/test/primer-ingreso.mjs`
- `backend/test/secretaria.e2e.mjs`
- `backend/test/seguridad.e2e.mjs`
- `backend/test/smoke.e2e.mjs`
- `frontend/src/pages/Secretaria.tsx`
- `frontend/src/pages/docentes/DesignacionModal.tsx`
- `frontend/src/pages/docentes/DocenteDetalle.tsx`
- `frontend/src/pages/solicitudes/SolicitudDetalle.tsx`
- `frontend/src/types/index.ts`
- `frontend/src/utils/permisos.ts`

### Sin seguimiento

- `SPEC-001B_CIERRE_INTEGRIDAD_BASE_DE_DATOS.md`
- `SPEC-001_INTEGRIDAD_BASE_DE_DATOS.md`
- `SPEC_AUDITORIA_SISTEMA_LICENCIAS.md`
- `backend/prisma/migrations/20261219100000_vigencia/migration.sql`
- `backend/prisma/migrations/20261219110000_integridad/migration.sql`
- `backend/prisma/migrations/20261219120000_referencias_laborales/migration.sql`
- `backend/prisma/migrations/20261219160000_cobertura_conciliacion/migration.sql`
- `backend/prisma/migrations/20261219170000_evidencia/migration.sql`
- `backend/prisma/migrations/20261219180000_acreditar_legado/migration.sql`
- `backend/src/modules/cargos/conciliacion.service.ts`
- `backend/src/modules/cargos/incidencias.ts`
- `backend/src/modules/cargos/tramos.spec.ts`
- `backend/src/modules/cargos/tramos.ts`
- `backend/src/modules/cargos/vigencia.spec.ts`
- `backend/src/modules/cargos/vigencia.ts`
- `backend/test/destino.cjs`
- `backend/test/ejecutar-e2e.mjs`
- `backend/test/integridad-http.mjs`
- `backend/test/integridad.cjs`
- `backend/test/integridad001b.cjs`
- `backend/test/laboratorio001b.py`
- `backend/test/legado001b.cjs`
- `backend/test/migracion-001.sh`
- `backend/test/preflight-001b.sql`
- `backend/test/recuperacion-001b.sh`
- `backend/test/test_laboratorio001b.py`
- `docs/SPEC-001B_RESULTADO.md`
- `docs/SPEC-001_RESULTADO.md`
- `frontend/src/pages/Conciliacion.tsx`
- `frontend/src/pages/Tramos.tsx`
- `frontend/src/pages/docentes/HistorialLaboral.tsx`
