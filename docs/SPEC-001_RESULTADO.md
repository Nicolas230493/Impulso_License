# SPEC-001 · Integridad de la base de datos

Impulso License · 19/12/2026 · rama `main` · base `3eef46dd66fae29caaed694b93c38cdb00379bee`

**Decisión de salida — abierta para revisión.** La implementación es local. Se usaron solo bases efímeras y registros sintéticos. No se habilita el uso institucional ni se inicia SPEC-002.

## Resultado por hallazgo

Las rutas de módulos parten de `backend/src/modules/`. M1, M2 y M3 designan los archivos `migration.sql` de `backend/prisma/migrations/20261219100000_vigencia`, `20261219110000_integridad` y `20261219120000_referencias_laborales`.

| Hallazgo | Estado técnico | Cambios y evidencia | Límite |
|---|---|---|---|
| H-001 | Parcial | `cargos/vigencia.ts:10-65`, `cargos/cargos.service.ts:118-217`, M2 líneas 1–113. Períodos inclusivos, exclusión GiST, proyección heredada, historial inmutable, bloqueo de borrado, reingreso y corte. | La conciliación de legados requiere evidencia. Los consumidores que agrupan varios períodos en una fila aún necesitan una definición para intervalos con cambio de atributos. |
| H-002 | Resuelto en el ámbito institucional probado | M2 líneas 114–140, `cargos/vigencia.ts:28-65`, `secretaria/importacion/importacion.service.ts:321-375`, `backend/test/integridad.cjs:56-80`. Bloqueo por docente y barrido de cambios, incluidas excepciones. | El umbral de 32 es provisional. Otros ámbitos y equivalencias requieren definición. |
| H-010 | Resuelto en el modelo | `backend/prisma/schema.prisma:1321-1358`, M2 líneas 25–58, M3 líneas 1–41. Dos planes y dos cursos coexistentes, con asociación de oferta por período. | Falta cargar y conciliar planes reales. El alta de catálogos versionados se probó mediante Prisma. No se añadió un editor de planes. |
| H-012 | Resuelto para nuevas emisiones | `secretaria/documentos/documentos.service.ts:239-288`, `backend/prisma/schema.prisma:1359`, M2 líneas 20–27. Cada emisión se conserva como registro independiente, con plantilla, corte, emisor, datos y SHA-256. | Se conserva el contenido lógico y la huella, sin archivar el PDF. El formato oficial y los datos personales de fechas anteriores requieren validación documental. |

## R0 y diferencias con AUD-001

Se verificaron Git, Node declarado, Prisma, las nueve migraciones previas y los consumidores. Al inicio solo estaban sin seguimiento las dos especificaciones. Se utilizó Node 22.24.0 aislado en lugar del Node 26 anfitrión. PostgreSQL 16 Alpine se inició en un contenedor exclusivo con puerto aleatorio de loopback. La copia inicial del backend incluyó por error el archivo local de entorno. Se eliminó de la copia antes de ejecutar Prisma o la aplicación, sin abrirlo. Solo se usaron variables sintéticas.

* La semilla original creaba designaciones sin períodos en `backend/prisma/seed.ts:237`. La importación mensual también creaba períodos anidados. Revisar únicamente las escrituras directas omitía ese camino.
* Ya existían `Curso` con división, turno y ciclo y una revista fijada al presentar la solicitud. Se reutilizan ambos. Una carrera por sí sola no identifica un plan ni una oferta.
* La fecha de importación se usaba como alta cuando faltaba evidencia. Las filas sin alta quedan en el lote y se confirma cada fecha antes de crear vigencias. Se eliminó el recorte automático de horas de las constancias.
* El valor `activa` era persistente y se combinaba con el estado laboral actual. La consulta diaria histórica ya usa el período incluso tras una baja. La fecha de baja trabajada es inclusiva, coherente con las comparaciones originales. La marca proyectada no avanza con el reloj y no sirve para filtrar historia.
* El contrato de autenticación tiene gracia de rotación de 30 segundos en `auth/auth.service.ts:27,220-225`. La prueba de humo espera 401 de inmediato en `backend/test/smoke.e2e.mjs:172`. El fallo se reprodujo también en el commit original. No se cambió autenticación.

