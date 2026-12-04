# Impulso License — Adecuación a la documentación de Secretaría

Dec 4, 2026 · @Nicolás

## Resumen e inventario

La carpeta muestra que Impulso License tiene que adaptarse a un **Instituto de Educación Superior** (IES "Juan Mantovani", CUE 220107700, CUOF 1449, Región IV-A, Pcia. Roque Sáenz Peña), no a una escuela genérica. Hay unos 190 docentes y más de 600 designaciones, entre cargos y horas cátedra en unas 30 carreras, con sedes UES en Concepción del Bermejo, Avia Terai y Napenay. Hoy cada licencia se registra a mano en al menos cinco lugares, y los documentos oficiales se vuelven a tipear con errores. El sistema puede generar todo desde un único registro.

Para este análisis se revisó la estructura de cada tipo de documento. Este spec no copia datos personales de docentes: los nombres, DNI y motivos que aparecen en la carpeta quedan fuera.

| Ubicación | Contenido | Para qué sirve | Qué debe hacer el sistema |
| --- | --- | --- | --- |
| `Observaciones` (Google Doc) | Indicaciones de Secretaría | Dice de dónde sacar los datos de los docentes: nombre, DNI, materias (hasta 7 o más) y horas cátedra, con un máximo de 32 | Importar desde las constancias y las planillas de asistencia |
| Raíz: modelos IL-01 e IL-02 con instructivo | Formularios oficiales en blanco | Informe mensual a la Regional | Generarlos (sección IL-01 e IL-02) |
| `Planillas de licencia 2025` | 19 planillas IL-01 e IL-02 completas, de marzo a noviembre de 2025 | Ejemplos de llenado | Usarlas como casos de prueba |
| `Licencia e Inasistencia 2026` | 9 Excel mensuales (marzo a noviembre), un Excel en blanco, el registro `LICENCIAS Y JUST 2026`, 2 informes de licencias por docente, una nota de tareas pasivas, un formulario de Reconocimientos Médicos y un acta de inasistencia | Estadística mensual, libro de disposiciones y trámites | Núcleo del sistema (secciones de planillas mensuales y otros documentos) |
| `Planilla de Asistencia Personales - 2026` | 33 documentos Word, uno por docente, con una hoja por cada materia | Asistencia anual por designación | Generarla e importar las materias |
| `CONSTANCIAS DE SERVICIOS 2026` | Más de 150 constancias (.doc y .docx), con subcarpetas `ACTUALIZADOS`, `Suplentes` y `Traslado Transitorio` | Historial de designaciones con altas y bajas | Fuente del legajo y la antigüedad, y documento a emitir |

## Informes IL-01 e IL-02

Los dos informes tienen el mismo formato y se diferencian por el tipo de código, no por "comunes" contra "extraordinarias". El **IL-01** es el *Informe mensual de licencias por enfermedad* y lleva solo la agrupación 1 del nomenclador (salud). El **IL-02** es el *Informe mensual de licencias, permisos, inasistencias y sanciones* y lleva las agrupaciones 2, 3 y 4. Esto corrige lo que decía la investigación inicial.

### Estructura (según el instructivo oficial)

