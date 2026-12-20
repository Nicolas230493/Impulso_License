-- Solo para una base del laboratorio marcada, en el estado de SPEC-002 (16 migraciones) con su seed.
-- Licencias heredadas sintéticas para C10: con y sin evidencia de autorización, no efectivas y automáticas.
BEGIN;
DO $$ BEGIN
 IF current_database() !~ '^spec001_test_[0-9]+$' OR current_user<>'lic_test'
 OR (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL)<>16
 THEN RAISE EXCEPTION 'Se requiere el laboratorio de SPEC-001B'; END IF;
END $$;
WITH base AS (
 SELECT d.id docente, d.institucion_id inst, g.id designacion, u.id usuario, m.id motivo, t.id tipo
 FROM docentes d
 JOIN LATERAL (SELECT id FROM designaciones WHERE docente_id=d.id ORDER BY id LIMIT 1) g ON true
 JOIN LATERAL (SELECT id FROM usuarios WHERE institucion_id=d.institucion_id ORDER BY email LIMIT 1) u ON true
 JOIN motivos_licencia m ON m.codigo='2.3'
 JOIN regimenes_licencias r ON r.id=m.regimen_id AND r.institucion_id=d.institucion_id
 JOIN tipos_licencias t ON t.motivo_id=m.id
 WHERE d.legajo='D-001'
), filas(n,estado,origen,desde,hasta,dias,acreditada) AS (VALUES
 (1,'AUTORIZADA','SOLICITUD',DATE '2026-04-06',DATE '2026-04-08',3,true),
 (2,'AUTORIZADA','SOLICITUD',DATE '2026-04-13',DATE '2026-04-14',2,false),
 (3,'ANULADA','SOLICITUD',DATE '2026-04-20',DATE '2026-04-21',2,true),
 (4,'AUTORIZADA','AUTOMATICA',DATE '2026-04-27',DATE '2026-04-28',2,true)
)
INSERT INTO solicitudes_licencias(id,institucion_id,numero,docente_id,tipo_licencia_id,motivo_id,fecha_desde,fecha_hasta,dias_computados,
 estado,origen,solicitante_id,updated_at)
SELECT 'fe000000-0000-4000-8000-00000000000'||f.n,b.inst,'LEG-003-'||f.n,b.docente,b.tipo,b.motivo,f.desde,f.hasta,f.dias,
 f.estado::"EstadoSolicitud",f.origen::"OrigenLicencia",b.usuario,now()
FROM base b CROSS JOIN filas f;
INSERT INTO solicitudes_designaciones(solicitud_id,designacion_id)
SELECT s.id,(SELECT id FROM designaciones WHERE docente_id=s.docente_id ORDER BY id LIMIT 1)
FROM solicitudes_licencias s WHERE s.numero LIKE 'LEG-003-%';
-- Evidencia de autorización solo en 1, 3 y 4: la 2 queda "autorizada" sin rastro (dato histórico ambiguo).
INSERT INTO historial_estados(id,solicitud_id,estado_nuevo,usuario_id)
SELECT gen_random_uuid()::text,s.id,'AUTORIZADA',s.solicitante_id FROM solicitudes_licencias s
WHERE s.numero IN ('LEG-003-1','LEG-003-3','LEG-003-4');
DO $$ BEGIN IF (SELECT count(*) FROM solicitudes_licencias WHERE numero LIKE 'LEG-003-%')<>4 THEN RAISE EXCEPTION 'Fixture inesperado'; END IF; END $$;
COMMIT;
