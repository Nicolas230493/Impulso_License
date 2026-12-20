BEGIN;
-- Las filas antiguas ya corregidas no son evidencia de su contenido original.
ALTER TABLE importaciones_items ADD COLUMN original jsonb, ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);
CREATE FUNCTION conservar_origen_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   NEW.original=jsonb_build_object('fila',NEW.fila,'dni',NEW.dni,'datos',NEW.datos,'problemas',NEW.problemas);
 ELSE
   IF (NEW.original,NEW.lote_id,NEW.fila) IS DISTINCT FROM (OLD.original,OLD.lote_id,OLD.fila)
     OR OLD.estado IN ('APLICADO','DESCARTADO') THEN
     RAISE EXCEPTION 'Evidencia de importación protegida' USING ERRCODE='23514';
   END IF;
   NEW.version=OLD.version+1;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER origen_item BEFORE INSERT OR UPDATE ON importaciones_items FOR EACH ROW EXECUTE FUNCTION conservar_origen_item();
CREATE TRIGGER conservar_items BEFORE DELETE OR TRUNCATE ON importaciones_items FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_lotes BEFORE UPDATE OF sha256, institucion_id, tipo OR DELETE OR TRUNCATE ON importaciones_lotes FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

CREATE VIEW conflictos_vinculo AS
 SELECT v.solicitud_id,v.designacion_id FROM solicitudes_designaciones v
 JOIN solicitudes_licencias s ON s.id=v.solicitud_id JOIN designaciones g ON g.id=v.designacion_id
 JOIN docentes d ON d.id=g.docente_id WHERE s.docente_id<>g.docente_id OR s.institucion_id<>d.institucion_id;
CREATE FUNCTION validar_ambito_historico() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 CASE TG_TABLE_NAME
 WHEN 'solicitudes_designaciones' THEN
  IF EXISTS(SELECT FROM solicitudes_licencias s JOIN docentes d ON d.id=s.docente_id
    JOIN designaciones g ON g.docente_id=d.id WHERE s.id=NEW.solicitud_id AND g.id=NEW.designacion_id
    AND s.institucion_id=d.institucion_id) THEN RETURN NEW; END IF;
 WHEN 'CoberturaAprobada' THEN
  IF EXISTS(SELECT FROM solicitudes_licencias s JOIN usuarios u ON u.institucion_id=s.institucion_id
    WHERE s.id=NEW."solicitudId" AND u.id=NEW."actorId")
    AND NOT EXISTS(SELECT FROM conflictos_vinculo WHERE solicitud_id=NEW."solicitudId")
    AND jsonb_typeof(NEW.datos)='array' AND jsonb_array_length(NEW.datos)>0 THEN RETURN NEW; END IF;
 WHEN 'CambioIncidencia' THEN
  IF EXISTS(SELECT FROM "Incidencia" i JOIN usuarios u ON u.institucion_id=i."institucionId"
    WHERE i.id=NEW."incidenciaId" AND i.version=NEW.version AND u.id=NEW."actorId") THEN RETURN NEW; END IF;
 END CASE;
 RAISE EXCEPTION 'Identidad o institución incompatible' USING ERRCODE='23514';
END $$;
CREATE TRIGGER vinculo_propio BEFORE INSERT OR UPDATE ON solicitudes_designaciones FOR EACH ROW EXECUTE FUNCTION validar_ambito_historico();
CREATE TRIGGER cobertura_propia BEFORE INSERT ON "CoberturaAprobada" FOR EACH ROW EXECUTE FUNCTION validar_ambito_historico();
CREATE TRIGGER cambio_propio BEFORE INSERT ON "CambioIncidencia" FOR EACH ROW EXECUTE FUNCTION validar_ambito_historico();
COMMIT;