| Campo | Formato | Regla |
| --- | --- | --- |
| Sello regional, A.S. Nº | — | Lo completa la Regional |
| Mes / Año | mes y año | El mes de la **fecha de inicio** de la licencia |
| Código de Oficina / Anexo | CUOF 1449 | Res. 3368/01, 3559/01 y 3137/02 |
| Unidad Educativa | número y nombre | "Instituto de Educación Superior Juan Mantovani" |
| Folio | número | Se numera cada planilla cuando se eleva más de una |
| N° Documento | DNI | — |
| Sexo | F / M | El del legajo |
| Apellido y Nombre | texto | Apellido de soltera en el caso de casadas |
| Cód. Cargo/Hs | 3 dígitos (Res. 872/02) | Ej.: `166` horas cátedra, `165` Bedel, `197` Bibliotecaria, `153` Director de Estudio, `155` Secretaria, `151` Vicerrectora, `116` Dedicación semiexclusiva |
| Descripción Cargo/Hs | texto | Para horas cátedra, el total |
| Sit. Rev. | T / I / S | La de la designación afectada |
| Cód. Licencia | código del nomenclador (Res. 942/02) | Ej.: 1.1.1, 1.2.5, 2.13.1, 3.11.3 |
| Artículo | encuadre legal | Ej.: 309 B1, 331 A, 323 |
| Sanciones | — | Solo en el IL-02 |
| Instrumento legal | Tipo (D o R) + Número | Disposición de la escuela o resolución |
| Período | Desde / Hasta | En el IL-01: el período que otorga Reconocimientos Médicos |
| Establecimiento Hasta | fecha | Solo en el IL-01: la fecha hasta que otorga la escuela; si es igual a la de Reconocimientos Médicos, se repite |
| Observaciones, firma y sello | — | Al pie de cada folio |

### Cómo se completan en la práctica (planillas 2025)

- **Una fila por designación afectada.** Si un docente es titular en unas horas e interino en otras, la misma disposición genera dos filas con códigos distintos (1.1.1 con 309 B1 y 1.1.3 con 331 A).
- **Dos numeraciones de disposiciones.** Las inasistencias justificadas (2.13.x, arts. 323, 336 y 345) tienen su propia serie (por ejemplo, 220 a 274 en octubre de 2025). Las licencias y permisos usan otra serie (466 a 556 ese mismo mes).
- **Formato del número.** Aparece como `492/25` en las planillas y como `1449-136-2024` (CUOF, número y año) en los informes a RR.HH.
- **Licencias abiertas.** Se escribe "continua" en lugar de la fecha hasta (por ejemplo, el trámite jubilatorio 2.21).

### Errores encontrados en las planillas 2025

Al tipearse a mano, las planillas llevan errores que la Regional puede rechazar. Todos se evitan generando el informe desde los datos:

| Tipo de error | Ejemplo observado |
| --- | --- |
| Fechas mal escritas | `02710/25`, `23710/25` |
| Hasta anterior a desde | desde 19/10/25, hasta 08/10/25 |
| DNI con dígitos de más o puntos sobrantes | `227.324.272`, `21.622.572.` |
| El mismo docente con dos DNI distintos | Varía en un dígito entre planillas |
| Artículo que no corresponde al código o la revista | Un titular con 331-A; un suplente con 1.1.3 y 331-A; `304-D` en lugar de 309-D |
| Código de otra agrupación en el IL-01 | 2.9.2 (exámenes), 2.16.2 y 2.21.2 cargados en el informe de enfermedad |
| El mismo artículo escrito de varias formas | `309 B1`, `309-B1`, `309B1`, `309 -B1` |
| Nombre o sexo inconsistentes para el mismo DNI | Un mismo DNI aparece con dos nombres y sexos distintos |

## Planillas mensuales y libro de disposiciones (Excel 2026)

Los Excel cumplen dos funciones distintas. Las planillas mensuales son la estadística de asistencia que se eleva cada mes. `LICENCIAS Y JUST 2026` es, en la práctica, el libro de disposiciones de la institución: de ahí sale cada número.

### Planilla mensual de asistencia (`EN BLANCO 2026`, `MARZO` … `NOVIEMBRE 2026`)

El encabezado lleva la institución, el CUE, el CUOF, la Región, el mes, los **días hábiles del mes** (por ejemplo, 21 en octubre) y los feriados del mes (por ejemplo, "Feriado: 12/10 Día del Respeto a la Diversidad Cultural"). Debajo hay dos listados con las mismas columnas:

1. **Listado de asistencia por cargos:** bedeles, bibliotecarias, secretaría, rectorado, dirección y coordinación de estudios, y ayudantes de laboratorio.
2. **Listado de asistencia por horas cátedra:** una fila por materia y designación, con la carrera indicada por su sigla.

