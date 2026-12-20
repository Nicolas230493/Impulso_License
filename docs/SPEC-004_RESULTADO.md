# SPEC-004 — Documentación oficial y reportes de Secretaría · Resultado técnico

> **Actualización del 20/12/2026.** Se conserva a continuación el alcance original de 004. La verificación de §7.1 y [el resultado de 004B](SPEC-004B_RESULTADO.md) actualizan la evidencia. La acreditación sigue pendiente incluso para un IL sin novedades y para constancias. Las rutas de catálogo, los permisos y las versiones históricas que siguen describen la implementación anterior.

**Fecha:** 19/12/2026 · **Estado:** cierre técnico local. **No es aceptación institucional ni certificación normativa.** · **Dependencia:** SPEC-001/001B, 002 y 003 aceptadas técnicamente.
**Alcance ejecutado:** solo cambios locales; pruebas con datos 100 % sintéticos en PostgreSQL 16 efímero (laboratorio SPEC-001B, `backend/test/laboratorio001b.py`, Node 22). Sin bases reales, push ni despliegue. Migraciones aplicadas intactas; una migración nueva. Se detiene antes de SPEC-005.

> **Bloqueo de emisión oficial vigente.** El catálogo IL (código → artículo) arranca **vacío** y el escalafón de los cargos **sin dato**: hasta que la institución acredite cada artículo con su fuente normativa cotejada y marque los cargos docentes y no docentes, toda fila del IL queda observada y la emisión oficial se rechaza. Es deliberado (§8 de la SPEC: lo no confirmado bloquea la emisión). El borrador sí puede descargarse.

## 1. Matriz de cumplimiento

