# SPEC-008 · Validación funcional y operativa

## R0 · 22/12/2026 21:30 ART · EN CURSO

Linux Mint 22.3, rama main, c6c575a74b757d161864acdbdef42b850ad61ee7 más cambios locales. Node 22.24.0, Prisma 6.19.3, PostgreSQL 16.16, 21 migraciones. Al comenzar había cambios de carga Mantovani, README, tsconfig, ley647.e2e, los dos componentes de solicitud, el selector y sus pruebas, fixture, guía y SPEC sin confirmar. Se conservan. Solo personas ficticias y Docker local. Sin producción, cuentas externas ni publicación.

| Área | Entrada | Evidencia y siguiente prueba |
|---|---|---|
| R0 | EN CURSO | Baseline en laboratorio DB-008 con rol limitado, builds y Jest en curso |
| FUN-005 P0 | FALLÓ | tmpfs y --rm confirmados con inspect. Separar volumen, directorio privado y restauración |
| FUN-001 P0 | PARCIAL | La solución inicial ofrece un borrador. Probar circuito con catálogo ficticio y selección por fecha |
| FUN-002 P1 | PENDIENTE | Faltan receptor independiente y circuito DEMO |
| FUN-003 P1 | PENDIENTE | Validaciones, navegación y medición con operador |
| FUN-004 P1 | PARCIAL | Fixture original, ver [carga](CARGA_INICIAL_MANTOVANI.md). Completar mes sintético |
| UAT | PENDIENTE | 0/18 aceptadas por operador. La automatización se contabiliza aparte |

### Incidencias abiertas y antecedentes

- INC-008-001 P0, Secretaría, /solicitudes/nueva. En MANTODEMO abrir el selector. La consulta de vigentes filtraba el único tipo inactivo y dejaba la lista vacía. Dos borradores, cero motivos, régimen PRUEBA inactivo. Corrección local anterior a esta ronda en tiposBorrador.ts y SolicitudForm, probada en Chrome con mantovani-licencias.mjs sobre una copia. Repetir con catálogo y permisos reales del entorno de prueba. Responsable técnico del formulario.
- INC-008-002 P0, operación local. En scripts/mantovani.py crear utiliza tmpfs en PGDATA, eliminación automática y adjuntos en /tmp. Reiniciar solo Vite no verifica durabilidad. No detener ese contenedor. Responsable técnico de infraestructura local.
- INC-008-003 P1, Secretaría y Dirección. El fixture carece de receptor y tipos tramitables. El servidor impide recibir la propia carga. Se necesitan tres identidades en el ensayo. No promover DEMO-SIN-NORMA. Responsable del fixture.
- INC-008-004 P1, formulario y API. NomencladorService.listar elegía la regla de hoy y SolicitudForm filtraba por revista actual. datosDerivados no distinguía el espejo de un motivo ni el retiro del tipo. Verificar alta y edición con períodos históricos, IDs inválidos y permisos. Responsable técnico de licencias.

### Inventario de la base de trabajo

001/001B y 002 aportan períodos, proyección de obligaciones, calendario y locks. 003 aporta tramos, libro de saldos, preflight, revisiones y triggers. 004/004B conservan la emisión bloqueada sin acreditación. 005/005B usan staging, clave, planHuella y recibo. 006 documenta riesgos residuales del laboratorio. 007 solo preparó la fase local. Ver informes de cada SPEC en esta carpeta. No se heredan sus resultados como pruebas de esta ronda. Se mantienen los guards, DTO, servicios, claves de negocio y esquema existentes. No se identifica una necesidad de migración nueva para corregir el selector o la persistencia.

## 21:35 ART · Ronda B

R0 → PARCIAL. Build backend correcto. Primer Jest dentro del sandbox, 504/511. Tres fallos de listen EPERM y cuatro aserciones de stderr vacío del subproceso de seed. Al ejecutar con Node 22 y permisos de loopback, 29/29 suites y 511/511 pruebas correctas sin cambiar esas pruebas. CI con navegador en curso.

FUN-005 → PARCIAL. Nueva instancia en 127.0.0.1:55458, base impulso_mantovani_demo008 y volumen impulso-mantovani-008. Prisma validate, deploy desde vacío y status correctos. Primera carga con huella abreviada 0aea931b989620f4 y 111 auditorías antes del circuito. Segunda pasada sin escritura y nueva invocación conservada. 90 obligaciones de muestra con 85 registros. Febrero completo tiene 56 programadas y 42 pendientes. Copia inicial 20261223T003422Z-ac0c79, 387090 bytes, SHA-256 1598731e926ce6296b318cb910afea9c5a12ffb9b4bbec600ae5f4cbb94c2b8e, sin archivos todavía. Falta restauración y reinicio controlado.

FUN-004 → PARCIAL. Se agregó Recepción con revisión sin decisión, dos motivos del régimen DEMO-008 y sus variantes v1. Los borradores PRUEBA siguen inactivos. Solo se opera sobre datos nuevos, sin transferir sesiones ni cambios de la demo temporal. Para el operador queda pendiente comparar el acceso tras reiniciar.