| Columna | Contenido | Observaciones |
| --- | --- | --- |
| Nombre y apellido, DNI | Docente | El DNI aparece con puntos o con comas según la fila |
| Cant. Cargo | 1 para cargos; horas semanales para horas cátedra | Va de 1 a 30 |
| Sit. Rev. | T / I / S | — |
| Disposición | Instrumento de la designación | Formatos libres: `1655/25 (15/04/25 - Cont)`, `2025-1455-29-1655`, `RES DRE IV-A`, "UES Bermejo" |
| Unidad Curricular, Año, Carrera | Materia, año o división (`3°2`) y sigla | Unas 30 siglas (PEI, PEP, PEE, ING, SOF, RED, ART, TEA, MAT, CSE, BIB, AGR, MUN…) y sedes UES |
| Días | Obligaciones del mes | Horas × 4 (6 h → 24); los cargos llevan 4 |
| Días licencias y permisos | Texto libre con siglas y fechas | Ej.: `EC 6/10 a 7/10, 13/10`, `LT 8/9 a 7/10`, `AF 29 y 30`, `NAT. 26/10` |
| Total días licencia | Número | A veces como texto: `6+1` |
| Inas. otras causas / Otras causas | Texto | Afectación, retiro voluntario, afectación a Junta |
| Inas. justif. / Total | Fechas de inasistencias justificadas (arts. 323, 336 y 345) | — |
| Paro | Días de paro | Columna separada |
| Inasistencias | Fechas de inasistencias injustificadas | — |
| Observaciones | Texto libre | Hay datos sensibles escritos a la vista (por ejemplo, el motivo de una licencia reservada) |

**Siglas usadas en la columna de licencias** (octubre de 2026):

| Sigla | Usos | Significado probable | Código del nomenclador |
| --- | --- | --- | --- |
| EC | 42 | Enfermedad común | 1.1 |
| CD | 31 | A confirmar: aparece en muchos docentes con el mismo rango de fechas (13/10 a 28/10) | ? |
| AF | 23 | Atención de familiar enfermo | 1.5 |
| LT | 13 | Largo tratamiento | 1.2 |
| NAT | 9 | Natalicio | 3.11 |
| PAP | 4 | Papanicolau, colposcopía o mamografía | 2.16 |
| EXA | 3 | Exámenes | 2.9 |
| ESP | 2 | Licencia especial | 2.17 o 2.22 |
| DEPORTIVA | 1 | Licencia especial deportiva | 2.18 |

### Libro de disposiciones (`LICENCIAS Y JUST 2026`)

Tiene dos hojas con numeración propia y una hoja de seguimiento por docente.

| Hoja | Columnas | Volumen a noviembre de 2026 |
| --- | --- | --- |
| **JUSTIFICADAS 2026** | Disp., Cód., Art., Motivo ("JUSTIFICA"), S/R, Apellido, Nombre, Fecha, Días | Unas 220 disposiciones: 2.13.1 (art. 323), 2.13.3 (art. 336) y 2.13.4 (art. 345) |
| **LICENCIAS 2026** | Disp., Motivo, Cód., Art., S/T, **R.M.** (número de Reconocimiento Médico), Apellido, Nombre, Desde, Hasta, Días, Observaciones | Unas 580 disposiciones, con numeración preasignada hasta 1000/26 |
| **Hoja por docente** (ej. `<APELLIDO> 2026`) | Igual a LICENCIAS, más el arrastre del año anterior | Seguimiento manual de saldos y casos marcados como "NO CORRESPONDE" |

Lo que muestra el libro:

- **Motivos más frecuentes:** enfermedad común (más de 290), atención familiar (más de 90), largo tratamiento (unos 45), exámenes (17), natalicio (unos 25), ascenso de jerarquía (11), acompañar alumnos (6), candidato docente (6) y tareas pasivas (8).
- **El código va pegado:** `111`, `125`, `2113`, `3112`. Si se lee como texto, 1.11.3 y 11.1.3 no se distinguen.
- **Movimientos sin número (`XXX`):** renuncia y alta médica. Otros tienen número propio: interrupción de licencia y afectación (por resolución).
- **Largo tratamiento en tramos de 30 días.** Cada tramo lleva una nueva disposición y un nuevo número de Reconocimiento Médico.
- **Observaciones que en realidad son estados del trámite:** `FALTA RM` (24 casos), `FALTA DJ02`, `FALTA OL01`, `FALTA SOLIC. DE LIC`, `FUERA DE TÉRMINO`, `RESERVADO`, `HASTA: CONTINUA`, "El RM sólo le aprueba 1 día", y notas sobre días hábiles ("30 para T, 16 para I").
- **Las mismas inconsistencias de las planillas IL:** artículo y código invertidos (`331A` en la columna del código), artículos mal escritos (`33D`, `308B2`, `313-H`), y códigos que no corresponden al artículo (ascenso 2.11.3 con 342 E).

## Planilla de asistencia personal 2026

Hay un Word por docente con **una hoja por designación** (materia y carrera, o cargo) para todo el año. Por eso Secretaría la menciona como fuente de las materias. Es la ficha que firma el docente cada mes y el Rector al cierre.

**Encabezado:** "Planilla de asistencia, inasistencias y licencias 2026", con apellido y nombres, DNI, horas cátedra (materia y sigla de la carrera) y situación de revista.

**Filas:** de febrero a diciembre, más totales.

| Grupo de columnas | Subcolumnas | Contenido |
| --- | --- | --- |
| Calendario escolar | CL / OC | Días de clase del mes (febrero 5, marzo 20, mayo 20, junio 22, julio 12, octubre 21…) y días de otras obligaciones |
| Asistencia | CL / OC | — |
| Inasistencia | A CL / A OC | Fechas |
| Tardanza | J / I | Justificada o injustificada |
| Retiro | J / I | Justificado o injustificado |
| Licencias que no inciden | D / H | Desde y hasta de la licencia |
| Concedida por Disp./Resol. N° | Art. | Artículo (ej. 318 G, 309 D, 309 B1) |
| Paros | Días | — |
| Asuetos / Feriados | Días | Fechas (25/5, 20/06, 09/07…) |
| Firma del profesor | — | Mensual |

Al pie van las observaciones y la firma del Rector.

**Lo que muestra:**

- Una licencia se replica en todas las hojas de las designaciones que afecta. Es la misma regla de las licencias de salud simultáneas del spec anterior, pero hoy se copia a mano hoja por hoja.
- Los días de clase por mes son institucionales: hay un **calendario escolar del IES** con días hábiles por mes, distinto del calendario civil.
- Se registran **tardanzas y retiros** (justificados o no), que la ley descuenta de los cupos de inasistencias. El sistema actual no los modela.
- En la práctica, las columnas se usan con flexibilidad: varias fechas en una celda, o el artículo junto con los días. Generarla desde el sistema le devuelve la estructura.

## Constancias de servicios prestados

Cada constancia es el historial completo de designaciones de un docente en el IES. Por eso es la mejor fuente para cargar el legajo inicial y calcular la antigüedad que exige la ley: en el cargo y el establecimiento, en el sistema y como titular. También es un documento que el sistema debería emitir.

**Texto fijo:** "La Rectoría del Instituto de Educación Superior Juan Mantovani certifica que \[apellido y nombre\], D.N.I. N° \[…\], se ha desempeñado en este establecimiento en los siguientes períodos:". Cierra con "Se extiende la presente constancia a pedido del interesado en Presidencia Roque Sáenz Peña, a los \[días en letras\] días del mes de \[mes\] de \[año en letras\], a efectos de ser presentada ante las autoridades que lo requieran".