## Modelo y reglas

```mermaid
erDiagram
  Institucion ||--o{ Docente : registra
  Institucion ||--o{ ReglaCarga : configura
  Docente ||--o{ ExcepcionCarga : recibe
  Usuario ||--o{ ExcepcionCarga : autoriza
  Docente ||--o{ Designacion : ocupa
  Cargo ||--o{ Designacion : identifica
  Designacion ||--o{ Horario : distribuye
  Designacion ||--|{ PeriodoDesignacion : conserva
  PeriodoDesignacion ||--o{ RevisionPeriodo : documenta
  Carrera ||--o{ PlanEstudio : versiona
  PlanEstudio ||--o{ PlanUnidadCurricular : integra
  EspacioCurricular ||--o{ PlanUnidadCurricular : participa
  PlanUnidadCurricular ||--o{ OfertaAcademica : ofrece
  Sede ||--o{ OfertaAcademica : aloja
  Curso ||--o{ OfertaAcademica : identifica
  OfertaAcademica o|--o{ PeriodoDesignacion : contextualiza
  Docente ||--o{ ConstanciaEmitida : acredita
  Usuario ||--o{ ConstanciaEmitida : emite
```

Las fechas civiles se validan sin hora. Una baja nula deja el intervalo abierto. Se mantiene el entero del esquema previo para las horas cátedra. Los cargos no se convierten en horas. El servicio toma `FOR UPDATE` sobre la fila del docente de la institución dentro de la transacción. El trigger repite el bloqueo para escrituras anidadas. En aislamiento READ COMMITTED el segundo escritor observa el primero antes de decidir. La exclusión impide compartir el día límite dentro de la misma designación. Los escritores de administración, importación y rectificación pasan por `guardarPeriodo`. El seed usa inserción anidada y los mismos controles de la base.

Se configura `ReglaCarga` por institución, fecha inicial y final, umbral y bandera de bloqueo. Los huecos usan 32 y advertencia. La función `carga_temporal` considera comienzos y días posteriores a cada fin, incluidas reglas y excepciones. La advertencia se registra con la auditoría de la operación. Cambiar una regla no reescribe cargas históricas. Las reglas se administran en base por personal autorizado. No se expuso un parámetro para evadir controles.

## Conciliación y despliegue futuro

1. Antes de aplicar, probar el respaldo completo y su restauración en otra base. Revisar permisos del propietario para instalar `btree_gist`. Fallar de forma segura si no está disponible. El proveedor cloud no fue consultado.
2. Ensayar primero M1 en una copia aislada. La función `completar_vigencias()` reconstruye rangos documentados sin período, con origen `proyeccion_legacy`. Solo toma revista y horas de la proyección actual para un intervalo único abierto con fechas coincidentes. Marca el contexto como heredado. Las constancias señalan atributos sin acreditar. Los intervalos cerrados sin atributos, múltiples, contradictorios y faltantes quedan para conciliación. No se deduce plan ni comisión.
3. Consultar los conteos y revisar identificadores únicamente en el entorno autorizado. Conservar las evidencias de cada decisión. Repetir la función antes del endurecimiento. M2 toma bloqueo exclusivo y cancela la transacción si persisten conflictos. El despliegue automático de todas las migraciones seguidas sobre datos desconocidos no es apropiado. Preparar la entrega por fases. Si Prisma registra una migración fallida, comprobar primero su reversión transaccional antes de marcarla como revertida.
4. M3 controla las relaciones con sede y carrera, registra el permiso específico sin asignarlo y protege el contexto. Tras regenerar el cliente, verificar restricciones, índices, recuentos, historial y flujos de lectura. Evitar ejecutar una versión anterior que escriba fechas por separado.
5. Para volver atrás, detener escrituras y restaurar el respaldo verificado en una base separada con el binario compatible. Conciliar las altas y emisiones posteriores al respaldo antes de conmutar. Para conservar datos nuevos, preferir otra migración correctiva. No borrar períodos, revisiones ni documentación emitida. No usar reset ni db push. No se ensayó una restauración operativa.

