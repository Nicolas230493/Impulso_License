-- SPEC-004 · D19: una constancia emitida antes de SPEC-004 (sintética). La actualización no la modifica ni la convierte.
INSERT INTO "ConstanciaEmitida"(id,"docenteId","emisorId",corte,emitida,plantilla,datos,sha256)
SELECT 'fd000000-0000-4000-8000-000000000001', d.id, u.id, DATE '2026-11-30', TIMESTAMP '2026-11-30 12:00:00', 'servicios-v1',
  '{"filas":[["Cargo heredado","Titular","","","01/03/2020","Continúa"]],"fuentes":[],"origen":"legado004"}'::jsonb, repeat('a',64)
FROM docentes d JOIN usuarios u ON u.institucion_id=d.institucion_id
ORDER BY d.id, u.id LIMIT 1;