| Ítem | Qué se hizo | Dónde | Pruebas |
|---|---|---|---|
| **H-008** validación circular | El validador comparaba `articulo` con `articuloVariante`, que recibían **el mismo valor** (`variante.encuadreLegal`), y salteaba la revista y el artículo si faltaban. Ahora el artículo registrado en el nomenclador se contrasta con un **catálogo IL independiente** (`ArticuloIL`: código, artículo, vigencia y fuente, acreditado por un usuario con permiso) vigente a la fecha de inicio. Sin referencia vigente → bloqueante. Artículo o revista ausentes → bloqueantes. | `secretaria/documentos/il.ts` (`validarFilaIL`, `construirIL`) | D01–D03 `documentos.spec.ts`, `test/documentos004.cjs` (D03) |
| **DOC-001** contrato de datos | `DatosFila` (entrada de validación) y `FilaIL` (salida) por versión de plantilla `il-v2`. Mapeo campo → fuente en §2. Sin motivo en texto ni diagnóstico. Identificadores como texto. | `il.ts` | D04–D08 |
| DOC-001 mes de inicio | Una licencia entra en el IL del mes de su **fecha de inicio**, una sola vez; si continúa, lleva una advertencia (no se duplica en el mes siguiente). Solo licencias con días efectivos (mismo criterio que el cierre de SPEC-003). | `il.ts` (`intervaloEfectivo`, `cruzaMes`) | D06 |
| DOC-001 IL-01 | Desde/hasta = período de Reconocimientos Médicos (SR-01). "Establecimiento hasta" = fecha concedida por la escuela, **siempre** se conserva aunque coincida. Sin SR-01 o sin dictamen favorable → bloqueante (antes la licencia directamente no aparecía). | `il.ts` | D05 |
| DOC-001 cargo no docente | `cargos.escalafon` (`DOCENTE`/`NO_DOCENTE`/sin dato). No docente → se omite el código (sin inventar "0"); docente sin código o cargo sin escalafón → bloqueante. | migración, `il.ts`, `cargos.dto.ts` | D04 |
| DOC-001 cambio de revista/horas | Si la revista, horas o cargo cambian dentro de la licencia, la fila queda observada hasta que la institución apruebe una regla de presentación (fila por tramo, agrupada…). No se elige una. | `il.ts` (`tramosCambiantes`) | D07 |
| **DOC-002** estados y conciliación | Cada candidata: `VALIDA`, `ADVERTENCIA` (incluida) u `OBSERVADA` (excluida). Hallazgos por **campo** con nivel, mensaje no sensible, fuente y acción sugerida. Conteos de candidatas / incluidas / excluidas / advertencias y motivos agregados. Sin novedades → leyenda explícita "Sin novedades en el mes". El borrador declara cuántas se excluyeron; la emisión oficial **no omite filas**: con observadas se rechaza. | `il.ts`, `emisiones.service.ts` (`emitirIL`) | D20, E2E |
| DOC-002 conciliación de totales | Hoja "Conciliación" en la planilla mensual: por designación, programadas / registradas / presentes / ausentes / justificadas / licencias / paros / pendientes / conflictos (SPEC-002), suma de filas contra el total recalculado sobre todas las franjas del mes y "Conciliado: sí/NO". Las designaciones con franjas sin acreditar ya no suman al total de días. No se convierten horas en días. | `documentos.service.ts` (`planillaMensual`) | D12 |
| **DOC-003** constancia | Se reutiliza el snapshot de SPEC-001 (`datosConstancia`: filas por período con revisión de origen) para la constancia **emitida con folio**; la verificación de historia intacta bajo bloqueo del docente es la misma. Una emisión posterior no toca la anterior. La constancia SPEC-001 (`POST docentes/:id/constancia`, sin folio) sigue funcionando igual. | `documentos.service.ts` (`datosConstancia`, `historiaIntacta`, `dibujarConstancia`) | D11 |
| **DOC-004** emisión versionada | `DocumentoEmitido`: tipo, período o corte, folio, revisión de cierre, plantilla, snapshot, huella SHA-256 canónica, estado `PENDIENTE→LISTO/ERROR`, `LISTO→ANULADO`, archivo privado, clave idempotente, emisor, rectificación encadenada (1 a 1) y anulación con motivo. Todo invariante lo valida también la base (triggers). | migración, `emisiones.service.ts` | D09, D10, D17, D18 |
| DOC-004 folios | Folio único por (institución, tipo, año), asignado en la **misma transacción** que crea la emisión, reutilizando la numeración del libro de disposiciones (`secuencias_documentos`, tipos `EMISION_IL1/IL2/CONSTANCIA`). Una secuencia de emisión no retrocede ni se borra. El historial informa discontinuidades si las hubiera. | `emisiones.service.ts` (`crear`) | D09 |
| DOC-004 cierre | IL oficial solo con el mes `CERRADO` (revisión ≥ 1); se bloquea la institución `FOR SHARE` (excluye cierre/reapertura simultáneos) y se serializa el período con un advisory lock. La revisión de cierre queda en la emisión. Constancias: no dependen de cierre (corte y permiso). | `emitirIL` | D10, E2E |
| DOC-004 snapshot antes del archivo | El snapshot se guarda en `PENDIENTE` antes de generar el PDF; el PDF se dibuja **solo** desde el snapshot; el archivo se escribe en almacenamiento privado (cifrado con `CLAVE_CIFRADO`) y recién después pasa a `LISTO`. Si falla render o escritura queda `ERROR` sin archivo; se reintenta con la misma clave o por `reintentar`. | `finalizar`, `archivos.service.ts` (`guardarGenerado`) | D17 |
| DOC-004 bytes originales | La descarga lee los bytes guardados y verifica su hash (si no coincide: 500 y acceso registrado como no verificado). Con la fecha fijada al instante de emisión, el mismo snapshot reproduce **exactamente** los mismos bytes. | `descargar`, `pdf.ts` (`fecha`) | D18 |
| DOC-004 firma | Zona de firma y sello en blanco con el título y nombre de la autoridad; leyenda "Firma manuscrita requerida: este archivo no contiene firma digital". No se dibuja ni simula firma. | `dibujarIL`, `dibujarConstancia` | muestras §6 |
| DOC-004 accesos | `AccesoDocumento` (solo inserción) por cada descarga, con resultado de la verificación. La ruta genérica `/archivos/:id` rechaza archivos de emisiones. | `descargar`, `archivos.service.ts` (`abrir`) | D16, D18 |
| **DOC-005** exportación segura | Todo texto de XLSX queda como celda de **texto** (formato `@`): `=`, `+`, `-`, `@`, DNI con ceros, barras y guiones no se evalúan ni se convierten, y el contenido se conserva exacto; una fórmula en la hoja aborta la exportación. El DNI de la planilla mensual era `Number(dni)`: ahora es texto. Se aplica también a los informes genéricos (`aExcel`). | `reportes/exportar.ts` (`blindarHoja`) | D15 |
| DOC-005 PDF | Encabezado, folio oficial (o "BORRADOR · sin folio" con marca de agua), hoja x de y, tabla con cabecera repetida, filas que no se cortan, observaciones, zona de firma, plantilla y huella. | `dibujarIL` | D13/D14 (§6) |
| DOC-005 UI | Secretaría → "IL-01 / IL-02 y planillas": vista previa con estado y hallazgos por fila y campo, conteos y motivos, emisión con confirmación, historial de versiones (folio, estado, vigente, revisión de cierre, rectifica/rectificado por, huella), descarga, reintento, rectificación y anulación con motivo, catálogo IL (consulta; acreditación y cierre de vigencia con permiso). Legajo → Documentos: constancias emitidas con folio. | `frontend/src/pages/DocumentosOficiales.tsx`, `Secretaria.tsx`, `docentes/DocenteDetalle.tsx` | `tsc -b`, `vite build` |
| **H-012** preservación | Lo emitido no se modifica ni se borra (triggers sobre `DocumentoEmitido`, `AccesoDocumento`, `ArticuloIL`, el archivo vinculado y la secuencia). `ConstanciaEmitida` (SPEC-001) intacta. | migración | D10, D19 |
| **H-011** | Sin cambios en el aislamiento: toda consulta filtra por institución (404 en institución ajena). | `emisiones.service.ts` | D16 |