| Columna | Contenido | Ejemplo de formato |
| --- | --- | --- |
| Cargos | Cargo, o horas + materia + año + carrera completa | `06hs. Producción Animal. 2do año. Tec. Sup. en Gestión de la Producción Agropecuaria` |
| Sit. Rev. | Titular / Interino / Suplente | — |
| Disp. N° Alta / Baja | Una disposición por período, a veces separadas para alta y baja | `0054/23`, `0016/24`… |
| Alta / Baja | Una fecha por período | Una suplencia puede tener 11 períodos de unos 2 meses en 4 años |

**Variantes:**

- **Suplentes** (subcarpeta y `modelo nuevo.doc`). Muchos períodos cortos renovados. Llevan una observación fija para el InSSSeP: *"En el ítem CONTINUA para el InSSSeP debe decir hasta la Primera Obligación Concurrente del año \[siguiente\]"*.
- **Traslado transitorio** (subcarpeta). El instrumento es "Tras. Transit. Disp. N°" o una resolución de la DRE, y la baja dice "Primera obligación del período lectivo \[año siguiente\]". Corresponde al movimiento provisorio 5.1 del nomenclador.
- **Actualizados** (subcarpeta). Versiones reemitidas de constancias anteriores.

**Problemas para importarlas:**

- Están en dos formatos: unos 100 `.doc` (Word 97) y unos 55 `.docx`. Hay también archivos temporales de Word (`~WRL*.tmp`) que hay que ignorar.
- La tabla mezcla celdas: varias disposiciones y fechas concatenadas en una sola celda sin separador (`01/04/2321/02/2401/07/24…`). Se pueden separar con patrones de fecha y de número de disposición, pero hace falta una revisión manual.
- El nombre del archivo no siempre coincide con el del documento (por ejemplo, un segundo nombre distinto). El DNI es la clave confiable.
- Las descripciones de carreras están abreviadas de muchas formas. Hay que mapearlas a las siglas de la planilla mensual.

## Otros documentos: Reconocimientos Médicos, notas e informes

Estos documentos confirman cómo funciona el circuito con organismos externos. Reconocimientos Médicos ya trabaja con un sistema provincial (SIE), y la escuela produce notas formales con una lista fija de formularios adjuntos.

| Documento | Qué contiene | Qué implica para el sistema |
| --- | --- | --- |
| **Formulario SR-01** (*Solicitud de Reconocimientos Médicos*, emitido por el sistema SIE) | Número de formulario; establecimiento con CUOF y CUE; docente con DNI, domicilio y revista; si es por familiar enfermo, su nombre, parentesco y lugar de internación. Al dorso, el dictamen: fecha del reconocimiento, tipo de licencia, desde, hasta, cantidad de días corridos y auditor | El **número de SR-01** es el que el libro llama "R.M.". El dictamen define el período (es el "Desde/Hasta de RM" del IL-01). Se carga el número y las fechas del SR-01 y se adjunta el PDF. Para familiar enfermo, los datos del familiar son sensibles. |
| **Nota de elevación de tareas pasivas** (a la Directora Regional) | Nota numerada que eleva el pedido y lista los adjuntos | Es una plantilla de nota de elevación con su **checklist de adjuntos**: nota del docente, **DL 01** (disposición de licencia), **TP 01** (solicitud de tareas pasivas), dictamen de Reconocimientos Médicos, **DJ 01** (declaración jurada de cargos), **DJ 02** (declaración jurada de licencias), certificado médico e historia clínica. |
| **Informe de licencias por docente** (a la Dirección de RR.HH. del Ministerio) | Nota numerada con una tabla: código y artículo, descripción, desde, hasta, días, N° de disposición (`1449-136-2024`), N° de Reconocimiento Médico y quién otorga. Incluye las altas médicas y el total de días | Es un reporte que se genera directamente del historial del docente, filtrado por motivo y con varios años. Sirve, por ejemplo, para los pedidos de largo tratamiento o de tareas pasivas. |
| **Acta de inasistencia** ("Documento sin título") | Constancia de que a cierta fecha el docente no presentó justificativo para inasistencias en determinadas materias y carreras; se envió por mail | Es el paso que convierte una ausencia en injustificada (art. 313). Hay que generarla automáticamente cuando vence el plazo, y registrar el envío. |
| **Observaciones** | Indicaciones de Secretaría para obtener los datos de los docentes | Define el importador inicial: datos personales y materias desde las constancias y las planillas de asistencia, con un tope de 32 horas cátedra. |

