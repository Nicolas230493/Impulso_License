BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
LOCK TABLE designaciones, periodos_designacion IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT FROM conciliacion_laboral) THEN
   RAISE EXCEPTION 'Resolver conciliacion_laboral antes de endurecer';
 END IF;
END $$;

ALTER TABLE periodos_designacion
 ADD CONSTRAINT fechas_periodo CHECK (baja IS NULL OR baja>=alta),
 ADD CONSTRAINT atributos_periodo CHECK (revista IS NOT NULL AND (horas IS NULL OR horas>0)),
 ADD CONSTRAINT periodos_disjuntos EXCLUDE USING gist
 (designacion_id WITH =, daterange(alta,baja,'[]') WITH &&);
ALTER TABLE "ReglaCarga" ADD CHECK (umbral>0 AND (hasta IS NULL OR hasta>=desde)),
 ADD EXCLUDE USING gist ("institucionId" WITH =,daterange(desde,hasta,'[]') WITH &&);
ALTER TABLE "ExcepcionCarga" ADD CHECK (hasta>=desde AND btrim(motivo)<>'');
ALTER TABLE "PlanEstudio" ADD CHECK (hasta IS NULL OR hasta>=desde);

CREATE FUNCTION preservar_historia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Historia protegida' USING ERRCODE='23514'; END $$;
DO $$ DECLARE tabla text; BEGIN
 FOREACH tabla IN ARRAY ARRAY['RevisionPeriodo','ConstanciaEmitida','ExcepcionCarga','PlanUnidadCurricular','OfertaAcademica','PlanEstudio'] LOOP
   EXECUTE format('CREATE TRIGGER inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia()',tabla);
 END LOOP;
END $$;
CREATE TRIGGER conservar_periodos BEFORE DELETE OR TRUNCATE ON periodos_designacion FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

CREATE FUNCTION validar_academia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='PlanUnidadCurricular' THEN
   IF EXISTS (SELECT FROM "PlanEstudio" p JOIN carreras c ON c.id=p."carreraId"
      JOIN espacios_curriculares e ON e.id=NEW."espacioId"
      WHERE p.id=NEW."planId" AND c.institucion_id=e.institucion_id) THEN RETURN NEW; END IF;
 ELSE
   IF EXISTS (SELECT FROM "PlanUnidadCurricular" u JOIN espacios_curriculares e ON e.id=u."espacioId"
      JOIN cursos c ON c.id=NEW."cursoId" JOIN sedes s ON s.id=NEW."sedeId"
      WHERE u.id=NEW."unidadId" AND e.institucion_id=c.institucion_id AND c.institucion_id=s.institucion_id)
   THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Institución incompatible' USING ERRCODE='23514';
END $$;
CREATE TRIGGER unidad_propia BEFORE INSERT ON "PlanUnidadCurricular" FOR EACH ROW EXECUTE FUNCTION validar_academia();
CREATE TRIGGER oferta_propia BEFORE INSERT ON "OfertaAcademica" FOR EACH ROW EXECUTE FUNCTION validar_academia();
DO $$ DECLARE tabla text; BEGIN
 FOREACH tabla IN ARRAY ARRAY['carreras','cursos','sedes','espacios_curriculares','docentes','cargos'] LOOP
   EXECUTE format('CREATE TRIGGER institucion_estable BEFORE UPDATE OF institucion_id ON %I FOR EACH ROW WHEN (NEW.institucion_id<>OLD.institucion_id) EXECUTE FUNCTION preservar_historia()',tabla);
 END LOOP;
END $$;
CREATE FUNCTION proteger_curso() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM "OfertaAcademica" WHERE "cursoId"=OLD.id) THEN RAISE EXCEPTION 'Curso con oferta histórica' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER curso_estable BEFORE UPDATE ON cursos FOR EACH ROW WHEN
 ((NEW.ciclo_lectivo,NEW.division,NEW.anio,NEW.turno) IS DISTINCT FROM (OLD.ciclo_lectivo,OLD.division,OLD.anio,OLD.turno))
 EXECUTE FUNCTION proteger_curso();

-- El bloqueo se toma antes de calcular, incluso en importaciones y escrituras anidadas.
CREATE FUNCTION preparar_periodo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d designaciones; inst text; cargo cargos; BEGIN
 SELECT * INTO STRICT d FROM designaciones WHERE id=NEW.designacion_id;
 SELECT institucion_id INTO STRICT inst FROM docentes WHERE id=d.docente_id FOR UPDATE;
 SELECT * INTO STRICT cargo FROM cargos WHERE id=d.cargo_id;
 IF inst<>cargo.institucion_id OR EXISTS(SELECT FROM cursos WHERE id=d.curso_id AND institucion_id<>inst)
 OR EXISTS(SELECT FROM espacios_curriculares WHERE id=d.espacio_curricular_id AND institucion_id<>inst)
 OR EXISTS(SELECT FROM sedes WHERE id=d.sede_id AND institucion_id<>inst)
 OR (NEW."actorId" IS NOT NULL AND NOT EXISTS(SELECT FROM usuarios WHERE id=NEW."actorId" AND institucion_id=inst))
 THEN RAISE EXCEPTION 'Institución incompatible' USING ERRCODE='23514'; END IF;
 IF NEW."ofertaId" IS NOT NULL AND NOT EXISTS (
 SELECT FROM "OfertaAcademica" o JOIN "PlanUnidadCurricular" u ON u.id=o."unidadId"
 WHERE o.id=NEW."ofertaId" AND o."cursoId"=d.curso_id AND o."sedeId"=d.sede_id AND u."espacioId"=d.espacio_curricular_id)
 THEN RAISE EXCEPTION 'Oferta incompatible' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
   IF NEW.designacion_id<>OLD.designacion_id OR NEW.id<>OLD.id OR NEW."actorId" IS NULL OR coalesce(btrim(NEW."motivoCambio"),'')=''
   THEN RAISE EXCEPTION 'Se requiere rectificación identificada' USING ERRCODE='23514'; END IF;
   INSERT INTO "RevisionPeriodo"("periodoId",anterior,motivo,"actorId") VALUES(OLD.id,to_jsonb(OLD),NEW."motivoCambio",NEW."actorId");
 END IF;
 IF cargo.tipo='HORAS_CATEDRA' AND NEW.horas IS NULL OR cargo.tipo='CARGO' AND NEW.horas IS NOT NULL
 THEN RAISE EXCEPTION 'Horas incompatibles' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
   NEW.contexto=jsonb_build_object('cargo',cargo.nombre,'tipo',cargo.tipo,'cargoId',cargo.id,'sedeId',d.sede_id,
     'cursoId',d.curso_id,'espacioId',d.espacio_curricular_id,'materia',(SELECT nombre FROM espacios_curriculares WHERE id=d.espacio_curricular_id),
     'carrera',(SELECT c.nombre FROM carreras c JOIN espacios_curriculares e ON e.carrera_id=c.id WHERE e.id=d.espacio_curricular_id));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validar_periodo BEFORE INSERT OR UPDATE ON periodos_designacion FOR EACH ROW EXECUTE FUNCTION preparar_periodo();