## 2. Mapeo campo → fuente → validación (IL, plantilla `il-v2`)

| Campo | Fuente | Validación (B = bloqueante, A = advertencia) |
|---|---|---|
| Mes/año | Fecha de inicio de la licencia | Selección por inicio; continúa → A |
| Código oficina / unidad educativa | `instituciones.cuof`, `nombre` | — (se imprime lo cargado) |
| Folio | Secuencia `EMISION_IL1/IL2` del año | Único, en transacción |
| DNI | Legajo | Falta o formato distinto de 7–8 dígitos → B |
| Sexo según formulario | Legajo (`docentes.sexo`) | Sin dato → B (no se completa) |
| Apellido y nombre | Legajo (apellido de soltera si existe) | — |
| Código cargo/horas | `cargos.codigo_oficial` + `cargos.escalafon` | No docente → se omite (A si tenía código); docente o sin escalafón sin código → B |
| Descripción cargo/horas | Período histórico (tramo) | Tramos cambiantes → vacío y B |
| Situación de revista | Período histórico (tramo) | Sin dato → B; no admitida por la variante → B; cambia durante la licencia → B |
| Código de licencia | Variante congelada en la solicitud | Sin código → B; agrupación de otra planilla → B |
| Artículo | Variante (`encuadre_legal`) **contra** `ArticuloIL` vigente al inicio | Sin artículo → B; sin referencia acreditada → B; no coincide → B (cita la fuente) |
| Sanción (IL-02) | Código si la agrupación es 4 | No se infiere de inasistencias |
| Instrumento | Disposición (D) o resolución (R) vinculada | Sin instrumento → B |
| Desde / hasta | IL-01: período de RM (SR-01); IL-02: período otorgado | Desconocida, fuera de 1990–2100 o invertida → B; IL-01 sin RM/dictamen → B |
| Establecimiento hasta (IL-01) | Fecha concedida por la escuela | Sin dato → B; se conserva aunque coincida |
| Cobertura | Designaciones de la solicitud, incidencias abiertas | Caso abierto o designación ajena → B |

## 3. Modelo y migración `20261221100000_documentos_oficiales`

