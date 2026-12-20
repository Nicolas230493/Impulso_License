BEGIN;
-- Catálogo únicamente. La asignación requiere revisión expresa de cada rol.
INSERT INTO permisos(id,codigo,modulo,descripcion)
VALUES(gen_random_uuid()::text,'carga.excepcion','cargos','Autorizar excepciones de carga como directivo')
ON CONFLICT(codigo) DO NOTHING;

CREATE VIEW conciliacion_academica AS
 SELECT 'carrera_sede' AS problema,c.id FROM carreras c JOIN sedes s ON s.id=c.sede_id
 WHERE c.institucion_id<>s.institucion_id
 UNION ALL SELECT 'unidad_carrera',e.id FROM espacios_curriculares e JOIN carreras c ON e.carrera_id=c.id
 WHERE e.institucion_id<>c.institucion_id;

DO $$ BEGIN
 IF EXISTS(SELECT FROM conciliacion_academica) THEN
   RAISE EXCEPTION 'Resolver conciliacion_academica';
 END IF;
END $$;

CREATE FUNCTION referencia_institucional() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 CASE TG_TABLE_NAME
 WHEN 'carreras' THEN
   IF NEW.sede_id IS NULL OR EXISTS(SELECT FROM sedes WHERE id=NEW.sede_id AND institucion_id=NEW.institucion_id) THEN RETURN NEW; END IF;
 WHEN 'espacios_curriculares' THEN
   IF NEW.carrera_id IS NULL OR EXISTS(SELECT FROM carreras WHERE id=NEW.carrera_id AND institucion_id=NEW.institucion_id) THEN RETURN NEW; END IF;
 WHEN 'ExcepcionCarga' THEN
   IF EXISTS(SELECT FROM docentes d JOIN usuarios u ON d.institucion_id=u.institucion_id
     WHERE d.id=NEW."docenteId" AND u.id=NEW."actorId") THEN RETURN NEW; END IF;
 WHEN 'ConstanciaEmitida' THEN
   IF EXISTS(SELECT FROM docentes d JOIN usuarios u ON d.institucion_id=u.institucion_id
     WHERE d.id=NEW."docenteId" AND u.id=NEW."emisorId") THEN RETURN NEW; END IF;
 END CASE;
 RAISE EXCEPTION 'Institución incompatible' USING ERRCODE='23514';
END $$;
CREATE TRIGGER carrera_propia BEFORE INSERT OR UPDATE ON carreras FOR EACH ROW EXECUTE FUNCTION referencia_institucional();
CREATE TRIGGER espacio_propio BEFORE INSERT OR UPDATE ON espacios_curriculares FOR EACH ROW EXECUTE FUNCTION referencia_institucional();
CREATE TRIGGER excepcion_propia BEFORE INSERT ON "ExcepcionCarga" FOR EACH ROW EXECUTE FUNCTION referencia_institucional();
CREATE TRIGGER constancia_propia BEFORE INSERT ON "ConstanciaEmitida" FOR EACH ROW EXECUTE FUNCTION referencia_institucional();

CREATE FUNCTION proteger_tipo_cargo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM designaciones WHERE cargo_id=OLD.id) THEN
   RAISE EXCEPTION 'El tipo de un cargo utilizado es estable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tipo_estable BEFORE UPDATE OF tipo ON cargos FOR EACH ROW WHEN(OLD.tipo<>NEW.tipo)
 EXECUTE FUNCTION proteger_tipo_cargo();

-- El contexto pertenece al momento de alta. Un cambio de catálogo no debe propagarse en la baja.
CREATE TRIGGER conservar_contexto BEFORE UPDATE ON periodos_designacion FOR EACH ROW
 WHEN (NEW.contexto IS DISTINCT FROM OLD.contexto OR NEW.created_at<>OLD.created_at OR NEW.origen IS DISTINCT FROM OLD.origen)
 EXECUTE FUNCTION preservar_historia();
COMMIT;