```sql
SELECT problema,count(*) FROM conciliacion_laboral GROUP BY problema;
SELECT problema,count(*) FROM conciliacion_academica GROUP BY problema;
SELECT count(*) FROM periodos_designacion WHERE "ofertaId" IS NULL;
SELECT count(*) FROM periodos_designacion WHERE contexto->>'fuente'='legacy';
SELECT conname,contype,confdeltype FROM pg_constraint
WHERE conrelid='periodos_designacion'::regclass;
```

El ensayo desde las nueve migraciones produjo seis períodos, sin conflictos estructurales después de M1. Los seis quedaron sin oferta asignada y con procedencia heredada. El ensayo adverso creó dos designaciones y dos períodos previos, detectó contradicción, solapamiento y atributos pendientes. M2 se detuvo. Con las fechas y atributos explícitos del fixture quedaron tres períodos, incluidos ambos identificadores anteriores, y cero conflictos. La repetición no duplicó datos. La FK de períodos pasó de Cascade a Restrict. El historial de revisiones, planes, ofertas y emisiones rechaza actualización, eliminación y truncado. No se inspeccionaron registros reales.

## Cambios de API y pantalla

| Operación bajo `/api` | Contrato |
|---|---|
| GET designaciones | `docenteId` UUID, `activas=true` y `corte=AAAA-MM-DD`. Se conserva la lista con sus períodos. |
| POST designaciones y PUT designaciones/:id | Alta con primer período. Edición de un período único requiere `motivoCambio`. Para otra identidad de cargo o materia se crea otra designación. |
| POST designaciones/:id/periodos | Alta y baja opcional, revista explícita, horas para docencia horaria, instrumentos y oferta opcional coherente. |
| PUT designaciones/:id/periodos/:periodoId | Rectificación con motivo y revisión inmutable. DELETE conserva la ruta y responde 403. |
| GET designaciones/carga/:id | ID del docente, `desde` y `hasta` opcional. Devuelve máximo y avisos del intervalo. |
| POST designaciones/excepciones/:id | ID del docente, desde, hasta, motivo e instrumento opcional. ADMIN requiere cargos.gestionar. DIRECTIVO requiere carga.excepcion, sin concesión automática. |
| PATCH secretaria/importaciones/:id/items/:itemId | `filaAlta` y `altaConfirmada` acreditan una sola fila pendiente. |
| POST secretaria/documentos/docentes/:id/constancia | `corte` y `vistaPrevia` opcionales. La consulta recalculada no emite. Cada emisión tiene un ID nuevo. Se conserva la restricción de legajo propio o permiso de consulta. |

Se añadieron historial, corte, reingreso, motivo y avisos en la ficha, fecha de consulta y vista previa documental, y corrección por fila en Secretaría. No se ensayó la interacción en un navegador. Las respuestas de negocio distinguen entrada inválida, permiso insuficiente, objeto no visible y conflicto. Se eliminó el volcado de metadatos Prisma del registro de errores.

## Verificación reproducible

Los nombres de bases se generaron exclusivamente en el contenedor temporal. Se excluyeron las variables del usuario y los archivos de entorno del proyecto de la ejecución. Usar en una copia aislada las dos URL de PostgreSQL apuntando al mismo destino desechable y `NODE_ENV=test`. Para E2E usar credenciales sintéticas, secreto JWT y clave de cifrado efímeros, CORS de loopback y un puerto local reservado. No reutilizar datos ni secretos de un ambiente real.

