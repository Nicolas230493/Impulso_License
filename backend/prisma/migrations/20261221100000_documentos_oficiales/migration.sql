-- SPEC-004 · Documentación oficial: catálogo IL independiente, emisiones versionadas con folio, accesos y escalafón.
-- No crea emisiones a partir del estado actual ni toca ConstanciaEmitida (SPEC-001): lo emitido antes queda como histórico.
BEGIN;

-- AlterTable
ALTER TABLE "cargos" ADD COLUMN     "escalafon" TEXT;

-- CreateTable
CREATE TABLE "ArticuloIL" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "planilla" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "articulo" TEXT NOT NULL,
    "vigenciaDesde" DATE NOT NULL,
    "vigenciaHasta" DATE,
    "fuente" TEXT NOT NULL,
    "acreditadoPorId" TEXT NOT NULL,
    "creado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArticuloIL_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentoEmitido" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes" INTEGER,
    "docenteId" TEXT,
    "corte" DATE,
    "folio" INTEGER NOT NULL,
    "cierreId" TEXT,
    "cierreRevision" INTEGER,
    "plantilla" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "huella" TEXT NOT NULL,
    "formato" TEXT NOT NULL DEFAULT 'pdf',
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "archivoId" TEXT,
    "error" TEXT,
    "clave" TEXT NOT NULL,
    "pedido" TEXT NOT NULL,
    "emisorId" TEXT NOT NULL,
    "emitido" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rectificaId" TEXT,
    "motivo" TEXT,
    "anuladoPorId" TEXT,
    "anuladoEn" TIMESTAMP(3),
    "motivoAnulacion" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "DocumentoEmitido_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccesoDocumento" (
    "id" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "verificado" BOOLEAN NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccesoDocumento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArticuloIL_institucionId_planilla_codigo_vigenciaDesde_key" ON "ArticuloIL"("institucionId", "planilla", "codigo", "vigenciaDesde");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_archivoId_key" ON "DocumentoEmitido"("archivoId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_rectificaId_key" ON "DocumentoEmitido"("rectificaId");

-- CreateIndex
CREATE INDEX "DocumentoEmitido_institucionId_tipo_anio_mes_idx" ON "DocumentoEmitido"("institucionId", "tipo", "anio", "mes");

-- CreateIndex
CREATE INDEX "DocumentoEmitido_docenteId_corte_idx" ON "DocumentoEmitido"("docenteId", "corte");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_institucionId_clave_key" ON "DocumentoEmitido"("institucionId", "clave");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_institucionId_tipo_anio_folio_key" ON "DocumentoEmitido"("institucionId", "tipo", "anio", "folio");

-- CreateIndex
CREATE INDEX "AccesoDocumento_documentoId_idx" ON "AccesoDocumento"("documentoId");

-- AddForeignKey
ALTER TABLE "ArticuloIL" ADD CONSTRAINT "ArticuloIL_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArticuloIL" ADD CONSTRAINT "ArticuloIL_acreditadoPorId_fkey" FOREIGN KEY ("acreditadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_docenteId_fkey" FOREIGN KEY ("docenteId") REFERENCES "docentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_cierreId_fkey" FOREIGN KEY ("cierreId") REFERENCES "CierreMensual"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_archivoId_fkey" FOREIGN KEY ("archivoId") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_emisorId_fkey" FOREIGN KEY ("emisorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_rectificaId_fkey" FOREIGN KEY ("rectificaId") REFERENCES "DocumentoEmitido"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_anuladoPorId_fkey" FOREIGN KEY ("anuladoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccesoDocumento" ADD CONSTRAINT "AccesoDocumento_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "DocumentoEmitido"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Invariantes ─────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "cargos" ADD CHECK (escalafon IN ('DOCENTE','NO_DOCENTE'));

ALTER TABLE "ArticuloIL" ADD CHECK (planilla IN ('IL1','IL2') AND trim(codigo)<>'' AND trim(articulo)<>'' AND trim(fuente)<>''
  AND ("vigenciaHasta" IS NULL OR "vigenciaHasta">="vigenciaDesde"));
-- Una referencia acreditada no se edita ni se borra: solo se cierra su vigencia (una vez) y se acredita otra.
CREATE FUNCTION articulo_il() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.id,OLD."institucionId",OLD.planilla,OLD.codigo,OLD.articulo,OLD."vigenciaDesde",OLD.fuente,OLD."acreditadoPorId",OLD.creado)
   IS NOT DISTINCT FROM (NEW.id,NEW."institucionId",NEW.planilla,NEW.codigo,NEW.articulo,NEW."vigenciaDesde",NEW.fuente,NEW."acreditadoPorId",NEW.creado)
   AND OLD."vigenciaHasta" IS NULL AND NEW."vigenciaHasta" IS NOT NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Referencia IL acreditada: cierre su vigencia y acredite otra' USING ERRCODE='23514'; END IF;
 -- Sin superposición de vigencias para el mismo código.
 IF EXISTS(SELECT FROM "ArticuloIL" x WHERE x."institucionId"=NEW."institucionId" AND x.planilla=NEW.planilla AND x.codigo=NEW.codigo
   AND x."vigenciaDesde"<=coalesce(NEW."vigenciaHasta",'infinity') AND coalesce(x."vigenciaHasta",'infinity')>=NEW."vigenciaDesde")
 THEN RAISE EXCEPTION 'Vigencia superpuesta para el código %', NEW.codigo USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER articulo_il BEFORE INSERT OR UPDATE ON "ArticuloIL" FOR EACH ROW EXECUTE FUNCTION articulo_il();
CREATE TRIGGER articulo_il_conservado BEFORE DELETE OR TRUNCATE ON "ArticuloIL" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

-- Folios: se reutiliza la numeración del libro de disposiciones (secuencias_documentos) con tipos EMISION_*.
-- Un folio emitido no se reutiliza: la secuencia de una emisión no retrocede ni se borra.
CREATE FUNCTION secuencia_emision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.tipo LIKE 'EMISION\_%' THEN RAISE EXCEPTION 'Un folio emitido no se reutiliza' USING ERRCODE='23514'; END IF;
  RETURN OLD;
 END IF;
 IF OLD.tipo LIKE 'EMISION\_%' AND (NEW.ultimo<OLD.ultimo OR (NEW.institucion_id,NEW.tipo,NEW.anio) IS DISTINCT FROM (OLD.institucion_id,OLD.tipo,OLD.anio))
 THEN RAISE EXCEPTION 'Un folio emitido no se reutiliza' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER secuencia_emision BEFORE UPDATE OR DELETE ON secuencias_documentos FOR EACH ROW EXECUTE FUNCTION secuencia_emision();

ALTER TABLE "DocumentoEmitido" ADD CHECK (
  tipo IN ('IL1','IL2','CONSTANCIA') AND formato IN ('pdf') AND folio>0 AND version>0
  AND estado IN ('PENDIENTE','LISTO','ERROR','ANULADO') AND huella ~ '^[a-f0-9]{64}$' AND trim(clave)<>''
  AND (tipo='CONSTANCIA' OR (mes BETWEEN 1 AND 12 AND "cierreId" IS NOT NULL AND "cierreRevision">0 AND "docenteId" IS NULL))
  AND (tipo<>'CONSTANCIA' OR ("docenteId" IS NOT NULL AND corte IS NOT NULL AND mes IS NULL AND "cierreId" IS NULL))
  AND ("rectificaId" IS NULL OR trim(coalesce(motivo,''))<>'')
  AND (estado NOT IN ('LISTO','ANULADO') OR "archivoId" IS NOT NULL)
  AND (estado<>'ANULADO' OR ("anuladoPorId" IS NOT NULL AND "anuladoEn" IS NOT NULL AND trim(coalesce("motivoAnulacion",''))<>'')));
-- Snapshot, folio, período y vínculos son inmutables; el estado sigue PENDIENTE→LISTO|ERROR, ERROR→LISTO|ERROR, LISTO→ANULADO.
CREATE FUNCTION documento_emitido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.estado<>'PENDIENTE' OR NEW."archivoId" IS NOT NULL OR NEW.version<>1 THEN RAISE EXCEPTION 'Emisión inicial inválida' USING ERRCODE='23514'; END IF;
  IF NEW."rectificaId" IS NOT NULL AND NOT EXISTS(SELECT FROM "DocumentoEmitido" o WHERE o.id=NEW."rectificaId" AND o."institucionId"=NEW."institucionId"
    AND o.tipo=NEW.tipo AND (NEW.tipo='CONSTANCIA' OR (o.anio=NEW.anio AND o.mes IS NOT DISTINCT FROM NEW.mes)) AND o."docenteId" IS NOT DISTINCT FROM NEW."docenteId"
    AND o.corte IS NOT DISTINCT FROM NEW.corte AND o.estado='LISTO')
  THEN RAISE EXCEPTION 'Solo se rectifica una emisión lista del mismo documento' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (OLD.id,OLD."institucionId",OLD.tipo,OLD.anio,OLD.mes,OLD."docenteId",OLD.corte,OLD.folio,OLD."cierreId",OLD."cierreRevision",OLD.plantilla,
     OLD.snapshot,OLD.huella,OLD.formato,OLD.clave,OLD.pedido,OLD."emisorId",OLD.emitido,OLD."rectificaId",OLD.motivo)
   IS DISTINCT FROM (NEW.id,NEW."institucionId",NEW.tipo,NEW.anio,NEW.mes,NEW."docenteId",NEW.corte,NEW.folio,NEW."cierreId",NEW."cierreRevision",NEW.plantilla,
     NEW.snapshot,NEW.huella,NEW.formato,NEW.clave,NEW.pedido,NEW."emisorId",NEW.emitido,NEW."rectificaId",NEW.motivo)
   OR NEW.version<>OLD.version+1 OR (OLD."archivoId" IS NOT NULL AND NEW."archivoId" IS DISTINCT FROM OLD."archivoId")
   OR NOT ((OLD.estado='PENDIENTE' AND NEW.estado IN ('LISTO','ERROR')) OR (OLD.estado='ERROR' AND NEW.estado IN ('LISTO','ERROR'))
     OR (OLD.estado='LISTO' AND NEW.estado='ANULADO'))
 THEN RAISE EXCEPTION 'Documento emitido protegido' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER documento_emitido BEFORE INSERT OR UPDATE ON "DocumentoEmitido" FOR EACH ROW EXECUTE FUNCTION documento_emitido();
CREATE TRIGGER documento_conservado BEFORE DELETE OR TRUNCATE ON "DocumentoEmitido" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER acceso_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "AccesoDocumento" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
-- El archivo de una emisión no se reemplaza ni se borra.
CREATE FUNCTION archivo_emitido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM "DocumentoEmitido" WHERE "archivoId"=OLD.id) THEN RAISE EXCEPTION 'Historia protegida' USING ERRCODE='23514'; END IF;
 RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER archivo_emitido BEFORE UPDATE OR DELETE ON archivos FOR EACH ROW EXECUTE FUNCTION archivo_emitido();

INSERT INTO permisos(id,codigo,modulo,descripcion) VALUES
 (gen_random_uuid()::text,'documentos.emitir','documentos','Emitir, rectificar y anular documentos oficiales con folio'),
 (gen_random_uuid()::text,'documentos.catalogo','documentos','Acreditar artículos del catálogo IL con su fuente normativa')
ON CONFLICT (codigo) DO NOTHING;

COMMIT;