- `ArticuloIL` (nueva): `institucionId, planilla, codigo, articulo, vigenciaDesde, vigenciaHasta, fuente, acreditadoPorId, creado`, único por (institución, planilla, código, inicio). Sin superposición de vigencias; solo se puede cerrar la vigencia (una vez); sin DELETE.
- `DocumentoEmitido` (nueva): ver §1. Únicos: (institución, clave), (institución, tipo, año, folio), `archivoId`, `rectificaId`. CHECK por tipo: IL exige mes, cierre y revisión; constancia exige docente y corte. Trigger: alta solo en `PENDIENTE`, sin archivo y versión 1. La rectificación debe apuntar a una emisión `LISTO` del mismo documento. Snapshot, folio, período y vínculos son inmutables, y las transiciones de estado están acotadas. Sin DELETE ni TRUNCATE.
- `AccesoDocumento` (nueva): solo inserción.
- `cargos.escalafon` (nueva columna, CHECK `DOCENTE`/`NO_DOCENTE`, **null en todos los existentes: no se infiere**).
- `secuencias_documentos`: trigger que impide retroceder o borrar las series `EMISION_*` (las de disposiciones no cambian).
- `archivos`: trigger que impide modificar o borrar un archivo vinculado a una emisión.
- Permisos nuevos: `documentos.emitir` (seed: Secretaría) y `documentos.catalogo` (seed: Administración; Administrador los tiene todos). En una base existente la migración crea los permisos, pero **no los asigna a roles**; se asignan desde la gestión de roles, igual que en SPEC-003.
- **No se retrocrean snapshots oficiales**: la migración no genera emisiones a partir del estado actual ni toca `ConstanciaEmitida`. No se importaron documentos históricos, porque no hay originales con procedencia acreditada. Faltante registrado: los IL de 2025 aportados sirven solo como ejemplo.

## 4. API (todas bajo `/api/secretaria`)

| Método y ruta | Permiso | Uso |
|---|---|---|
| `GET documentos/il/:il1\|il2?anio&mes` | reportes.ver | Vista previa: `candidatas` con estado y hallazgos, `filas` incluidas, `conteos`, `cierre` (compatible: mantiene `filas` y `observadas`) |
| `GET documentos/il/:p/pdf?anio&mes` | reportes.ver | **Borrador** (marca de agua, sin folio, excluidas declaradas) |
| `GET emisiones?tipo&anio&mes&docenteId` | reportes.ver (IL) / docentes.ver o titular (constancia) | Historial con vigencia, cadena de rectificación y discontinuidades |
| `POST emisiones/il/:p` `{anio,mes,clave,rectificaId?,motivo?}` | documentos.emitir | Emitir o rectificar (motivo obligatorio). Idempotente por clave |
| `POST emisiones/constancia/:docenteId` `{fecha?,corte?,clave,rectificaId?,motivo?}` | documentos.emitir | Constancia con folio |
| `GET emisiones/:id` | ídem historial | Detalle con snapshot (sin clave ni pedido), accesos |
| `GET emisiones/:id/archivo` | ídem | Bytes originales verificados, cabecera `X-Documento-Sha256`, `no-store`, CSP sandbox |
| `POST emisiones/:id/reintentar` | documentos.emitir | Genera el archivo de una emisión en `ERROR` desde su snapshot |
| `POST emisiones/:id/anular` `{motivo}` | documentos.emitir | Anulación conservando todo |
| `GET catalogo-il?planilla` | reportes.ver o documentos.catalogo | Catálogo acreditado |
| `POST catalogo-il` `{planilla,codigo,articulo,vigenciaDesde,fuente}` | documentos.catalogo | Acreditar (el código debe existir en el nomenclador y pertenecer a la planilla) |
| `POST catalogo-il/:id/cerrar` `{vigenciaHasta}` | documentos.catalogo | Cerrar vigencia |

Generación síncrona y acotada (un PDF por pedido). El rendimiento y el almacenamiento persistente o externo quedan para SPEC-006/007.

## 5. Criterios no confirmados (bloquean la emisión oficial hasta decisión institucional)