| Paso | Comando o procedimiento | Resultado observado |
|---|---|---|
| Línea base | `git status -sb`, `git rev-parse HEAD`, `node -v`, `docker run --rm` con PostgreSQL 16 y `npm install --no-save --ignore-scripts node-linux-x64@22` en el directorio temporal | Node 22.24.0, PostgreSQL 16.16, btree_gist 1.7. Las dependencias de ambos proyectos se copiaron para el ensayo. |
| Prisma | `prisma validate`, `prisma generate`, `prisma migrate deploy` desde backend | Pasaron. Al principio faltaba DATABASE_URL_MIGRACIONES y luego ts-node en PATH. Se corrigió el entorno de prueba. Durante el desarrollo M2 falló por delimitadores SQL, se comprobó la reversión, se corrigió el archivo nuevo y se usó `prisma migrate resolve --rolled-back 20261219110000_integridad` solo en la base efímera. Se repitió desde cero. |
| Comparación | `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code` | Sin diferencias detectables por Prisma en la instalación limpia y en la actualización. Los triggers y las exclusiones se probaron además en PostgreSQL. |
| Backend | `npm run build`, `npm run lint:types`, `npm test -- --runInBand` | Inicial 432/432 en 19 suites. Final 438/438 en 20 suites. Build y tipos pasaron. |
| Frontend | `npm run build`, `node_modules/.bin/tsc --noEmit --incremental false` | Pasaron tras corregir un cierre JSX. Advertencias de empaquetado de dependencias. |
| T01–T13 | En una base nueva de nombre spec001_test_ seguido de dígitos, ejecutar las migraciones, `prisma db seed` y `node test/integridad.cjs` | Pasaron las pruebas de servicios y restricciones. Dos clientes Prisma independientes. La prueba unitaria de cese del servicio simula la cancelación de licencias, que se ejercitó además en Ley 647. |
| T02, T03, T05, T06, T09, T10 por HTTP | Sobre esa misma base y API local compilada, `node test/integridad-http.mjs` | Pasó con respuestas 400, 403, 409, corte histórico y máximo de 33. |
| T14–T15 | `PG_SPEC_CONTAINER=impulso001-… bash backend/test/migracion-001.sh` desde la raíz | Pasaron actualización, rechazo deliberado de conflictos, repetición y preservación de claves. La instalación por Prisma aplicó las doce migraciones. |
| T16 | `node dist/main.js`, scripts `node test/<suite>.e2e.mjs` en procesos aislados | Ley 647 y Secretaría pasaron. Se conservó la prueba de importación con una expectativa nueva de conciliación y confirmación por fila. La prueba de humo tiene el fallo anterior de rotación. Seguridad pasó en una base nueva con pausas en la preparación y una ventana separada antes de comprobar los límites. Las ejecuciones previas encontraron HTTP 429 y una discrepancia en el caso 18 al compartir esa ventana. |

Se ejecutaron los cuatro E2E por separado. La ejecución consecutiva inicial recibió 429 en autenticación en las cuatro suites. Para la repetición se usó un adaptador de espera temporal con `node -r` en el entorno de pruebas. Se pausaron los inicios de sesión de preparación al aproximarse al límite por minuto. No se cambiaron los límites, las respuestas ni las aserciones de autenticación. Los resultados con pausas no equivalen a una ejecución verde del comando agregado de CI.

### Evidencia funcional

* **T01–T05 y T10.** Se probó alta el 29/02/1996, cese el 01/04, jornada de marzo, reingreso al día siguiente y rectificación. Se rechazaron baja invertida, día límite compartido, intento de borrado y segundo intervalo concurrente. Quedó la revisión anterior.
* **T06–T09.** Se midieron 20+12, 20+13, intervalos sin cruce, una incorporación futura y dos altas de 20 horas con bloqueo. Solo una transacción confirmó. Ni el total ni el conteo aumentaron por la operación rechazada. Una excepción cubrió únicamente su vigencia. Se probaron ambos roles autorizados y el rechazo al directivo sin permiso y al motivo vacío.
* **T11–T13.** Una asignación al primer plan se conservó al crear el segundo. Se probaron dos comisiones por versión y una sede externa rechazada. El corte de la constancia omitió bajas posteriores. Se comprobó que la vista previa no inserta, el hash coincide con el PDF y la segunda emisión no modifica la primera. No se archivaron documentos médicos.
* **T14–T16.** Ver conciliación y tabla de comandos. Se mantiene pendiente la equivalencia del formato oficial con las plantillas originales. No se automatizaron pruebas de navegador, recuperación operativa ni una migración de datos institucionales.

## Riesgos y decisiones pendientes

