BEGIN;
-- DropIndex
DROP INDEX "ArticuloIL_institucionId_planilla_codigo_vigenciaDesde_key";

-- AlterTable
ALTER TABLE "ArticuloIL" ADD COLUMN     "escalafon" TEXT,
ADD COLUMN     "regimenId" TEXT,
ADD COLUMN     "reglaId" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1 CHECK (version>0);

-- CreateTable
CREATE TABLE "RevisionDocumental" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "articuloId" TEXT,
    "plantilla" TEXT NOT NULL,
    "reglas" TEXT NOT NULL,
    "identidad" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "fuente" JSONB NOT NULL,
    "sintetica" BOOLEAN NOT NULL,
    "estado" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fundamento" TEXT NOT NULL,
    "anteriorId" TEXT,

    CONSTRAINT "RevisionDocumental_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RevisionDocumental_anteriorId_key" ON "RevisionDocumental"("anteriorId");

-- CreateIndex
CREATE INDEX "RevisionDocumental_institucionId_tipo_estado_idx" ON "RevisionDocumental"("institucionId", "tipo", "estado");

-- CreateIndex
CREATE INDEX "RevisionDocumental_articuloId_idx" ON "RevisionDocumental"("articuloId");

-- CreateIndex
CREATE UNIQUE INDEX "articulo_il_ambito" ON "ArticuloIL"("institucionId", "planilla", "regimenId", "escalafon", "codigo", "version");

-- AddForeignKey
ALTER TABLE "ArticuloIL" ADD CONSTRAINT "ArticuloIL_regimenId_fkey" FOREIGN KEY ("regimenId") REFERENCES "regimenes_licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArticuloIL" ADD CONSTRAINT "ArticuloIL_reglaId_fkey" FOREIGN KEY ("reglaId") REFERENCES "reglas_variantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionDocumental" ADD CONSTRAINT "RevisionDocumental_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionDocumental" ADD CONSTRAINT "RevisionDocumental_articuloId_fkey" FOREIGN KEY ("articuloId") REFERENCES "ArticuloIL"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionDocumental" ADD CONSTRAINT "RevisionDocumental_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionDocumental" ADD CONSTRAINT "RevisionDocumental_anteriorId_fkey" FOREIGN KEY ("anteriorId") REFERENCES "RevisionDocumental"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Las referencias anteriores conservan datos y procedencia. Sin revisión son pendientes.
CREATE UNIQUE INDEX articulo_il_legado ON "ArticuloIL" ("institucionId",planilla,codigo,"vigenciaDesde") WHERE "regimenId" IS NULL;
ALTER TABLE "ArticuloIL" ADD CONSTRAINT ambito_completo CHECK (
 ("regimenId" IS NULL AND "reglaId" IS NULL AND escalafon IS NULL) OR
 ("regimenId" IS NOT NULL AND "reglaId" IS NOT NULL AND escalafon IS NOT NULL AND escalafon IN ('DOCENTE','NO_DOCENTE')));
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
    AND u.id=NEW."acreditadoPorId" AND m.planilla_il::text=NEW.planilla AND v.codigo=NEW.codigo)
 THEN RAISE EXCEPTION 'Referencia fuera de ámbito' USING ERRCODE='23514'; END IF;
 PERFORM id FROM instituciones WHERE id=NEW."institucionId" FOR UPDATE;
 IF EXISTS(SELECT FROM "ArticuloIL" x WHERE x."institucionId"=NEW."institucionId" AND x.planilla=NEW.planilla AND x.codigo=NEW.codigo
   AND x."regimenId"=NEW."regimenId" AND x.escalafon=NEW.escalafon
   AND NOT EXISTS (SELECT FROM "RevisionDocumental" r WHERE r."articuloId"=x.id AND r.estado='OBSERVADA')
   AND x."vigenciaDesde"<=coalesce(NEW."vigenciaHasta",'infinity') AND coalesce(x."vigenciaHasta",'infinity')>=NEW."vigenciaDesde")
 THEN RAISE EXCEPTION 'Vigencia superpuesta' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

ALTER TABLE "RevisionDocumental" ADD CONSTRAINT evidencia_documental CHECK (
 tipo IN ('IL1','IL2','CONSTANCIA') AND ("hasta" IS NULL OR "hasta">="desde")
 AND estado IN ('PENDIENTE_REVISION','REVISADA','ACREDITADA','ACTIVA','OBSERVADA','SUSTITUIDA')
 AND length(trim(fundamento))>=5 AND identidad ~ '^[a-f0-9]{64}$'
 AND jsonb_typeof(fuente)='object' AND fuente ?& ARRAY['titulo','autoridad','referencia','version','seccion','ambito','procedencia']);