**Formularios mencionados que no están en la carpeta:** DL 01, TP 01, DJ 01, DJ 02 y **OL 01**. Este último aparece en el libro como faltante ("FALTA DJ02 y OL01"). Hace falta conseguir los modelos para que el sistema los genere o, al menos, controle que se presentaron.

## Cambios a Impulso License

Los cambios se suman al spec de adecuación a la Ley 647-E; ninguno lo contradice. El cambio de fondo es que la unidad de trabajo pasa a ser la **designación en una materia de una carrera**, y que cada documento de esta carpeta se genera desde el mismo registro en lugar de tipearse.

### 1. Institución y estructura académica

- **Institución:** CUE, CUOF (usado en los números de disposición y en los informes IL), región, localidad, nivel (Superior) y autoridades por nombre (Rectora, Vicerrectora). En un IES, la autoridad que el nomenclador llama "Director" es el **Rector**: se mapea por configuración.
- **Sedes:** la principal más las UES (Concepción del Bermejo, Avia Terai, Napenay).
- **Carreras:** sigla, nombre completo y sede, cargadas desde la "Lista de siglas" de la planilla mensual (unas 30).
- **Unidades curriculares:** nombre, carrera, año y división (`3°2`).
- **Catálogo de cargos con código de la Res. 872/02:** 166 (horas cátedra), 165 (Bedel), 197 (Bibliotecaria), 153 (Director de Estudio), 155 (Secretaria), 151 (Vicerrectora), 116 (Dedicación semiexclusiva), y el resto según la resolución.

### 2. Docente y designación

| Entidad | Campos que se agregan |
| --- | --- |
| `Docente` | `sexo` (F/M, lo exige el IL), `apellidoSoltera`, domicilio (lo pide el SR-01), validación del DNI (8 dígitos, sin puntos ni comas) y detección de duplicados |
| `Designacion` | `cargoCodigo`, `horasCatedra` (1 a 30), `unidadCurricularId`, `sedeId`, `instrumentoDesignacion` (texto y número), `obligacionesMes` (horas × 4; cargo = 4) |
| `PeriodoDesignacion` (nueva) | `alta`, `baja`, `dispAlta`, `dispBaja`, `motivoBaja`, `hastaPrimeraObligacion` (para el "CONTINUA" del InSSSeP). Una designación tiene muchos períodos, como en las constancias de suplentes. |

Regla: se avisa si las horas cátedra activas de un docente superan 32.

### 3. Libro de disposiciones

- **Dos series por año e institución:** `LICENCIAS` y `JUSTIFICADAS` (inasistencias de los arts. 323, 336 y 345). El número se asigna al emitir, sin huecos ni preasignación.
- **Formato:** `NNN/AA` para uso interno y `CUOF-NNN-AAAA` en los informes a RR.HH.
- **Una disposición cubre varias designaciones:** genera una fila por designación en el IL.
- **Actos sin número de disposición:** renuncia y alta médica. **Actos con número propio:** interrupción de licencia, y afectación o traslado transitorio por resolución externa.
- **El código del nomenclador se guarda separado por niveles** (agrupación, motivo, variante) y se muestra con puntos. Nunca se usa el formato pegado.

### 4. Reconocimiento Médico (SR-01)

Entidad `ReconocimientoMedico`: número de SR-01, fecha de solicitud, fecha del reconocimiento, tipo, desde, hasta, días corridos, auditor y PDF adjunto. Los datos del familiar enfermo van como datos sensibles.

