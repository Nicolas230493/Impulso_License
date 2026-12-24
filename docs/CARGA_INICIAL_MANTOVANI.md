# IES Juan Mantovani · Carga inicial de demostración

Ejecución local del 22/12/2026 sobre `main`, base `c6c575a74b757d161864acdbdef42b850ad61ee7` (tres commits por delante de origin/main). Al empezar ya estaban en la raíz la [guía](../GUIA_CARGA_INICIAL_IMPULSO_LICENSE.md) y el [conjunto de entrada](../DATOS_INICIALES_IMPULSO_LICENSE.json), sin seguimiento en Git. Se conservaron ambos. La demo usa el único esquema de `backend/prisma`, las 21 migraciones existentes y Prisma 6.19.3. El seed general y el bootstrap de producción permanecen intactos.

**Solo para exploración local.** Se usaron el encabezado y los catálogos observados del JSON, sin abrir legajos ni importar planillas institucionales. Las personas, actos, movimientos y fechas son ficticios. La identificación institucional y el catálogo deben validarse antes del uso real. No hay conexión a servicios remotos, publicación ni despliegue. Las referencias de trabajo fueron las SPEC 001 a 005B y sus resultados. La 006 informa verificación en laboratorio con riesgos residuales. La 007 deja preparada la fase local.

## Arranque y uso

Ejecutar desde la raíz en Linux con Docker local, Python 3, Google Chrome en `/usr/bin/google-chrome` para la prueba de navegador y Node 22.24.0. La demo utiliza puertos distintos de los de desarrollo. Si ya se creó, conservar su directorio privado y ejecutar solo el arranque.

```bash
nvm use
export NODE_ENV=test MODO=DEMO
export CONFIRMAR_DESTINO=127.0.0.1:55449/impulso_mantovani_demo
# Para la ejecución del 22/12. En otra sesión usar la carpeta que devolvió crear.
DEMO=/tmp/mantovani-u07dwikc
python3 scripts/mantovani.py iniciar "$DEMO"
```