* Validar con el instituto la unidad horaria, la fecha inclusiva, la autoridad e instrumento de excepción, el tratamiento de vigencias que cambian durante una licencia y los totales de planillas con varios períodos. El alcance implementado es institucional por docente. Se interpretó la preferencia por combinar alternativas como conciliación sin asignar fechas ficticias y autorización condicionada para los dos perfiles.
* La designación conserva identidad y vínculos estables. Cambiar de cargo, sede o materia implica una nueva designación. No se reconstruyen horarios anteriores que no estaban versionados. Los legados sin evidencia quedan identificados. Las constancias conservan lo conocido al emitir, sin reconstruir cambios históricos de nombre del agente.
* Las planillas agregadas que exhiben un solo juego de atributos toman el primer período que cruza la ventana. El servicio de licencias no divide automáticamente los cambios de revista dentro de la solicitud. Acreditar estos casos antes de cerrar H-001. La conciliación integral, feriados, cierres y validaciones IL siguen fuera de alcance.
* La activación de restricciones exige revisar tamaño, locks y privilegios de la base de destino. La prueba utilizó el propietario de la base. No se validaron roles PostgreSQL separados de aplicación y dueño.
* Los cambios no incluyen dependencias del proyecto, servicios externos, push, despliegue ni modificaciones de bases existentes. El cliente Prisma se generó solo en aislamiento. Antes de ejecutar la versión modificada en otro entorno de prueba se requiere regenerarlo para ese esquema.


## Inventario de acceso

Índice estático reproducible de modelos, relaciones, DTO y consumidores temporales. Las líneas identifican referencias para revisión, incluidas lecturas por relación y transformaciones. Las coincidencias de tipos o texto no implican una consulta. Se omiten dependencias, artefactos generados y pruebas de este índice.

Los escritores de designaciones y de períodos se encuentran en Cargos, importación y seed. Los horarios se crean anidados o se reemplazan si no hay coberturas. Cargos mantiene cursos y espacios. Estructura e importación mantienen carreras. Los scripts administrativos y los servicios de autorización, asistencia, licencias, reportes y notificaciones consumen sus vínculos. Los informes IL priorizan la revista guardada de la solicitud.

