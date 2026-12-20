-- SPEC-005 · I22: lotes de importación anteriores a SPEC-005 (sintéticos), cargados en el estado de SPEC-004 (18 migraciones).
-- Uno aplicado (con la entidad que creó) y otro analizado y pendiente. La actualización los marca como legado sin inventar
-- mapeo, clave de fuente, aplicaciones ni recibos.
BEGIN;
DO $$ BEGIN
 IF current_database() !~ '^spec001_test_[0-9]+$' OR current_user<>'lic_test'
 OR (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL)<>18
 THEN RAISE EXCEPTION 'Se requiere el laboratorio de SPEC-001B en el estado de SPEC-004'; END IF;
END $$;
WITH base AS (
 SELECT d.id docente, d.institucion_id inst, u.id usuario FROM docentes d
 JOIN LATERAL (SELECT id FROM usuarios WHERE institucion_id=d.institucion_id ORDER BY email LIMIT 1) u ON true
 ORDER BY d.legajo LIMIT 1
)
INSERT INTO importaciones_lotes(id,institucion_id,tipo,archivo_nombre,sha256,estado,resumen,creado_por_id,created_at,aplicado_en)
SELECT 'fc000000-0000-4000-8000-00000000000'||n, inst, 'PLANILLA_MENSUAL', 'legado005-'||n||'.xlsx', repeat(n::text,64),
  (CASE n WHEN 1 THEN 'APLICADO' ELSE 'ANALIZADO' END)::"EstadoLoteImportacion", '{"origen":"legado005"}', usuario,
  TIMESTAMP '2026-12-01 10:00:00', CASE n WHEN 1 THEN TIMESTAMP '2026-12-01 11:00:00' END
FROM base CROSS JOIN (VALUES (1),(2)) v(n);
INSERT INTO importaciones_items(id,lote_id,fila,dni,datos,estado,problemas,entidad_id)
SELECT 'fc100000-0000-4000-8000-00000000000'||n, 'fc000000-0000-4000-8000-00000000000'||n, 6, '20999000', '{"origen":"legado005"}',
  (CASE n WHEN 1 THEN 'APLICADO' ELSE 'NUEVO' END)::"EstadoItemImportacion", '{}', CASE n WHEN 1 THEN (SELECT docente FROM (
    SELECT d.id docente FROM docentes d ORDER BY d.legajo LIMIT 1) x) END
FROM (VALUES (1),(2)) v(n);
DO $$ BEGIN
 IF (SELECT count(*) FROM importaciones_lotes WHERE archivo_nombre LIKE 'legado005-%')<>2 OR
    (SELECT count(*) FROM importaciones_items WHERE id LIKE 'fc1%')<>2 THEN RAISE EXCEPTION 'Fixture inesperado'; END IF;
END $$;
COMMIT;
