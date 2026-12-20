# SPEC-005 — Resultado: importación histórica controlada

**Nota de procedencia (20/12/2026):** este informe **no existía en el repositorio**. El commit `4e340ba` («spec 001 al 005») incluye el código, la migración `20261222100000_importacion_controlada` y la prueba `backend/test/importacion005.cjs`, pero no `docs/SPEC-005_RESULTADO.md`. No había evidencia previa que preservar. Se redacta durante la ejecución de SPEC-005B con evidencia reproducida en el laboratorio efímero, sin reconstruir resultados no observados.
**Estado:** backend RESUELTO TECNICAMENTE desde SPEC-005. La integración de la UI estaba rota (H-009/RF-14 no cumplidos de punta a punta) y se cerró en SPEC-005B. Detalle en `docs/SPEC-005B_RESULTADO.md`.

## Matriz IMP-001..010, H-009, RF-14

| Ítem | Estado | Evidencia |
|---|---|---|
| IMP-001 Catálogo de fuentes y mapeos versionados | Cumplido | `MapeoImportacion` inmutable. Planilla mensual v1 («modelo EN BLANCO 2026») y constancia de servicios v1 (.docx). `importacion005.cjs` IMP-001 |
| IMP-002 Recepción y extracción segura | Cumplido | Formatos: **.xlsx** (planilla) y **.docx** (constancias). Rechazados con mensaje: PDF (sin OCR), CSV/TSV/TXT, .xlsm/.xltm/.xlsb, .doc (Word 97-2003), docx con macros y ZIP inseguro; > 10 MB → 413. Celdas exportadas como texto literal. `importacion005` I17, I18, I20; `importacion005b` I5B-27 |
| IMP-003 Staging, deduplicación y conciliación | Cumplido | Lote + ítems con clave de fuente; mismo archivo → mismo lote; misma fila en otro archivo → OMITIR; conflictos (DNI, nombre, alta, horas) a conciliación DB-006. I02, I05, I06, I09 |
| IMP-004 Aplicación controlada | Cumplido | Vista previa con huella del plan; aplicación con `{clave, planHuella}`; modo atómico (≤ 300 filas) o parcial autorizado con motivo; guard de cierre; autorización para fuentes de años anteriores. I08, I10–I14, I21 |
| IMP-005 Compensación y recuperación | Cumplido | Vista previa con huella, motivo, clave propia; conflictos ante cambios posteriores, dependencias o meses cerrados; trigger de BD. I15, I16; `importacion005b` I5B-24/25 |
| IMP-006 Contrato tipado y validación (005B) | Cumplido en 005B | `frontend/src/services/importaciones.ts` |
| IMP-007 Máquina de estados y persistencia de UI (005B) | Cumplido en 005B | `frontend/src/pages/Importaciones.tsx`; `navegador005b` |
| IMP-008 Idempotencia y huella (005B) | Cumplido en 005B (con corrección de concurrencia en el backend) | `importacion005b` I5B-05/06/07/08/13/16 |
| IMP-009 Errores, confirmación y conciliación (005B) | Cumplido en 005B | `navegador005b` I5B-04/09/10/14/21/23 |
| IMP-010 Compensación y protección de datos (005B) | Cumplido en 005B | `navegador005b` I5B-24; `importacion005b` I5B-24/25 |
| H-009 Idempotencia global de importaciones | Cumplido de punta a punta tras 005B | ver arriba |
| RF-14 Importación controlada de planillas y documentación histórica | Cumplido técnicamente; importación real pendiente de autorización | ver arriba |

## Esquema y migraciones
Migración `20261222100000_importacion_controlada` (n.º 19): mapeos, versión del lote, `legado`, `periodoFuente`, `ImportacionAplicacion` (`@@unique([institucionId, clave])`, `compensaId @unique`), `ImportacionCambio` y triggers de inmutabilidad. SPEC-005B no agrega migraciones.

## Pruebas reproducidas el 20/12/2026 (laboratorio efímero, PostgreSQL 16, Node 22.24.0)
- `node test/importacion005.cjs`: IMP-001, I02, I05–I21 y la compensación con mes cerrado OK (`FIN importacion005`).
- `node test/importacion005.cjs --upgrade` sobre 18 migraciones + `legado005.sql` → 20 migraciones: **I22 actualización OK**.
- Unitarias, E2E, builds y demás regresiones: ver `docs/SPEC-005B_RESULTADO.md` §8.

## Límites y pendientes
- No se importaron expedientes reales: hace falta autorización formal, la acreditación documental de SPEC-004B y un respaldo previo.
- Formatos institucionales definitivos sin confirmar con Secretaría; PDF/OCR y .doc siguen sin soporte, por diseño.
