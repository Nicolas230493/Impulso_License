-- H-009-007 y H-009-008: acreditación previa a numerar y conservación del original de cada disposición.
BEGIN;

CREATE TABLE "DisposicionEmitida" (
    "instrumentoId" TEXT NOT NULL,
    "plantilla" TEXT NOT NULL,
    "muestra" BOOLEAN NOT NULL,
    "snapshot" JSONB NOT NULL,
    "pdf" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "emitida" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisposicionEmitida_pkey" PRIMARY KEY ("instrumentoId")
);
ALTER TABLE "DisposicionEmitida" ADD CONSTRAINT "DisposicionEmitida_instrumentoId_fkey" FOREIGN KEY ("instrumentoId") REFERENCES "instrumentos_legales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- La base comprueba la huella: no se puede guardar un original que no coincida con ella.
ALTER TABLE "DisposicionEmitida" ADD CONSTRAINT disposicion_integra CHECK (
  sha256 = encode(sha256(pdf),'hex') AND jsonb_typeof(snapshot)='object' AND trim(plantilla)<>'');
CREATE TRIGGER disposicion_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "DisposicionEmitida" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

-- El número, la fecha y el emisor de una disposición con original conservado tampoco cambian.
CREATE FUNCTION instrumento_emitido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM "DisposicionEmitida" WHERE "instrumentoId"=OLD.id) THEN RAISE EXCEPTION 'Historia protegida' USING ERRCODE='23514'; END IF;
 RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER instrumento_emitido BEFORE UPDATE OR DELETE ON instrumentos_legales FOR EACH ROW EXECUTE FUNCTION instrumento_emitido();

-- La disposición usa la misma cadena de revisión y acreditación que los IL y las constancias. Admite reglas de
-- cualquier motivo, también las que no van en una planilla IL.
ALTER TABLE "ArticuloIL" DROP CONSTRAINT "ArticuloIL_check";
ALTER TABLE "ArticuloIL" ADD CONSTRAINT "ArticuloIL_check" CHECK (planilla IN ('IL1','IL2','DISPOSICION') AND trim(codigo)<>'' AND trim(articulo)<>'' AND trim(fuente)<>''
  AND ("vigenciaHasta" IS NULL OR "vigenciaHasta">="vigenciaDesde"));
ALTER TABLE "RevisionDocumental" DROP CONSTRAINT evidencia_documental;
ALTER TABLE "RevisionDocumental" ADD CONSTRAINT evidencia_documental CHECK (
 tipo IN ('IL1','IL2','CONSTANCIA','DISPOSICION') AND ("hasta" IS NULL OR "hasta">="desde")
 AND estado IN ('PENDIENTE_REVISION','REVISADA','ACREDITADA','ACTIVA','OBSERVADA','SUSTITUIDA')
 AND length(trim(fundamento))>=5 AND identidad ~ '^[a-f0-9]{64}$'
 AND jsonb_typeof(fuente)='object' AND fuente ?& ARRAY['titulo','autoridad','referencia','version','seccion','ambito','procedencia']);
CREATE OR REPLACE FUNCTION articulo_il() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF to_jsonb(OLD)-'vigenciaHasta'=to_jsonb(NEW)-'vigenciaHasta'
     AND NEW."vigenciaHasta" IS NOT NULL AND (OLD."vigenciaHasta" IS NULL OR NEW."vigenciaHasta"<OLD."vigenciaHasta")
     AND EXISTS (SELECT FROM "RevisionDocumental" r WHERE r."articuloId"=OLD.id AND r.estado='SUSTITUIDA' AND r.hasta=NEW."vigenciaHasta")
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Referencia IL acreditada o pendiente: solo admite cierre' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT FROM reglas_variantes r JOIN variantes_licencia v ON v.id=r.variante_id
   JOIN motivos_licencia m ON m.id=v.motivo_id JOIN regimenes_licencias g ON g.id=m.regimen_id
   JOIN usuarios u ON u.institucion_id=g.institucion_id
   WHERE r.id=NEW."reglaId" AND g.id=NEW."regimenId" AND g.institucion_id=NEW."institucionId"
    AND u.id=NEW."acreditadoPorId" AND (NEW.planilla='DISPOSICION' OR m.planilla_il::text=NEW.planilla) AND v.codigo=NEW.codigo)
 THEN RAISE EXCEPTION 'Referencia fuera de ámbito' USING ERRCODE='23514'; END IF;
 PERFORM id FROM instituciones WHERE id=NEW."institucionId" FOR UPDATE;
 IF EXISTS(SELECT FROM "ArticuloIL" x WHERE x."institucionId"=NEW."institucionId" AND x.planilla=NEW.planilla AND x.codigo=NEW.codigo
   AND x."regimenId"=NEW."regimenId" AND x.escalafon=NEW.escalafon
   AND NOT EXISTS (SELECT FROM "RevisionDocumental" r WHERE r."articuloId"=x.id AND r.estado='OBSERVADA')
   AND x."vigenciaDesde"<=coalesce(NEW."vigenciaHasta",'infinity') AND coalesce(x."vigenciaHasta",'infinity')>=NEW."vigenciaDesde")
 THEN RAISE EXCEPTION 'Vigencia superpuesta' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
COMMIT;