Abrir [la demo](http://127.0.0.1:55450). El archivo privado `cuentas.json` en la carpeta DEMO contiene las claves iniciales. Usar Secretaría para recorrer los datos. Cada usuario cambia su contraseña al ingresar por primera vez. El archivo conserva solo las claves de arranque. No compartir esa carpeta ni subirla al repositorio. La API escucha en 127.0.0.1, puerto 35449. Ctrl+C detiene la web y la API.

- En Secretaría, abrir **Sedes, carreras y calendario**, **Importación** y **Cierre mensual**. En el lote LOTE-DEMO-01, revisar el historial de aplicaciones y las dos filas en conflicto. No completar fechas sin respaldo.
- En Docentes, buscar DEMO-0001. En **Designaciones → Períodos de servicio y reingresos**, comparar el 15/03 con el 16/03 de 2026. En Asistencia, consultar el 09/04 para ver una tardanza y el 03/04 para ver pendientes.
- En Solicitudes, abrir los borradores y consultar los tramos. En Secretaría, seleccionar marzo de 2026 para las vistas IL. Los PDF de la carga se guardan fuera del repositorio como `constancia-NO-OFICIAL.pdf`, `IL1-NO-OFICIAL.pdf` e `IL2-NO-OFICIAL.pdf`.
- En **Solicitudes → Nueva solicitud**, la demo local preselecciona **Solo simulación · NO OFICIAL** cuando no hay nomenclador ni tipos vigentes. Elegir un docente ficticio, las fechas y una designación. Se puede guardar y editar el borrador. El tipo permanece inactivo y no admite presentación ni autorización.
- La base usa memoria temporal del contenedor. Al detenerlo se pierden la demo y sus copias. Para descartarlas expresamente, cerrar antes la web y ejecutar `python3 scripts/mantovani.py detener "$DEMO"`. La carpeta privada queda local, sujeta a la limpieza de /tmp.

### Reproducción desde cero

Con las variables del bloque anterior y el puerto libre, preparar las dependencias si faltan. No ejecutar el seed general, reset ni `npm run preparar` en este flujo.

```bash
npm --prefix backend ci
npm --prefix frontend ci
python3 scripts/mantovani.py crear
# Sustituir por la nueva carpeta que imprimió el comando.
DEMO=/tmp/mantovani-XXXXXXXX
npm --prefix backend run lint:types
npm --prefix backend run build
npm --prefix frontend run lint:types
npm --prefix frontend run build
python3 scripts/mantovani.py cargar "$DEMO"
python3 scripts/mantovani.py probar "$DEMO"
python3 scripts/mantovani.py iniciar "$DEMO"
```

`crear` genera claves aleatorias en una carpeta 0700 con archivos privados, levanta un contenedor nuevo de PostgreSQL 16 y ejecuta validate, generate, migrate deploy y migrate status en una copia del esquema sin archivos .env. Solo el dueño migra. La aplicación usa un rol sin administración del esquema. El comando de recuperación `migrar` exige que el esquema esté vacío.

`cargar` verifica destino literal, marca del contenedor y de la base, rol, versión y procedencia del JSON. Corre dos veces. Un bloqueo transaccional serializa cargas y una marca de auditoría registra la huella de los datos e IDs. Si encuentra otra institución, datos alterados o una demo incompleta, se detiene. La comparación omite sesiones, secretos y metadatos de acceso. Se controla el número de auditorías por separado. El cargador utiliza los servicios de Nest y una transacción externa. Las franjas se crean bajo el mismo identificador de transacción que su edición. Los ensayos posteriores usan puntos de restauración, incluido el preflight de importación.

`probar` crea una copia mediante pg_dump y pg_restore en el mismo contenedor, verifica la huella y ejecuta allí las mutaciones de prueba y Chrome. Hacerlo antes de modificar los datos o cambiar las contraseñas de la demo. Las copias desaparecen con el contenedor.

## Mapeo y conteos confirmados

| Entrada | Modelo, clave y adaptación | Resultado |
|---|---|---|
| Institución y sede | Institucion por código MANTODEMO y CUE único. CUOF, región y localidad son texto. Provincia va a jurisdicción. Gestión PUBLICA y nivel Superior como valores de demo. Sede por institución y nombre, principal. | 1 y 1 |
| Carreras y planes | Carrera por institución y sigla, con FK de sede. PlanEstudio por carrera y versión, vigencia civil e instrumento DEMO-NO-OFICIAL. | PEI, PEE, PEP, ART y BIB, con 5 planes |
| Unidades y ofertas | EspacioCurricular por institución y código. PlanUnidadCurricular por plan y espacio. OfertaAcademica por unidad de plan, sede y curso. Curso comparte la combinación institución, ciclo, año, división y turno. Se usa MANANA como turno sintético obligatorio del catálogo. | 5 espacios, 5 vínculos, 10 ofertas y 6 cursos |
| Personal | DocentesService.crear. Legajo y DNI únicos por institución. Ingreso sintético 01/02/2026. Identificadores de prueba del rango 93.xxx.xxx de fixtures005b.mjs. Se añadió A–L al nombre porque el analizador elimina dígitos y confundía los homónimos. Sin CUIL, sexo ni datos médicos inferidos. | 12 agentes FICTICIO con correos example.invalid |
| Cargos | Cargo por institución y código. Las cuatro etiquetas usan CARGO. La FK obligatoria de las cátedras usa HC-DEMO de tipo HORAS_CATEDRA, sin código oficial ni escalafón acreditado. | 4 + 1 técnico |
| Designaciones y períodos | CargosService.crearDesignacion y agregarPeriodo, con FK de agente, cargo, sede y, si corresponde, espacio, curso y oferta. PeriodoDesignacion conserva alta, baja inclusiva, dispAlta, revista y horas. Exclusión SQL de solapes y proyección automática. | 14 y 16 |
| Horarios y calendario | CargosService.horario crea EdicionHorario por designación y revisión. Día ISO, inicio y fin van a Horario en MINUTOS. La vigencia efectiva depende del período y la edición. guardarEvento crea Feriado por sede para ASUETO y RECESO. | 16 franjas y 2 eventos |
| Obligaciones y asistencia | proyectarObligaciones vincula período, horario y día. AsistenciasService.lote usa el ID proyectado, versión 0 y UUID de recibo. Los triggers preservan la historia. | 90 referencias comprobadas, 85 registros en 33 fechas, 77 presentes y 8 ausentes |
| Licencias | CatalogoService crea régimen y tipo inactivos, sin artículos ni reglas. SolicitudesService.crear y validar conservan solo borradores de días corridos. | 2 borradores, 0 autorizaciones, 0 movimientos y 0 saldos |
| Cierres y documentos | CierresService.preflight, DocumentosService.constancia en vista previa al corte y DocumentosService.il con el generador de muestras. | 3 meses abiertos, 3 PDF sin firma ni folio, 0 emisiones |
| Importación | ImportacionService.analizarPlanilla, plan y aplicar. Mapeo PLANILLA_MENSUAL, XLSX en memoria. La huella del plan viene del servidor y se envía como planHuella junto con clave. | 1 lote, 3 ítems, 1 recibo, 0 altas operativas, 2 conflictos |
| Acceso | Permisos iniciales de ADMIN sin las cuatro autoridades de acreditación. UsuariosService para los demás roles y cuentas. Secretaría opera la carga y cierre, Directivo reabre y Consulta solo lee asistencia. | 4 roles y 4 usuarios, sin asignar personas reales |

La sede delimita ofertas, horarios y calendario. Los permisos del producto se asignan por institución y el servicio verifica cada objeto. La sede no constituye un rol independiente.

## Resultados funcionales

- La huella abreviada fue `b925b0d4062c70aa` en ambos pases. Se conservaron IDs y conteos, incluidas 111 auditorías. La inyección de una tardanza imposible en la segunda fila revirtió la primera y no generó recibo.
- El agente 01 pasa de 26 a 32 horas el 16/03. La regla bloqueante de 32 solo se configuró de febrero a abril de 2026 como política de ensayo. Dos altas concurrentes por encima del umbral fueron rechazadas. También se rechazó un período superpuesto. DES-06 conserva el hueco del 01/04 al 12/04 y reingresa el 13/04. DES-07 deja de aparecer después del 31/03.
- La muestra tiene cinco pendientes reales de registro y seis tardanzas de cinco minutos sobre presentes. La grilla mensual también proyecta franjas semanales en fechas ajenas a la muestra. No se fabricaron asistencias para esos días en la demo ni se equipararon minutos y horas cátedra.
- LIC-DEMO-01 ocupa 10–15/03 y 16–20/03, 6 + 5 días civiles. La revista cambia de interino a titular y requiere revisión. LIC-DEMO-02 ocupa 28–31/03 y 01–03/04, 4 + 3 días. No se acreditó DEMO-SIN-NORMA. Ambas presentaciones se rechazaron en la copia. LIC-DEMO-03 falló por falta de vigencia y se revirtió. Los borradores no reclasifican la asistencia.
- Febrero proyecta 56 obligaciones y tiene 14 registros. El preflight bloqueó el cierre por 42 pendientes. Solo en la copia se ensayaron tres semanas sintéticas de asistencia completa y un alta adicional sin actividad para probar compensación. Se verificaron la carrera entre escritura y cierre, el rechazo de ediciones y compensación, el control de intervalos que cruzan meses, la reapertura justificada, el recierre con revisión 2 y la conservación de la revisión 1. Marzo y abril siguen abiertos.
- La constancia utiliza todo el historial hasta el 31/03, porque el contrato acepta corte, sin filtro inferior. Una rectificación en la copia cambió la consulta y el control de historia detectó la versión obsoleta. La muestra original permaneció fuera de la base. Los IL de marzo carecen de licencias otorgadas. Se comprobó con pdftotext la leyenda MUESTRA — DATOS FICTICIOS — NO OFICIAL en los tres PDF.
- La planilla mensual compara la revista actual. Para F1 se verificó aparte el período interino con 12 horas, oferta, instrumento y fechas, conservando el detalle histórico en el texto. La coincidencia produjo SIN_CAMBIOS y un recibo de reutilización. F2 conserva el alta vacía y revista desconocida. F3 tiene 99 horas fuera de rango. Ambas siguen en CONFLICTO, con el lote ANALIZADO. No se procesaron archivos reales de 2025 o 2026.
- En Chrome se verificaron carreras, ficha, historial, asistencia, licencia, vista IL bloqueada y recibo. El botón envió la huella mostrada con la clave de la operación. La relectura del mismo contenido en otro libro omitió la fuente repetida y dejó los dos conflictos. Reenviar la misma petición devolvió el mismo recibo sin mutaciones duplicadas. Consulta obtuvo HTTP 403 al intentar acceder al legajo y al listado de importaciones por API.

## Límites institucionales

Quedan pendientes la validación de la identidad y autoridades, siglas, planes, comisiones y cargos, el calendario integral, las reglas de carga, los instrumentos y el nomenclador aplicable. Faltan plantillas, series, catálogo IL y fuentes acreditadas para emisión oficial. La carga real requiere autorización, revisión de privacidad, análisis de archivos, staging y conciliación por separado.

## Archivos y verificación técnica

| Archivo | Función |
|---|---|
| `scripts/mantovani.py` | Crea, verifica y arranca el destino local. Mantiene separadas las credenciales de migración y de aplicación. Restaura las copias de prueba. |
| `backend/prisma/mantovani/base.ts`, `main.ts` | Validan entrada y destino, coordinan servicios, transacción e inventario. |
| `backend/prisma/mantovani/estructura.ts`, `operaciones.ts` | Traducen referencias, crean la estructura y ejecutan la carga por dominio. |
| `backend/prisma/mantovani/destino.test.ts`, `pruebas.ts` | Prueban el rechazo de destinos y los escenarios sobre la restauración. |
| `backend/test/mantovani.mjs` | Sirve el frontend compilado en loopback y prueba la copia con Chrome y API real. |
| `backend/tsconfig.json` | Permite tomar el tipo del JSON local durante el chequeo de TypeScript. |
| `backend/test/ley647.e2e.mjs` | Estabiliza las fechas del caso de cese del suplente. |
| `README.md`, `docs/CARGA_INICIAL_MANTOVANI.md` | Enlace de inicio y este informe. |

Comandos adicionales de verificación desde la raíz con Node 22.24.0 y dependencias instaladas.

```bash
(cd backend && node -r ts-node/register/transpile-only --test prisma/mantovani/destino.test.ts)
python3 -B backend/test/test_laboratorio001b.py
npm --prefix backend test -- --runInBand
NAVEGADOR=1 bash backend/test/ci-laboratorio.sh
SUITES=ley647 bash backend/test/ci-laboratorio.sh
git diff --check
```

- PostgreSQL 16.16 y Prisma 6.19.3. Validación, generación, despliegue local y estado de las 21 migraciones correctos. Compilación y tipos de ambos proyectos correctos. Prisma advierte por la configuración de seed en package.json y Vite por el tamaño de algunos paquetes.
- Destino probado antes de conectar, con rechazo de producción, falta de modo o de confirmación, host, puerto, nombre o URL alternativos y uso de copia como principal. Pasaron además las tres pruebas de aislamiento de Python.
- Jest pasó 511 pruebas en 29 suites. La primera ejecución restringida falló en pruebas de subprocesos y de servidor local. La repetición con acceso local pasó completa.
- La primera ejecución integral usó una copia del código anterior al ajuste en `ley647.e2e.mjs`. El caso 21 pedía once días corridos, del lunes 11 al jueves 21 de enero de 2027. Eso sumaba nueve hábiles para un tope de ocho en la variante de prueba 3.4.7. El caso de cese ahora usa diez días corridos inclusivos como máximo, manteniendo la aserción de presentación y cancelación. La repetición aislada pasó 41 de 41. No se modificó el cálculo del producto.

La entrada se identifica por SHA-256 con finales LF. Si cambia, se exige una revisión deliberada del adaptador. La fuente de prueba corresponde a marzo de 2026. Si el servidor ya la considera histórica, la carga nueva se detiene antes de aplicar el lote porque la guía no aporta una autorización histórica. No se introduce una acreditación ficticia.

### Resumen E2E

La corrida integral cerró con 12 de 13 suites aprobadas y código de salida 1 por el caso descrito de ley647. Tras corregir la fecha se repitió solo esa suite en otro laboratorio vacío. Los resultados finales suman 330 comprobaciones aprobadas entre las dos ejecuciones, sin contar dos veces la suite repetida.

| Suite | Comprobaciones aprobadas |
|---|---:|
| smoke | 49 |
| seguridad | 52 |
| ley647, repetición aislada | 41 |
| secretaria | 42 |
| asistencia002 | 22 |
| cierre003 | 27 |
| documentos004 | 34 |
| importacion005b | 16 |
| seguridad006 | 17 |
| tareas007 | 10 |
| navegador002 | 3 |
| navegador004b | 2 |
| navegador005b | 15 |

Los ensayos específicos de Mantovani se hicieron además sobre restauraciones separadas. Se verificaron las respuestas HTTP 200 de la página, el JavaScript compilado y la sonda de disponibilidad a través del proxy de la demo.
