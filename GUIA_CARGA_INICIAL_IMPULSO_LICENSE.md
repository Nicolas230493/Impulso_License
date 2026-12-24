# Impulso License — Carga inicial híbrida del IES Juan Mantovani

**Estado:** fixture lógico preparado, pendiente de adaptar y ejecutar en el repositorio actualizado. No es una migración ni un dump PostgreSQL. No crear un modelo paralelo al existente.

## 1. Fuentes y límites

- [Carpeta institucional](https://drive.google.com/drive/folders/1KObr2WI2aYhmPteSKgLTCxFBRU8IABcW).
- [Observaciones](https://docs.google.com/document/d/17vVzIAEnIO0I7olpIklh3-OWAAZIkVIkTYfs3trm5bI/edit): datos docentes y carga horaria; 32 horas es umbral del relevamiento, no norma acreditada.
- [EN BLANCO 2026.xlsx](https://docs.google.com/spreadsheets/d/1Ktxd-nKhd2bEKH4bKqHWJocDaasAsd08/edit): encabezado (IES Juan Mantovani, CUE 220107700, CUOF 1449, Región IV-A, Pcia. R. Sáenz Peña), cinco siglas de carreras y etiquetas de cargos. Aunque su nombre dice «EN BLANCO», incluye personas; no copiar sus filas identificables. Catálogos observados, sujetos a validación institucional.
- [PLANILLA MODELO 2026](https://docs.google.com/document/d/1ywKVDxzg5Cbig3D5qSEaOFZnM8N_nWsQ/edit): estructura de asistencia, sin asumir fórmulas ni glosario oficial.
- Planes, oferta, sede de muestra, personas, horas, disposiciones DEMO, asistencia, licencias, calendario de muestra e importaciones son simulados. No se atribuyen registros laborales o médicos a personas reales. No usar como información oficial.

## 2. Entrada y alcance

`DATOS_INICIALES_IMPULSO_LICENSE.json` es un conjunto reproducible de datos y escenarios. Los identificadores, atributos y estados son **conceptuales**, no nombres garantizados en Prisma. No enviar directamente este archivo al endpoint de importación. Las secciones `cierresSolicitados`, `documentosSolicitados`, `lotesPrueba` y `casosPrueba` son instrucciones/expectativas, no filas Prisma.

| Entidad lógica | Cantidad | Observación |
|---|---:|---|
| Institución | 1 | Identificación observada |
| Carreras | 5 | Siglas observadas |
| Sede / planes / unidades / ofertas | 1 / 5 / 5 / 10 | Estructura demo; dos nombres de unidades observados |
| Personal / cargos | 12 / 4 | Personas ficticias; tipos de cargo observados |
| Designaciones / períodos | 14 / 16 | Incluye períodos históricos, cambio de atributos y reingreso |
| Horarios / eventos calendario | 16 / 2 | Franjas de muestra, no calendario integral |
| Obligaciones / asistencia | 90 / 85 | Cinco sin registro deliberadamente |
| Licencias | 3 | Dos solicitudes válidas como demo y un caso negativo, no aplicar este último |
| Cierres / documentos | 3 / 3 | Acciones de prueba condicionadas |
| Lotes históricos | 1 | Tres filas con coincidencia, ambigüedad y conflicto |

## 3. Instrucciones de implementación para Codex

1. Leer `schema.prisma`, migraciones, seed existente, servicios de dominio, configuración, SPEC-001/001B/002/003/004/004B/005/005B y estados de 006/007. Registrar rama/commit, sin revertir cambios del usuario. Verificar si existen múltiples esquemas o seed previo.
2. Preparar matriz de mapeo: sección/campo lógico → modelo/campo/enum/servicio real, claves únicas, FK, restricciones SQL y tratamiento de campos obligatorios. Si hay discrepancia, adaptar el archivo de datos o el adaptador, no eliminar invariantes ni inventar tablas. No simular evidencias. Si se requiere DNI, escoger identificadores de prueba explícitamente reservados por el proyecto; no buscar ni generar DNI de personas reales. Contraseñas de cuentas demo mediante variables privadas o creación controlada, sin contraseñas fijas públicas.
3. Utilizar base PostgreSQL 16 local desechable con nombre y host explícitamente autorizados para DEMO. El comando debe fallar fuera de modo demo, en producción, si no hay confirmación de destino o si encuentra datos de otra institución no esperados. Nunca imprimir credenciales ni URL completa. No conectar Neon o Supabase aún.
4. Ejecutar migraciones vigentes en base vacía; no modificar migraciones aplicadas. `prisma validate`, generación y comandos reales según la versión del proyecto. Crear seed dedicado y ejecutable a demanda; no reemplazar seed de producción, ni ejecutar reset contra bases existentes. Usar servicio canónico de dominio para altas/reingresos, asistencia, licencia, rectificación, cierre e importación según requisitos. Para catálogos simples, usar claves estables, transacciones y upsert sin sobrescritura destructiva; validar conflictos. En segunda ejecución retornar mismas referencias o indicar conflicto; no duplicar ni rectificar silenciosamente.
5. Orden: institución → sede → catálogos/carreras → planes/unidades/ofertas → personal/cargos → designaciones/períodos → horarios/calendario → obligaciones → asistencia → licencias en estados admisibles → cierre/documentos → importaciones de prueba. No insertar directamente estados finales para eludir reglas, autorizaciones, saldos, snapshots o auditoría. No recrear obligaciones por fechas desconocidas. Las franjas son muestra parcial: no inferir equivalencia de horas cátedra con minutos, completar horarios solo con nuevas fixtures explícitamente sintéticas si el dominio lo exige.
6. Crear roles y usuarios de prueba mediante flujo existente (administración, secretaría, autoridad y consulta según matriz real); asignación mínima y credenciales fuera del repo. Separar institución, sede y acceso por objeto. Nunca registrar diagnósticos, archivos médicos ni nombres reales.
7. Validar licencias con régimen de pruebas aislado exclusivamente si el producto lo permite; si falta artículo/regla acreditada, dejar en borrador o escenario de test. No acreditar DEMO-SIN-NORMA, no activar artículos inventados. Calcular tramos de la primera solicitud: 10/03–15/03 y 16/03–20/03, 11 días civiles únicos. Segunda: 28/03–31/03 y 01/04–03/04, 7 días civiles únicos. Los saldos y días hábiles se calculan solo con reglas correspondientes.
8. Ejecutar el preflight real para el cierre de febrero. El dataset base incluye solo una semana de febrero y no es un universo completo: completar un escenario de cierre aislado y coherente o dejarlo abierto documentando por qué. Nunca insertar CERRADO a la fuerza. Probar en dicho escenario la reapertura, recierre y guard de meses afectados. Mantener marzo/abril abiertos para explorar.
9. Generar vistas previas en modo demostración, con leyenda «NO OFICIAL» y sin firmas; conservar snapshot histórico al rectificar. Si no existe modalidad segura de preview, no emitir documentos; reportar bloqueo.
10. Adaptar lote de tres filas al formato/mapeo realmente soportado, cargarlo en staging y revisar conflictos. La fila ambigua no recibe fecha inventada. Usar validación, aprobación y aplicación según permisos; la API devuelve `planHuella`, se presenta junto a `clave` válida conforme al contrato 005B. Reintentos no duplican. No aplicar conflictos ni saltar preflight; distinguir carga lógica de importación de archivos reales 2025/2026.

## 4. Pruebas y aceptación

- Verificar todas las referencias y restricciones en PostgreSQL real; comparar conteos esperados y registrar cualquier ajuste explicado a fixtures. No es obligatorio insertar el caso negativo ni objetos de expectativas.
- Ejecutar seed dos veces, verificar IDs/contadores estables, sin duplicación de registros, saldos, auditorías de negocio o documentos. Prueba de rollback contra error inyectado durante un lote lógico.
- Agente 01: 26 horas antes del 16/03 y 32 desde esa fecha; ejercicio de alta concurrente por sobre umbral en una política demo explícita. No certificar umbral legal.
- Verificar la baja/reingreso y las consultas históricas; una licencia sin vigencia no se autoriza. Asistencia sin registro no es ausencia. Tardanza y licencia no duplican totales. Validar solapes y conflictos mediante servicios reales.
- Confirmar que los períodos cerrados bloquean las escrituras y no cambian los snapshots, con prueba de concurrencia; registrar excepciones solo si el dominio las permite.
- E2E navegador: ver cinco carreras, ficha del agente, historial y cambio de revista, asistencia, licencia y preview, importación y su recibo. Usuario sin permiso recibe rechazo. El botón de aplicación conserva clave y huella; repetir solicitud no duplica mutaciones.
- Verificar builds, Prisma, migraciones, suites existentes, restauración de copia desechable y ausencia de datos reales en registros de prueba.
- Entregar informe con mapeo, archivos modificados, comandos reproducibles, conteos, resultados de tests, requisitos bloqueados por acreditación institucional y guía de arranque demo. No declarar éxito si la base no pudo levantarse.

## 5. Próximo paso

Compartir el esquema real y la carpeta de migraciones (sin .env); después preparar el adaptador TypeScript/Prisma específico y, si hace falta, pedir código de los servicios pertinentes. No desplegar, publicar datos ni cambiar producción. La carga institucional real de personal deberá seguir más adelante un circuito de autorización, análisis de archivos, staging, conciliación y revisión de privacidad independiente.