1. **Catálogo IL**: artículos por código con su fuente cotejada (Ley 647-E y modificatorias; resoluciones 872/02, 942/02, 28/02 y 37/02 citadas en los instructivos). **No se cargó ninguno**: no se asume la vigencia jurídica de ninguna referencia.
2. **Escalafón** de cada cargo (docente / administrativo / servicios) y sus códigos oficiales.
3. **Regla de presentación** de cambios de revista u horas dentro de una licencia (fila por tramo, agrupada u otra). Hoy esa fila queda observada.
4. Criterio de mes de inicio para licencias que cruzan meses: implementado según el instructivo relevado. Hay que confirmarlo contra el original versionado.
5. Ámbito de la serie de folios: se usó (institución, tipo, año), y por sede no está confirmado. Tampoco se confirmó la política para el mes sin novedades: se emite con la leyenda.
6. Columnas CL/OC y subclasificaciones de la planilla: siguen como "por validar"; no se les asignó sentido.
7. **Formato DOCX**: no implementado. No hay plantilla Word acreditada ni librería en el proyecto. PDF priorizado y XLSX para la planilla, según la SPEC.
8. Fidelidad de plantilla: el diseño del IL reproduce el modelo relevado (encabezado, columnas, 15 filas por hoja), pero **no se cotejó con una plantilla oficial acreditada**. No se promete fidelidad.

## 6. Muestras sintéticas (D13/D14), revisadas visualmente

Generadas por `node test/documentos004.cjs --muestras` y renderizadas con `pdftoppm`:
- **IL-02 de 37 filas** (3 hojas): nombres largos que parten en varias líneas, `Ñ`, `«Ü»`, `&`, `<b>`, cargos no docentes sin código, "continua", D/R. El encabezado se repite en cada hoja, ninguna fila queda cortada, el folio es 12/2026 y la zona de firma está en blanco.
- **IL-02 emitido** (folio 1/2026, 4 filas, una no docente sin código) e **IL-01** con los dos "hasta" (RM 09/01 y establecimiento 07/01), plantilla y huella al pie.
- **Borrador sin novedades**: marca de agua, "BORRADOR · sin folio", leyenda "Sin novedades en el mes".
- **Constancia** de agente dado de baja (folio, plantilla, huella, firma manuscrita requerida).
- Cotejo con el snapshot: la prueba compara filas y campos del snapshot con la vista previa y verifica que el PDF regenerado desde el snapshot tenga el mismo hash que el archivo guardado.

## 7. Pruebas ejecutadas (laboratorio, PostgreSQL 16 efímero)

| ID | Caso | Dónde |
|---|---|---|
| D01/D02 | Sin artículo o revista (IL-01 e IL-02): bloqueante | `documentos.spec.ts` |
| D03 | Artículo distinto del catálogo (cita la fuente); sin referencia vigente; vigencias superpuestas; catálogo inmutable | `documentos.spec.ts`, `documentos004.cjs` |
| D04 | Cargo no docente sin código; docente o sin escalafón sin código: bloquea | ambos |
| D05 | IL-01 con hasta distintos y coincidentes | ambos |
| D06 | Licencia enero→febrero: una fila en enero (advertencia), febrero vacío | `documentos004.cjs` |
| D07 | Rectificación de revista después de autorizar: observada (caso de conciliación abierto, que tampoco se puede resolver mientras persista la ambigüedad); regla de presentación no aprobada | ambos |
| D08 | Fecha desconocida o inválida, DNI ambiguo, sexo sin dato, sin instrumento | ambos |
| D09 | Misma clave en paralelo → un documento; otra clave del período → 409; 4 constancias en paralelo → folios 1–4; clave reutilizada con otro pedido → 409 | `documentos004.cjs` |
| D10 | Reapertura: original `LISTO` y bytes idénticos; rectificar con mes abierto → 409; tras recierre, rectificación con motivo (folio 2, revisión de cierre 2); doble rectificación → 409; UPDATE/DELETE en la base rechazados; anulación | `documentos004.cjs`, E2E |
| D11 | Constancia de agente dado de baja con alta, baja y revista históricas; constancia posterior con otro corte; la anterior intacta; rectificación con corte distinto → 409 | `documentos004.cjs` |
| D12 | Planilla: suma de filas = total de franjas, ausentes 0, pendientes = programadas | `documentos004.cjs` |
| D13/D14 | Muestras de §6 | `documentos004.cjs --muestras` |
| D15 | `=HYPERLINK(...)`, `+…`, `@…` y DNI con cero inicial: celdas de texto idénticas, sin fórmulas | `documentos004.cjs` |
| D16 | Sin `reportes.ver` → 403; constancia ajena → 403; propia → 200; institución ajena → 404; `/archivos/:id` → 403; emitir o acreditar sin permiso → 403 | `documentos004.cjs`, E2E |
| D17 | Falla de render y falla de almacenamiento: `ERROR` sin archivo, descarga 409, recuperación con la misma clave y mismo folio | `documentos004.cjs` |
| D18 | Hash de descarga = hash registrado = PDF regenerado; archivo alterado → 500 y acceso no verificado; accesos inmutables | `documentos004.cjs`, E2E |
| D19 | Actualización con una `ConstanciaEmitida` previa (`legado004.sql`): intacta, sin emisiones retrocreadas, catálogo vacío, escalafón sin inferir | `documentos004.cjs --upgrade` |
| D20 | Sin catálogo: 4 candidatas, 4 excluidas con motivo, 0 filas; emisión rechazada con conteos | `documentos004.cjs`, E2E |

