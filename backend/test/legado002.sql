-- Solo para una base del laboratorio marcada, con seed anterior a SPEC-002.
BEGIN;
DO $$ BEGIN
 IF current_database() !~ '^spec001_test_[0-9]+$' OR current_user<>'lic_test'
 OR (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL)<>15
 THEN RAISE EXCEPTION 'Se requiere el laboratorio de SPEC-001B'; END IF;
END $$;
WITH origen AS (
 SELECT g.id, g.docente_id, d.institucion_id FROM designaciones g JOIN docentes d ON d.id=g.docente_id
 WHERE d.legajo='D-001' ORDER BY g.id LIMIT 1
)
INSERT INTO horarios(id,designacion_id,dia_semana,hora_desde,hora_hasta)
 SELECT gen_random_uuid()::text,id,1,'13:00','14:00' FROM origen
 UNION ALL SELECT gen_random_uuid()::text,id,1,'15:00','16:00' FROM origen;
INSERT INTO asistencias(id,institucion_id,docente_id,designacion_id,fecha,estado,registrada_por_id,updated_at)
 SELECT 'ff000000-0000-4000-8000-00000000000'||v.n,d.institucion_id,d.id,g.id,v.fecha,'AUSENTE',
 (SELECT id FROM usuarios WHERE institucion_id=d.institucion_id LIMIT 1),now()
 FROM docentes d JOIN LATERAL (SELECT id FROM designaciones WHERE docente_id=d.id ORDER BY id LIMIT 1) g ON true
 CROSS JOIN (VALUES(1,DATE '2026-03-02'),(2,DATE '2026-03-08')) v(n,fecha) WHERE d.legajo='D-001';
DO $$ BEGIN IF (SELECT count(*) FROM asistencias)<>2 THEN RAISE EXCEPTION 'Fixture inesperado'; END IF; END $$;
COMMIT;