CREATE FUNCTION proyectar_periodo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE designaciones SET fecha_desde=(SELECT min(alta) FROM periodos_designacion WHERE designacion_id=NEW.designacion_id),
 fecha_hasta=p.baja, activa=p.baja IS NULL OR p.baja>=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
 horas_catedra=p.horas,situacion_revista=p.revista,motivo_cese=p.motivo_baja
 FROM (SELECT * FROM periodos_designacion WHERE designacion_id=NEW.designacion_id ORDER BY alta DESC LIMIT 1) p
 WHERE designaciones.id=NEW.designacion_id;
 RETURN NEW;
END $$;
CREATE TRIGGER derivar_designacion AFTER INSERT OR UPDATE ON periodos_designacion FOR EACH ROW EXECUTE FUNCTION proyectar_periodo();
CREATE TRIGGER proyeccion_solo_lectura BEFORE UPDATE OF fecha_desde,fecha_hasta,activa,horas_catedra,situacion_revista,docente_id,cargo_id,curso_id,sede_id,espacio_curricular_id
 ON designaciones FOR EACH ROW WHEN (pg_trigger_depth()=0 AND
 (OLD.fecha_desde,OLD.fecha_hasta,OLD.activa,OLD.horas_catedra,OLD.situacion_revista,OLD.docente_id,OLD.cargo_id,OLD.curso_id,OLD.sede_id,OLD.espacio_curricular_id)
 IS DISTINCT FROM
 (NEW.fecha_desde,NEW.fecha_hasta,NEW.activa,NEW.horas_catedra,NEW.situacion_revista,NEW.docente_id,NEW.cargo_id,NEW.curso_id,NEW.sede_id,NEW.espacio_curricular_id))
 EXECUTE FUNCTION preservar_historia();
CREATE FUNCTION requiere_periodo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM periodos_designacion WHERE designacion_id=NEW.id) THEN
 RAISE EXCEPTION 'Falta el período inicial' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER periodo_inicial AFTER INSERT ON designaciones DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION requiere_periodo();
-- Barrido por cambios de período, regla y excepción. No se generan días intermedios.
CREATE FUNCTION carga_temporal(persona text, inicio date, fin date)
RETURNS TABLE(dia date,total int,limite int,bloquear boolean,exceptuado boolean)
LANGUAGE sql STABLE AS $$
 WITH periodos AS (
 SELECT alta,baja,horas FROM periodos_designacion p JOIN designaciones d ON d.id=p.designacion_id
 WHERE d.docente_id=persona AND horas IS NOT NULL
 ), reglas AS (
 SELECT r.* FROM "ReglaCarga" r JOIN docentes t ON t.institucion_id=r."institucionId" WHERE t.id=persona
 ), excepciones AS (SELECT * FROM "ExcepcionCarga" WHERE "docenteId"=persona),
 puntos(dia) AS (
 SELECT inicio UNION SELECT alta FROM periodos UNION SELECT baja+1 FROM periodos
 UNION SELECT desde FROM reglas UNION SELECT hasta+1 FROM reglas
 UNION SELECT desde FROM excepciones UNION SELECT hasta+1 FROM excepciones)
 SELECT x.dia,coalesce((SELECT sum(horas) FROM periodos WHERE alta<=x.dia AND (baja IS NULL OR baja>=x.dia)),0)::int,
 coalesce(r.umbral,32),coalesce(r.bloquear,false),EXISTS(SELECT FROM excepciones WHERE x.dia BETWEEN desde AND hasta)
 FROM puntos x LEFT JOIN reglas r ON x.dia>=r.desde AND (r.hasta IS NULL OR x.dia<=r.hasta)
 WHERE x.dia>=inicio AND (fin IS NULL OR x.dia<=fin) ORDER BY x.dia
$$;
CREATE FUNCTION comprobar_carga() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.horas IS NOT NULL AND EXISTS(SELECT FROM carga_temporal(
 (SELECT docente_id FROM designaciones WHERE id=NEW.designacion_id),NEW.alta,NEW.baja)
 WHERE total>limite AND bloquear AND NOT exceptuado)
 THEN RAISE EXCEPTION 'Exceso de carga horaria' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER controlar_carga AFTER INSERT OR UPDATE ON periodos_designacion FOR EACH ROW EXECUTE FUNCTION comprobar_carga();
COMMIT;