| Archivo | Modelos o relaciones | Líneas de acceso o uso temporal |
|---|---|---|
| `backend/src/common/permisos.ts` | Designacion, Curso | 14 |
| `backend/src/modules/asistencias/asistencias.dto.ts` | Designacion | 6 |
| `backend/src/modules/asistencias/asistencias.service.ts` | Designacion, Horario, Curso | 13, 16, 19, 23–24, 27, 35, 37, 45–48, 56–57 |
| `backend/src/modules/autorizaciones/autorizaciones.service.ts` | Designacion, Curso | 135, 191 |
| `backend/src/modules/cargos/cargos.controller.ts` | PeriodoDesignacion, Designacion, Curso | 3, 21–25, 33, 35–36, 38–42, 44–46, 48–49, 51, 54–58, 61, 65, 69 |
| `backend/src/modules/cargos/cargos.dto.ts` | PeriodoDesignacion, Designacion, Horario, Curso, EspacioCurricular, Carrera | 3, 6, 17, 27–29, 35, 48, 53–54, 58–62, 65, 68–69, 75–76, 79, 82 |
| `backend/src/modules/cargos/cargos.service.ts` | PeriodoDesignacion, Designacion, Horario, Curso, EspacioCurricular, Carrera | 7, 32, 37–38, 40–41, 46, 49–50, 52–53, 58–63, 65, 69, 71, 74–75, 79, 81–84, 87, 89–92, 119, 121, 124, 127–129, 131, 133–136, 140–143, 145–148, 151–152, 154–162, 164, 167, 169–170, 175–177, 181–182, 185, 197–198, 202–206, 209, 212, 215 |
| `backend/src/modules/cargos/vigencia.ts` | PeriodoDesignacion, Designacion, Curso, EspacioCurricular, Carrera, OfertaAcademica | 2, 8, 22–25, 43–44, 46, 49–55, 58, 61–62, 64 |
| `backend/src/modules/docentes/docentes.service.ts` | Designacion, Horario, Curso, Carrera | 41–42, 48, 62–63, 65–66, 75–76, 81, 178, 180 |
| `backend/src/modules/licencias/circuito.service.ts` | Designacion, Horario, Curso | 14, 22, 31, 33, 61, 70, 77, 99, 159–160, 183, 191, 195–196, 199–201, 219, 223, 227, 241, 245, 249–250, 255–258, 262–263, 271, 282–285, 288, 291, 295–299, 302, 304–305, 307–309, 322, 327, 331, 336–338, 341, 349, 359–360, 368–369, 372–373, 375, 377–378, 381, 383–384, 396–397 |
| `backend/src/modules/licencias/disposiciones.service.ts` | Designacion, Curso | 82, 115, 121, 124–128 |
| `backend/src/modules/licencias/reglas-negocio.ts` | Designacion | 46–48, 52, 54–55 |
| `backend/src/modules/licencias/solicitudes.dto.ts` | Designacion | 11–12, 18, 20–21, 34–37, 39, 47–50, 89, 99, 105–107 |
| `backend/src/modules/licencias/solicitudes.service.ts` | Designacion, Horario, Curso | 3, 16, 18, 36, 38, 50, 100–102, 128–129, 176–177, 198, 244, 249–250, 270–271, 275, 287, 289, 291, 293–294, 297–298, 302, 305, 307, 314, 316–318, 344, 347, 351, 358, 363, 365, 367, 370, 376, 380, 387, 392, 395, 399, 402, 406, 411, 422–424, 426, 433–434, 438, 444, 447–449, 453–455, 458, 466, 469, 472, 475, 480–483, 488–489, 492–493, 502, 506, 516–517, 548–550, 558–559, 570, 615, 617–621, 626–627, 630, 718, 720, 730, 734–736 |
| `backend/src/modules/licencias/variantes.ts` | Designacion | 2–3, 15–17, 21, 25–26, 31–33, 35, 39–40, 48, 52 |
| `backend/src/modules/nomenclador/calculo.ts` | Horario, Curso, Carrera | 36–37, 48–49, 77, 110, 112, 145, 148–149, 151 |
| `backend/src/modules/nomenclador/calendario.service.ts` | Designacion, Horario | 12, 16, 22–25, 30, 32, 36–37, 39, 41, 51–52 |
| `backend/src/modules/nomenclador/evaluador.ts` | Designacion, Horario, Curso, Carrera | 21, 30, 39, 45–46, 69, 76–77 |
| `backend/src/modules/nomenclador/nomenclador.controller.ts` | Designacion | 22–23, 28, 30, 32 |
| `backend/src/modules/nomenclador/regla.schema.ts` | Designacion, Carrera | 10, 51–52, 61, 102, 124 |
| `backend/src/modules/nomenclador/reglas-base.ts` | Curso, Carrera | 64, 146–147, 149, 168 |
| `backend/src/modules/nomenclador/reglas-licencia.service.ts` | Designacion, Horario | 9, 21, 23–24, 26, 50, 54, 63, 81, 90–91, 97, 108, 111–114, 119, 123, 126–127, 132, 136, 141, 144, 159–166, 176, 179, 189, 192–193, 195 |
| `backend/src/modules/notificaciones/notificaciones.service.ts` | Designacion | 15, 70, 79, 86, 94 |
| `backend/src/modules/reemplazos/reemplazos.dto.ts` | Designacion, Horario | 8–11, 16–18 |
| `backend/src/modules/reemplazos/reemplazos.service.ts` | Designacion, Horario, Curso | 15–16, 20, 44, 57–59, 61–62, 64, 69, 73–75, 78–79, 84, 86, 89, 92, 94–96, 106–109, 115–117, 155 |
| `backend/src/modules/reemplazos/reglas-reemplazo.ts` | Horario | 3, 8, 10, 13, 18–19, 24 |
| `backend/src/modules/reportes/informes-647.ts` | Designacion, Curso | 44, 47, 50, 55, 58–59, 63, 71, 83, 88–89, 117, 180, 182, 197 |
| `backend/src/modules/reportes/informes.ts` | Designacion, Curso | 37, 60, 62, 72, 84, 161–163, 173, 175, 187 |
| `backend/src/modules/reportes/reportes.service.ts` | Designacion, Curso | 22, 33, 35, 45–46, 71, 76–77, 85, 87, 93, 98–99 |
| `backend/src/modules/secretaria/actas.service.ts` | Designacion, Carrera | 56, 97, 100–101 |
| `backend/src/modules/secretaria/documentos/documentos.service.ts` | PeriodoDesignacion, Designacion, Curso, Carrera | 56, 58, 79, 83–84, 86–87, 90–91, 108, 110, 117, 121–122, 133, 136, 138, 169, 173–174, 176–177, 180–181, 184, 187, 190, 195–196, 208, 211, 222, 244–245, 248, 250, 254, 302, 306, 308, 311, 317, 325, 354, 357, 368 |
| `backend/src/modules/secretaria/documentos/il.ts` | Designacion | 6, 80, 86, 89, 93, 99, 109–110, 112–114, 121, 123, 131 |
| `backend/src/modules/secretaria/estructura.service.ts` | Designacion, Carrera | 9, 15, 30–31, 33–34, 37–38, 61, 63, 84, 87, 90, 94, 102 |
| `backend/src/modules/secretaria/importacion/analisis.ts` | Designacion, Carrera | 8, 16, 19, 33, 43, 48, 52–53, 75, 91, 93, 99–100, 103, 105, 107, 112–114, 117, 124, 136–137 |
| `backend/src/modules/secretaria/importacion/constancia.ts` | Designacion, Carrera | 2, 6, 125, 127, 139, 145, 148, 152, 166, 180, 198, 204, 227, 229, 236–237 |
| `backend/src/modules/secretaria/importacion/importacion.service.ts` | Designacion, EspacioCurricular, Carrera | 4, 12, 14, 24, 54, 59, 75–76, 78, 86, 106, 108, 111, 113, 115–116, 127, 135, 146–148, 150, 157, 194, 196, 199, 201–202, 210, 275, 278–280, 302, 308–310, 314, 318–319, 323, 325–328, 330–331, 335–336, 343, 347, 349–351, 353, 355–356, 358–360, 362, 368, 377, 380–381, 383, 385–386, 389 |
| `backend/src/modules/secretaria/importacion/planilla-mensual.ts` | Designacion, Curso, Carrera | 2–3, 25, 34, 60–61, 116 |
| `backend/src/modules/secretaria/secretaria.controller.ts` | Carrera | 15, 48–51 |
| `backend/src/modules/secretaria/secretaria.dto.ts` | Carrera | 11, 32 |
| `backend/prisma/importar-disposiciones.ts` | Designacion | 11, 15, 78, 83, 88–89, 101, 104 |
| `backend/prisma/migrar-solicitudes.ts` | Designacion | 8, 12, 15, 88, 104–106, 108–109, 111–112, 121 |
| `backend/prisma/seed.ts` | Designacion, Horario, Curso, EspacioCurricular, Carrera | 198, 202, 206, 211, 213–214, 217, 236–237, 239, 242–245 |
| `frontend/src/components/ui.tsx` | Curso | 20, 126 |
| `frontend/src/layouts/AppLayout.tsx` | Curso | 39 |
| `frontend/src/pages/Asistencia.tsx` | Designacion, Horario | 6, 8, 11, 42, 44, 50, 57, 60, 64, 75 |
| `frontend/src/pages/Calendario.tsx` | Curso | 46 |
| `frontend/src/pages/Panel.tsx` | Curso | 14, 54, 65 |
| `frontend/src/pages/Secretaria.tsx` | Designacion, Carrera | 22, 194, 222, 253, 313–314, 321, 359, 363, 366–367, 370–372, 376, 390, 404–405, 427, 434 |
| `frontend/src/pages/admin/Auditoria.tsx` | Designacion, Curso | 12, 45 |
| `frontend/src/pages/admin/Estructura.tsx` | Designacion, Curso | 5, 9–10, 15, 21, 27–29, 43, 47, 58, 63, 67 |
| `frontend/src/pages/admin/NomencladorAdmin.tsx` | Curso | 79, 85, 111, 117, 167 |
| `frontend/src/pages/docentes/DesignacionModal.tsx` | Designacion, Horario, Curso, EspacioCurricular | 6, 11–13, 16, 21, 23, 25–28, 30, 32, 38–41, 44, 52, 55, 58–59, 61–64, 68, 72–73, 75–76 |
| `frontend/src/pages/docentes/DocenteDetalle.tsx` | Designacion, Horario, Curso | 7, 13, 15, 22, 24, 37, 84, 91–92, 94, 96, 98, 100, 103–106, 108, 110–111, 113–115, 163, 172–174, 225–226, 237, 243–244, 246, 256, 261, 281–282, 284–285, 290–291 |
| `frontend/src/pages/docentes/DocentesLista.tsx` | Designacion | 26, 50 |
| `frontend/src/pages/docentes/HistorialLaboral.tsx` | Designacion, Curso | 5, 9, 13, 19, 24, 37 |
| `frontend/src/pages/reemplazos/ReemplazoForm.tsx` | Designacion, Horario | 8, 10, 16, 30–32, 38–41, 44, 46, 48, 57, 68, 73, 76–77, 79, 89–90, 101–102, 105, 109, 111 |
| `frontend/src/pages/reemplazos/ReemplazosLista.tsx` | Designacion, Horario | 10, 36, 54, 60–61, 67 |
| `frontend/src/pages/solicitudes/SolicitudDetalle.tsx` | Designacion, Curso | 11, 108–109, 116, 126, 128, 131–132, 143, 200, 259, 299–300, 306, 420 |
| `frontend/src/pages/solicitudes/SolicitudForm.tsx` | Designacion, Curso | 7, 9, 13, 27–28, 32–33, 42, 70, 76–77, 80, 84, 88, 98–100, 102–104, 108, 110, 122, 126–127, 129–131, 135–136, 191–192, 219, 221, 223–226, 229–230, 232–233, 237, 247 |
| `frontend/src/types/index.ts` | Designacion, Horario, Curso, EspacioCurricular | 6, 29, 31, 34, 37–42, 50, 57, 83, 96, 101, 110, 117, 137, 149–150, 157, 160, 162 |
| `frontend/src/utils/formato.ts` | Designacion, Curso | 1, 43, 57, 71–72 |