CREATE FUNCTION controlar_revision_documental() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previa "RevisionDocumental";
BEGIN
 PERFORM id FROM instituciones WHERE id=NEW."institucionId" FOR UPDATE;
 IF NOT EXISTS(SELECT FROM usuarios WHERE id=NEW."actorId" AND institucion_id=NEW."institucionId")
 OR (NEW."articuloId" IS NOT NULL AND NOT EXISTS (SELECT FROM "ArticuloIL"
    WHERE id=NEW."articuloId" AND "institucionId"=NEW."institucionId" AND planilla=NEW.tipo AND "reglaId" IS NOT NULL))
 THEN RAISE EXCEPTION 'Ámbito de revisión inválido' USING ERRCODE='23514'; END IF;
 IF EXISTS (SELECT FROM unnest(ARRAY['titulo','autoridad','referencia','version','seccion','ambito','procedencia']) k
     WHERE jsonb_typeof(NEW.fuente->k) IS DISTINCT FROM 'string' OR trim(NEW.fuente->>k)='')
 THEN RAISE EXCEPTION 'Evidencia incompleta' USING ERRCODE='23514'; END IF;
 IF NEW.estado='ACTIVA' AND NEW."articuloId" IS NULL AND EXISTS (
    SELECT FROM "RevisionDocumental" r WHERE r."institucionId"=NEW."institucionId" AND r.tipo=NEW.tipo
      AND r.sintetica=NEW.sintetica AND r."articuloId" IS NULL AND r.estado IN ('ACTIVA','SUSTITUIDA')
      AND NOT EXISTS (SELECT FROM "RevisionDocumental" h WHERE h."anteriorId"=r.id)
      AND daterange(r.desde,r.hasta,'[]') && daterange(NEW.desde,NEW.hasta,'[]'))
 THEN RAISE EXCEPTION 'Plantillas superpuestas' USING ERRCODE='23514'; END IF;
 IF NEW."anteriorId" IS NULL THEN
  IF NEW."articuloId" IS NOT NULL AND (EXISTS (SELECT FROM "RevisionDocumental" WHERE "articuloId"=NEW."articuloId")
    OR NOT EXISTS (SELECT FROM "ArticuloIL" WHERE id=NEW."articuloId" AND "vigenciaDesde"=NEW.desde
       AND "vigenciaHasta" IS NOT DISTINCT FROM NEW.hasta AND "acreditadoPorId"=NEW."actorId" AND fuente=NEW.fuente->>'referencia'))
  THEN RAISE EXCEPTION 'Cadena de artículo inválida' USING ERRCODE='23514'; END IF;
  IF NEW.estado='PENDIENTE_REVISION' THEN RETURN NEW; END IF;
 ELSE
  SELECT * INTO previa FROM "RevisionDocumental" WHERE id=NEW."anteriorId";
  IF (to_jsonb(previa)-ARRAY['id','estado','actorId','fundamento','fecha','anteriorId','hasta']) =
     (to_jsonb(NEW)-ARRAY['id','estado','actorId','fundamento','fecha','anteriorId','hasta'])
   AND (previa.hasta IS NOT DISTINCT FROM NEW.hasta OR
     (NEW.estado='SUSTITUIDA' AND NEW.hasta IS NOT NULL AND (previa.hasta IS NULL OR NEW.hasta<=previa.hasta)))
   AND (NEW.estado<>'ACREDITADA' OR previa."actorId"<>NEW."actorId")
   AND (previa.estado, NEW.estado) IN (('PENDIENTE_REVISION','REVISADA'),('PENDIENTE_REVISION','OBSERVADA'),
    ('REVISADA','ACREDITADA'),('REVISADA','OBSERVADA'),('ACREDITADA','ACTIVA'),('ACREDITADA','OBSERVADA'),('ACTIVA','SUSTITUIDA'))
  THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Transición de acreditación inválida' USING ERRCODE='23514';
END $$;
CREATE TRIGGER revisar_documento BEFORE INSERT ON "RevisionDocumental" FOR EACH ROW EXECUTE FUNCTION controlar_revision_documental();
CREATE TRIGGER conservar_revision BEFORE UPDATE OR DELETE OR TRUNCATE ON "RevisionDocumental" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

INSERT INTO permisos(id,codigo,modulo,descripcion)
SELECT gen_random_uuid()::text,'documentos.'||accion,'documentos',initcap(accion)||' fuentes y versiones documentales'
FROM unnest(ARRAY['preparar','revisar','acreditar','activar']) accion ON CONFLICT (codigo) DO NOTHING;
UPDATE permisos SET descripcion='Consultar referencias del catálogo IL' WHERE codigo='documentos.catalogo';
COMMIT;
