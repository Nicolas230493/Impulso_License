-- Ejecutar después de SPEC-001, antes de 001B. Solo conteos, sin datos de agentes.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT problema,count(*) FROM conciliacion_laboral GROUP BY problema;
SELECT problema,count(*) FROM conciliacion_academica GROUP BY problema;
SELECT count(*) AS periodos,
       count(*) FILTER (WHERE contexto IS NULL OR contexto->>'fuente'='legacy') AS contexto_pendiente,
       count(*) FILTER (WHERE "ofertaId" IS NULL) AS sin_oferta,
       count(*) FILTER (WHERE NULLIF(trim(disp_alta),'') IS NULL) AS sin_instrumento
FROM periodos_designacion;
SELECT estado,count(*) FROM importaciones_items GROUP BY estado ORDER BY estado;
SELECT estado,count(*) FROM solicitudes_licencias GROUP BY estado ORDER BY estado;
SELECT count(*) AS constancias FROM "ConstanciaEmitida";
SELECT count(*) AS vinculos_incompatibles FROM solicitudes_designaciones v
JOIN solicitudes_licencias s ON s.id=v.solicitud_id JOIN designaciones g ON g.id=v.designacion_id
JOIN docentes d ON d.id=g.docente_id
WHERE s.docente_id<>g.docente_id OR s.institucion_id<>d.institucion_id;
SELECT count(*) AS sin_cobertura_completa FROM solicitudes_designaciones v
JOIN solicitudes_licencias s ON s.id=v.solicitud_id
WHERE NOT coalesce((SELECT range_agg(daterange(p.alta,p.baja,'[]')) @> daterange(s.fecha_desde,s.fecha_hasta,'[]')
  FROM periodos_designacion p WHERE p.designacion_id=v.designacion_id),false);
SELECT count(*) AS lotes_repetidos FROM (
 SELECT 1 FROM importaciones_lotes GROUP BY institucion_id,tipo,sha256 HAVING count(*)>1
) repetidos;
SELECT count(*) AS claves_sin_validar FROM pg_constraint WHERE contype='f' AND NOT convalidated;
COMMIT;
