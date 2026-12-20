BEGIN;
-- AlterTable
ALTER TABLE "instituciones" ADD COLUMN     "dobleRevision" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "periodos_designacion" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "CoberturaAprobada" (
    "solicitudId" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "actorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoberturaAprobada_pkey" PRIMARY KEY ("solicitudId")
);

-- CreateTable
CREATE TABLE "Incidencia" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "clase" TEXT NOT NULL,
    "fuente" TEXT NOT NULL,
    "itemId" TEXT,
    "periodoId" TEXT,
    "solicitudId" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "revisionFuente" INTEGER,
    "responsable" TEXT,
    "autorizante" TEXT,
    "evidencia" TEXT,
    "motivo" TEXT,
    "propuesta" JSONB,
    "creada" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizada" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Incidencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CambioIncidencia" (
    "id" TEXT NOT NULL,
    "incidenciaId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "datos" JSONB NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CambioIncidencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Incidencia_institucionId_estado_clase_idx" ON "Incidencia"("institucionId", "estado", "clase");

-- CreateIndex
CREATE INDEX "Incidencia_periodoId_idx" ON "Incidencia"("periodoId");

-- CreateIndex
CREATE INDEX "Incidencia_solicitudId_idx" ON "Incidencia"("solicitudId");

-- CreateIndex
CREATE INDEX "Incidencia_itemId_idx" ON "Incidencia"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "Incidencia_institucionId_huella_key" ON "Incidencia"("institucionId", "huella");

-- CreateIndex
CREATE UNIQUE INDEX "CambioIncidencia_incidenciaId_version_key" ON "CambioIncidencia"("incidenciaId", "version");

-- AddForeignKey
ALTER TABLE "CoberturaAprobada" ADD CONSTRAINT "CoberturaAprobada_solicitudId_fkey" FOREIGN KEY ("solicitudId") REFERENCES "solicitudes_licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incidencia" ADD CONSTRAINT "Incidencia_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incidencia" ADD CONSTRAINT "Incidencia_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "importaciones_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incidencia" ADD CONSTRAINT "Incidencia_periodoId_fkey" FOREIGN KEY ("periodoId") REFERENCES "periodos_designacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incidencia" ADD CONSTRAINT "Incidencia_solicitudId_fkey" FOREIGN KEY ("solicitudId") REFERENCES "solicitudes_licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioIncidencia" ADD CONSTRAINT "CambioIncidencia_incidenciaId_fkey" FOREIGN KEY ("incidenciaId") REFERENCES "Incidencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Los cambios de período toman el mismo bloqueo de docente de SPEC-001.
CREATE FUNCTION avanzar_revision_laboral() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.revision=OLD.revision+1;
 RETURN NEW;
END $$;
CREATE TRIGGER version_laboral BEFORE UPDATE ON periodos_designacion
 FOR EACH ROW EXECUTE FUNCTION avanzar_revision_laboral();

ALTER TABLE "Incidencia" ADD CHECK ("version">0 AND estado IN ('PENDIENTE','EN_REVISION','RESUELTA','DESCARTADA_JUSTIFICADA')),
 ADD CHECK (num_nonnulls("itemId","periodoId","solicitudId")>=1);
CREATE FUNCTION validar_incidencia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (TG_OP='UPDATE' AND (NEW.version<>OLD.version+1 OR
   (NEW."institucionId",NEW.huella,NEW.clase,NEW.fuente,NEW."itemId",NEW."periodoId",NEW."solicitudId")
   IS DISTINCT FROM (OLD."institucionId",OLD.huella,OLD.clase,OLD.fuente,OLD."itemId",OLD."periodoId",OLD."solicitudId")))
 OR (NEW."periodoId" IS NOT NULL AND NOT EXISTS(SELECT FROM periodos_designacion p JOIN designaciones g ON g.id=p.designacion_id JOIN docentes d ON d.id=g.docente_id
  WHERE p.id=NEW."periodoId" AND d.institucion_id=NEW."institucionId"))
 OR (NEW."itemId" IS NOT NULL AND NOT EXISTS(SELECT FROM importaciones_items i JOIN importaciones_lotes l ON l.id=i.lote_id WHERE i.id=NEW."itemId" AND l.institucion_id=NEW."institucionId"))
 OR (NEW."solicitudId" IS NOT NULL AND NOT EXISTS(SELECT FROM solicitudes_licencias s WHERE s.id=NEW."solicitudId" AND s.institucion_id=NEW."institucionId"))
 THEN RAISE EXCEPTION 'Referencia o versión inválida' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validar_incidencia BEFORE INSERT OR UPDATE ON "Incidencia" FOR EACH ROW EXECUTE FUNCTION validar_incidencia();
CREATE TRIGGER conservar_incidencia BEFORE DELETE OR TRUNCATE ON "Incidencia" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_cambios BEFORE UPDATE OR DELETE OR TRUNCATE ON "CambioIncidencia" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_decision BEFORE UPDATE OR DELETE OR TRUNCATE ON "CoberturaAprobada" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
INSERT INTO permisos(id,codigo,modulo,descripcion) VALUES(gen_random_uuid()::text,'historia.acreditar','cargos','Aplicar rectificaciones laborales acreditadas') ON CONFLICT(codigo) DO NOTHING;

COMMIT;