## Archivos modificados o creados

- `backend/prisma/schema.prisma`
- `backend/prisma/seed.ts`
- `backend/src/common/permisos.ts`
- `backend/src/common/prisma-exception.filter.ts`
- `backend/src/modules/asistencias/asistencias.service.ts`
- `backend/src/modules/cargos/cargos.controller.ts`
- `backend/src/modules/cargos/cargos.dto.ts`
- `backend/src/modules/cargos/cargos.service.ts`
- `backend/src/modules/docentes/docentes.service.ts`
- `backend/src/modules/licencias/circuito.service.ts`
- `backend/src/modules/licencias/solicitudes.service.ts`
- `backend/src/modules/nomenclador/reglas-licencia.service.ts`
- `backend/src/modules/reemplazos/reemplazos.service.ts`
- `backend/src/modules/secretaria/documentos/documentos.service.ts`
- `backend/src/modules/secretaria/documentos/il.ts`
- `backend/src/modules/secretaria/importacion/importacion.service.ts`
- `backend/src/modules/secretaria/secretaria.dto.ts`
- `backend/test/secretaria.e2e.mjs`
- `frontend/src/pages/Secretaria.tsx`
- `frontend/src/pages/docentes/DesignacionModal.tsx`
- `frontend/src/pages/docentes/DocenteDetalle.tsx`
- `frontend/src/types/index.ts`
- `backend/prisma/migrations/20261219100000_vigencia/migration.sql`
- `backend/prisma/migrations/20261219110000_integridad/migration.sql`
- `backend/prisma/migrations/20261219120000_referencias_laborales/migration.sql`
- `backend/src/modules/cargos/vigencia.spec.ts`
- `backend/src/modules/cargos/vigencia.ts`
- `backend/test/integridad-http.mjs`
- `backend/test/integridad.cjs`
- `backend/test/migracion-001.sh`
- `docs/SPEC-001_RESULTADO.md`
- `frontend/src/pages/docentes/HistorialLaboral.tsx`