- Una licencia de salud queda en **Pendiente de dictamen** ("FALTA RM") hasta que se carga el SR-01.
- El largo tratamiento se modela como una **serie de tramos** (de unos 30 días), cada uno con su SR-01 y su disposición, enlazados a la misma licencia madre. Así se calculan los acumulados de 2 años al 100 % y 1 año al 50 %.
- El **Hasta que otorga la escuela** se guarda aparte del Hasta del Reconocimiento Médico (lo pide el IL-01).

### 5. Documentación y estados del trámite

Lo que hoy son observaciones de texto pasa a ser un checklist por variante con estados:

| Requisito | Se aplica a |
| --- | --- |
| Solicitud de licencia | Todas las licencias solicitadas |
| SR-01 / dictamen de Reconocimientos Médicos | Agrupación 1 |
| DJ 02 (declaración jurada de licencias) y OL 01 | Según la variante (a confirmar) |
| DJ 01 (declaración jurada de cargos), TP 01, historia clínica | Tareas pasivas y largo tratamiento |
| Constancia de examen (5 días) | 2.9 |
| Certificado en 48 h | 2.16 |

Estados derivados: **Documentación incompleta**, **Fuera de término** (presentada después del plazo), **Reservado** y **Continua** (sin fecha hasta).

### 6. Asistencia

- **Calendario escolar del IES:** días de clase por mes, feriados y asuetos con su motivo (el encabezado de la planilla mensual los lista).
- **Registro por designación y día:** presente, ausente con aviso, ausente sin aviso, tardanza o retiro (cada uno justificado o no), paro, y licencia que no incide.
- **Atajos de carga** con las siglas que ya usa Secretaría (EC, AF, LT, NAT, PAP, EXA, ESP), traducidas al código del nomenclador.
- **Acta de inasistencia:** se genera automáticamente cuando vence el plazo para justificar, y se registra la fecha del envío por mail.

### 7. Documentos que genera el sistema

| Documento | Formato | Hoy se hace en |
| --- | --- | --- |
| Disposición de licencia o justificación | PDF | Word |
| **IL-01** e **IL-02** mensuales, con folios y pie de firma | PDF y DOCX (mismo diseño que el modelo oficial) | Word, a mano |
| **Planilla mensual de asistencia** (por cargos y por horas cátedra) | XLSX (mismas columnas) | Excel, a mano |
| **Planilla de asistencia personal anual** (una hoja por designación) | PDF y DOCX | Word, a mano |
| **Constancia de servicios prestados** (normal, suplente con leyenda del InSSSeP, traslado transitorio) | PDF y DOCX | Word, a mano |
| **Informe de licencias por docente** (a RR.HH.) | PDF y DOCX | Word |
| **Nota de elevación** con checklist de adjuntos | PDF y DOCX | Word |
| Acta de inasistencia | PDF | Word |

### 8. Importación inicial

Un asistente de importación con cola de revisión, en este orden:

1. **Planilla mensual en blanco** (`EN BLANCO 2026`): docentes, DNI, designaciones, horas, revista, disposición, materia, año y carrera. Es la fuente más estructurada.
2. **Constancias de servicios** (.doc y .docx): historial de períodos para la antigüedad. Se separan las fechas y disposiciones concatenadas, y lo dudoso va a revisión manual.
3. **Planillas de asistencia personal:** se cruzan con las materias y se completa lo que falte.
4. **Libro `LICENCIAS Y JUST 2026`** y planillas 2025: licencias del año (y del anterior, para los saldos), con el número de disposición y de SR-01.

Cada registro importado guarda el archivo de origen. Los conflictos (dos DNI para un mismo nombre, códigos que no corresponden al artículo) van a revisión manual y nunca se corrigen solos.

### 9. Datos sensibles

Las planillas actuales escriben motivos reservados en columnas de observaciones que circulan. En el sistema, las observaciones de licencias pasan por `SensitiveDataPolicy`. Los documentos que van a la Regional muestran solo código y artículo, que es lo que exige el formulario; el motivo en texto no aparece.

## Plan, criterios de aceptación y preguntas abiertas

