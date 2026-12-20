BEGIN;
-- Solo el primer contexto documentado puede completar un período sin acreditar.
-- validar_periodo conserva el registro anterior íntegro en RevisionPeriodo.
CREATE FUNCTION verificar_acreditacion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.origen IS DISTINCT FROM OLD.origen OR NEW.created_at<>OLD.created_at OR
   (OLD.contexto IS NOT NULL AND OLD.contexto->>'fuente' IS DISTINCT FROM 'legacy') OR
   NOT EXISTS (
     SELECT FROM "Incidencia" i
     JOIN designaciones g ON g.id=OLD.designacion_id
     JOIN cargos c ON c.id=g.cargo_id
     JOIN instituciones inst ON inst.id=i."institucionId" AND inst.id=c.institucion_id
     JOIN "CambioIncidencia" h ON h."incidenciaId"=i.id AND h.version=i.version-1
     WHERE i.id=NEW.contexto->>'incidenciaId' AND i.clase='LEGADO' AND i.estado='RESUELTA'
       AND i."periodoId"=OLD.id AND i."revisionFuente"=OLD.revision
       AND i.autorizante=NEW."actorId" AND btrim(i.evidencia)<>''
       AND h.datos->>'estado'='EN_REVISION' AND h.datos->'propuesta'=i.propuesta
       AND (NOT inst."dobleRevision" OR h."actorId"<>i.autorizante)
       AND btrim(i.propuesta->>'cargoAcreditado')<>''
       AND (g.espacio_curricular_id IS NULL OR btrim(i.propuesta->>'materiaAcreditada')<>'')
       AND btrim(NEW.disp_alta)<>'' AND NEW.disp_alta=i.propuesta->>'dispAlta'
       AND NEW.contexto=jsonb_build_object('fuente','acreditacion','incidenciaId',i.id,
          'cargoId',c.id,'tipo',c.tipo,'sedeId',g.sede_id,'cursoId',g.curso_id,'espacioId',g.espacio_curricular_id,
          'cargo',btrim(i.propuesta->>'cargoAcreditado'),'materia',nullif(btrim(i.propuesta->>'materiaAcreditada'),''),
          'carrera',nullif(btrim(i.propuesta->>'carreraAcreditada'),''))
   )
 THEN RAISE EXCEPTION 'Contexto histórico protegido' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER conservar_contexto BEFORE UPDATE ON periodos_designacion FOR EACH ROW
 WHEN (NEW.contexto IS DISTINCT FROM OLD.contexto OR NEW.created_at<>OLD.created_at OR NEW.origen IS DISTINCT FROM OLD.origen)
 EXECUTE FUNCTION verificar_acreditacion();
COMMIT;