Resultado de la puerta final: ver §7.1.

### 7.1 Puerta final

Verificación independiente del 20/12/2026 sobre `4e340ba`, en una copia limpia del código con las 19 migraciones anteriores a 004B. Pasaron Prisma validate/generate, instalación limpia, TypeScript, builds de ambos proyectos, Jest (481 de 481 en 24 suites) y 256 de 256 comprobaciones HTTP. El desglose fue de 49 en Smoke, 42 en Secretaría, 41 en Ley 647, 52 en Seguridad, 16 en Asistencia, 27 en Cierre y 29 en Documentos. También se generaron los documentos sintéticos en PostgreSQL 16. Se confirmó la brecha de emisión sin catálogo en un mes cerrado sin novedades.

Se repitió D01–D20 con 004B, incluido D19 desde antes de la migración de documentos. Documentos llegó a 34 verificaciones HTTP con el bloqueo adicional. El ensayo de actualización 19 → 20 y restauración conservó los 11 documentos y sus archivos originales. Véanse [los comandos y resultados de la regresión](SPEC-004B_RESULTADO.md#reproducción) y [las muestras sintéticas](muestras-004b/). La restauración requiere por separado archivos y clave de cifrado.

## 8. Riesgos y limitaciones

- **Hasta completar §5 no se puede emitir ningún IL oficial con filas.** Es un bloqueo intencional.
- El backup de la base no incluye los archivos del almacenamiento privado; hay que respaldar ambos juntos. La persistencia y el almacenamiento externo quedan para SPEC-006/007.
- Si la clave de cifrado se pierde o cambia, los archivos emitidos no se pueden verificar ni descargar. Lo mismo ocurre con los adjuntos existentes.
- Las rectificaciones de historial laboral abren casos de conciliación que alcanzan todas las licencias del docente desde la fecha rectificada (comportamiento de SPEC-001). Eso puede bloquear el cierre de meses anteriores hasta resolverlos.
- No hay formulario en el frontend para cargar escalafón y código oficial de cargos: hoy se cargan por la API de cargos (`escalafon` en `CargoDto`).
- El PDF no tiene firma digital ni validez legal propia. La firma electrónica no se implementó porque no está especificada ni autorizada.

## 9. Archivos

- Backend nuevo: `secretaria/documentos/emisiones.service.ts`, `emisiones.controller.ts`, `emisiones.dto.ts`; migración `prisma/migrations/20261221100000_documentos_oficiales/`.
- Backend modificado:
  - `secretaria/documentos/il.ts`: reescrito.
  - `documentos.service.ts`: borrador, `datosConstancia`, `historiaIntacta`, `dibujarConstancia`, `dibujarIL` con marca, conciliación y DNI como texto.
  - `pdf.ts` (fecha reproducible), `reportes/exportar.ts` (`blindarHoja`), `archivos/archivos.service.ts`, `cargos/cargos.dto.ts`, `secretaria.module.ts`, `common/permisos.ts`, `prisma/schema.prisma`, `prisma/seed.ts`.
- Frontend: `pages/DocumentosOficiales.tsx` (nuevo), `pages/Secretaria.tsx`, `pages/docentes/DocenteDetalle.tsx`, `utils/permisos.ts`.
- Pruebas: `documentos.spec.ts` (reescrito el bloque IL), `test/documentos004.cjs`, `test/documentos004.e2e.mjs`, `test/legado004.sql`, `test/ejecutar-e2e.mjs`, `package.json` (`test:e2e`).