La prueba de que la adecuación funciona es reproducir **octubre de 2026** completo desde el sistema (IL-01, IL-02, planilla mensual y planillas personales) y compararlo con lo que Secretaría armó a mano.

### Plan por fases

Estas fases se intercalan con las del spec de la Ley 647-E. La fase 1 de este plan va antes que todo lo demás, porque sin docentes ni designaciones cargadas no hay nada que tramitar.

1. **Estructura e importación:** institución, sedes, carreras, cargos con código, unidades curriculares; importadores de la planilla mensual y de las constancias con cola de revisión.
2. **Libro de disposiciones y Reconocimientos Médicos:** dos series de numeración, actos sin número, entidad SR-01, tramos de largo tratamiento, checklist de documentación y estados.
3. **Asistencia:** calendario escolar del IES, registro diario por designación con tardanzas, retiros y paros, atajos de siglas y acta de inasistencia.
4. **Documentos:** IL-01, IL-02, planilla mensual, planilla personal, constancia de servicios, informe por docente, nota de elevación y disposición.
5. **Histórico:** importación del libro 2026 y de las planillas 2025, y conciliación de saldos.

### Criterios de aceptación

- [ ] Importar `EN BLANCO 2026` crea los \~190 docentes y sus designaciones. Los DNI duplicados o mal escritos aparecen en la cola de revisión y no se crean dos veces.
- [ ] Importar una constancia de suplente con 11 períodos crea 11 `PeriodoDesignacion` con sus disposiciones y fechas correctas.
- [ ] Un docente con horas como titular e interino, con una sola licencia por enfermedad común, genera una disposición y dos filas en el IL-01 (1.1.1 con 309 B1, y 1.1.3 con 331 A).
- [ ] Una inasistencia justificada toma el número siguiente de la serie JUSTIFICADAS y no consume números de la serie LICENCIAS.
- [ ] El IL-01 de un mes no contiene ningún código fuera de la agrupación 1. El IL-02 no contiene ninguno de la agrupación 1.
- [ ] Ningún informe generado tiene fechas inválidas, un hasta anterior al desde, ni un artículo que no corresponda al código y la revista.
- [ ] Una licencia de salud sin SR-01 aparece como "Falta RM" en un tablero y no entra en el IL-01 hasta tener el dictamen.
- [ ] Un largo tratamiento cargado en 13 tramos de 30 días muestra el acumulado y el tramo de haberes vigente.
- [ ] La planilla mensual de octubre de 2026 generada coincide en columnas, filas y totales con la armada a mano, salvo los errores ya identificados.
- [ ] La constancia de servicios de un suplente incluye la leyenda del InSSSeP con el año siguiente.
- [ ] Una licencia reservada no muestra su motivo en ninguna observación de los documentos que salen de la institución.

### Preguntas abiertas para Secretaría

- **Sigla CD.** ¿Qué es? Aparece en 31 designaciones, en muchos docentes con el mismo rango de fechas.
- **Formularios faltantes.** ¿Pueden compartir los modelos de **OL 01, DJ 01, DJ 02, DL 01 y TP 01**? ¿Para qué licencias se exige cada uno?
- **Formato de la disposición.** ¿Hay un modelo de disposición de licencia y otro de justificación de inasistencia? ¿Las dos series reinician cada año?
- **Códigos de cargo.** ¿Tienen la lista completa de la Res. 872/02 que usan? En las planillas aparecen 7.
- **Entrega a la Regional.** ¿Los IL se presentan en papel, en PDF o se cargan en algún sistema (por ejemplo, el SIE)? Define si alcanza con PDF o hace falta otro formato.
- **Calendario escolar.** ¿De dónde salen los días de clase de cada mes? ¿Hay un calendario oficial del Ministerio para el nivel superior?
- **Hojas por docente del libro.** ¿Qué controlan con ellas (saldos, topes, historial)? Eso confirma qué tablero hace falta.
- **Constancias "actualizadas".** ¿Se reemiten por pedido o en una fecha fija? ¿Debe quedar registro de cada emisión?
