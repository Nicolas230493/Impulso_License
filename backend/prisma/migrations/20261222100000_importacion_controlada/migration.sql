-- SPEC-005 · Importación histórica controlada: mapeos versionados, aplicaciones con plan y clave idempotente,
-- recibos por entidad y compensación auditada. Los lotes anteriores se marcan como legado: no se les asigna
-- procedencia, mapeo ni cambios ficticios; sus ítems y las entidades que crearon no se tocan.
BEGIN;

ALTER TYPE "EstadoLoteImportacion" ADD VALUE IF NOT EXISTS 'APLICANDO';
ALTER TYPE "EstadoLoteImportacion" ADD VALUE IF NOT EXISTS 'PARCIAL';
ALTER TYPE "EstadoLoteImportacion" ADD VALUE IF NOT EXISTS 'COMPENSADO';
ALTER TYPE "EstadoItemImportacion" ADD VALUE IF NOT EXISTS 'COMPENSADO';

-- AlterTable
ALTER TABLE "importaciones_lotes" ADD COLUMN "mapeo_id" TEXT, ADD COLUMN "legado" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "periodo_fuente" TEXT, ADD COLUMN "tamanio" INTEGER, ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
-- Backfill: todo lote existente es legado (verificable: ninguno tiene mapeo).
UPDATE "importaciones_lotes" SET "legado"=true;
ALTER TABLE "importaciones_items" ADD COLUMN "clave_fuente" TEXT;

-- CreateTable
CREATE TABLE "MapeoImportacion" (
    "id" TEXT NOT NULL,
    "tipo" "TipoImportacion" NOT NULL,
    "version" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "definicion" JSONB NOT NULL,
    "huella" TEXT NOT NULL,
    "creado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MapeoImportacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportacionAplicacion" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "loteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "modo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "planHuella" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "resultado" JSONB,
    "motivo" TEXT,
    "autorizacion" TEXT,
    "actorId" TEXT NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "compensaId" TEXT,

    CONSTRAINT "ImportacionAplicacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportacionCambio" (
    "id" TEXT NOT NULL,
    "aplicacionId" TEXT NOT NULL,
    "itemId" TEXT,
    "entidad" TEXT NOT NULL,
    "entidadId" TEXT,
    "operacion" TEXT NOT NULL,
    "revision" INTEGER,
    "valores" JSONB,
    "mensaje" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportacionCambio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "importaciones_items_clave_fuente_idx" ON "importaciones_items"("clave_fuente");
CREATE UNIQUE INDEX "MapeoImportacion_tipo_version_key" ON "MapeoImportacion"("tipo", "version");
CREATE UNIQUE INDEX "ImportacionAplicacion_compensaId_key" ON "ImportacionAplicacion"("compensaId");
CREATE INDEX "ImportacionAplicacion_loteId_idx" ON "ImportacionAplicacion"("loteId");
CREATE UNIQUE INDEX "ImportacionAplicacion_institucionId_clave_key" ON "ImportacionAplicacion"("institucionId", "clave");
CREATE INDEX "ImportacionCambio_aplicacionId_idx" ON "ImportacionCambio"("aplicacionId");
CREATE INDEX "ImportacionCambio_entidad_entidadId_idx" ON "ImportacionCambio"("entidad", "entidadId");

-- AddForeignKey
ALTER TABLE "importaciones_lotes" ADD CONSTRAINT "importaciones_lotes_mapeo_id_fkey" FOREIGN KEY ("mapeo_id") REFERENCES "MapeoImportacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportacionAplicacion" ADD CONSTRAINT "ImportacionAplicacion_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportacionAplicacion" ADD CONSTRAINT "ImportacionAplicacion_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "importaciones_lotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportacionAplicacion" ADD CONSTRAINT "ImportacionAplicacion_compensaId_fkey" FOREIGN KEY ("compensaId") REFERENCES "ImportacionAplicacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportacionCambio" ADD CONSTRAINT "ImportacionCambio_aplicacionId_fkey" FOREIGN KEY ("aplicacionId") REFERENCES "ImportacionAplicacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportacionCambio" ADD CONSTRAINT "ImportacionCambio_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "importaciones_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Invariantes ─────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "MapeoImportacion" ADD CHECK (version>0 AND huella ~ '^[a-f0-9]{64}$' AND trim(nombre)<>'');
CREATE TRIGGER mapeo_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "MapeoImportacion" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

-- Un lote nuevo exige mapeo; el legado no se puede "des-marcar" ni se le asigna mapeo después.
ALTER TABLE "importaciones_lotes" ADD CHECK (legado OR mapeo_id IS NOT NULL);
CREATE FUNCTION lote_procedencia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD.legado,OLD.mapeo_id,OLD.periodo_fuente,OLD.tamanio) IS DISTINCT FROM (NEW.legado,NEW.mapeo_id,NEW.periodo_fuente,NEW.tamanio)
 THEN RAISE EXCEPTION 'Procedencia del lote protegida' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lote_procedencia BEFORE UPDATE ON "importaciones_lotes" FOR EACH ROW EXECUTE FUNCTION lote_procedencia();

ALTER TABLE "ImportacionAplicacion" ADD CHECK (
  tipo IN ('APLICACION','COMPENSACION') AND modo IN ('ATOMICO','PARCIAL') AND trim(clave)<>'' AND trim("planHuella")<>''
  AND estado IN ('APLICANDO','APLICADO','PARCIAL','ERROR','COMPENSADO')
  AND (tipo='APLICACION' OR ("compensaId" IS NOT NULL AND modo='ATOMICO' AND trim(coalesce(motivo,''))<>''))
  AND (tipo='COMPENSACION' OR "compensaId" IS NULL)
  AND (modo='ATOMICO' OR trim(coalesce(motivo,''))<>''));
-- Solo se cierra una vez (APLICANDO → final); el plan, la clave y el vínculo no cambian; nada se borra.
CREATE FUNCTION aplicacion_importacion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.estado NOT IN ('APLICANDO','ERROR') THEN RAISE EXCEPTION 'Una aplicación nace en curso o fallida' USING ERRCODE='23514'; END IF;
  IF NEW."compensaId" IS NOT NULL AND NOT EXISTS(SELECT FROM "ImportacionAplicacion" o WHERE o.id=NEW."compensaId"
     AND o."loteId"=NEW."loteId" AND o.tipo='APLICACION' AND o.estado IN ('APLICADO','PARCIAL'))
  THEN RAISE EXCEPTION 'Solo se compensa una aplicación efectiva del mismo lote' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.estado<>'APLICANDO' OR NEW.estado='APLICANDO'
   OR (OLD.id,OLD."institucionId",OLD."loteId",OLD.tipo,OLD.modo,OLD.clave,OLD."planHuella",OLD.motivo,OLD.autorizacion,OLD."actorId",OLD.inicio,OLD."compensaId")
   IS DISTINCT FROM (NEW.id,NEW."institucionId",NEW."loteId",NEW.tipo,NEW.modo,NEW.clave,NEW."planHuella",NEW.motivo,NEW.autorizacion,NEW."actorId",NEW.inicio,NEW."compensaId")
 THEN RAISE EXCEPTION 'Aplicación de importación protegida' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aplicacion_importacion BEFORE INSERT OR UPDATE ON "ImportacionAplicacion" FOR EACH ROW EXECUTE FUNCTION aplicacion_importacion();
CREATE TRIGGER aplicacion_conservada BEFORE DELETE OR TRUNCATE ON "ImportacionAplicacion" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

ALTER TABLE "ImportacionCambio" ADD CHECK (operacion IN ('CREATE','SKIP','CONFLICT','DELETE')
  AND entidad IN ('docente','designacion','periodo','cargo','carrera','espacio','item'));
-- Recibos: solo mientras su aplicación está en curso y del tipo que corresponde; después, inmutables.
CREATE FUNCTION cambio_importacion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM "ImportacionAplicacion" ap WHERE ap.id=NEW."aplicacionId" AND ap.estado='APLICANDO'
   AND (ap.tipo='COMPENSACION')=(NEW.operacion='DELETE'))
 THEN RAISE EXCEPTION 'Recibo fuera de una aplicación en curso' USING ERRCODE='23514'; END IF;
 IF NEW."itemId" IS NOT NULL AND NOT EXISTS(SELECT FROM importaciones_items i JOIN "ImportacionAplicacion" ap ON ap."loteId"=i.lote_id
   WHERE i.id=NEW."itemId" AND ap.id=NEW."aplicacionId")
 THEN RAISE EXCEPTION 'El recibo debe ser de una fila del mismo lote' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cambio_importacion BEFORE INSERT ON "ImportacionCambio" FOR EACH ROW EXECUTE FUNCTION cambio_importacion();
CREATE TRIGGER cambio_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "ImportacionCambio" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

-- ── Compensación: única vía de borrado de períodos, designaciones y docentes ───────────────────────────────────────
-- Autoriza borrar una entidad solo si una compensación EN CURSO (misma transacción) la lista como DELETE y la
-- aplicación compensada la había creado. Cualquier otro DELETE sigue rechazado como "Historia protegida".
CREATE FUNCTION compensacion_autoriza(ent text, eid text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM "ImportacionCambio" d JOIN "ImportacionAplicacion" c ON c.id=d."aplicacionId"
   WHERE c.tipo='COMPENSACION' AND c.estado='APLICANDO' AND d.operacion='DELETE' AND d.entidad=ent AND d."entidadId"=eid
   AND EXISTS(SELECT FROM "ImportacionCambio" o WHERE o."aplicacionId"=c."compensaId" AND o.operacion='CREATE' AND o.entidad=ent AND o."entidadId"=eid))
$$;
DROP TRIGGER conservar_periodos ON periodos_designacion;
CREATE TRIGGER conservar_periodos BEFORE TRUNCATE ON periodos_designacion FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE FUNCTION compensar_periodo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- Solo un período nunca rectificado (revisión 1), creado por la aplicación compensada, en meses abiertos.
 IF OLD.revision<>1 OR NOT compensacion_autoriza('periodo',OLD.id) THEN RAISE EXCEPTION 'Historia protegida' USING ERRCODE='23514'; END IF;
 PERFORM exigir_meses_abiertos(institucion_designacion(OLD.designacion_id),OLD.alta,OLD.baja);
 RETURN OLD;
END $$;
CREATE TRIGGER compensar_periodo BEFORE DELETE ON periodos_designacion FOR EACH ROW EXECUTE FUNCTION compensar_periodo();
CREATE FUNCTION compensar_entidad() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT compensacion_autoriza(TG_ARGV[0],OLD.id) THEN RAISE EXCEPTION 'Historia protegida' USING ERRCODE='23514'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER compensar_designacion BEFORE DELETE ON designaciones FOR EACH ROW EXECUTE FUNCTION compensar_entidad('designacion');
CREATE TRIGGER compensar_docente BEFORE DELETE ON docentes FOR EACH ROW EXECUTE FUNCTION compensar_entidad('docente');
-- horarios cuelga de designaciones con ON DELETE CASCADE: su protección por sentencia se dispararía aun con 0 filas.
-- Misma protección, por fila para DELETE (cualquier horario real sigue siendo imborrable).
DROP TRIGGER conservar_horario ON horarios;
CREATE TRIGGER conservar_horario BEFORE UPDATE OR TRUNCATE ON horarios FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_horario_fila BEFORE DELETE ON horarios FOR EACH ROW EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER designaciones_conservadas BEFORE TRUNCATE ON designaciones FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER docentes_conservados BEFORE TRUNCATE ON docentes FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

-- ── Evidencia de ítems: una fila aplicada solo pasa a COMPENSADO dentro de una compensación en curso que la lista,
-- sin cambiar ningún otro dato. La clave de fuente no cambia una vez asignada.
CREATE OR REPLACE FUNCTION conservar_origen_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   NEW.original=jsonb_build_object('fila',NEW.fila,'dni',NEW.dni,'datos',NEW.datos,'problemas',NEW.problemas);
 ELSE
   IF (NEW.original,NEW.lote_id,NEW.fila) IS DISTINCT FROM (OLD.original,OLD.lote_id,OLD.fila)
     OR (OLD.clave_fuente IS NOT NULL AND NEW.clave_fuente IS DISTINCT FROM OLD.clave_fuente) THEN
     RAISE EXCEPTION 'Evidencia de importación protegida' USING ERRCODE='23514';
   END IF;
   IF OLD.estado IN ('APLICADO','DESCARTADO','COMPENSADO') AND NOT (
       OLD.estado='APLICADO' AND NEW.estado='COMPENSADO'
       AND (NEW.dni,NEW.datos,NEW.problemas,NEW.entidad_id) IS NOT DISTINCT FROM (OLD.dni,OLD.datos,OLD.problemas,OLD.entidad_id)
       AND EXISTS(SELECT FROM "ImportacionCambio" c JOIN "ImportacionAplicacion" ap ON ap.id=c."aplicacionId"
         WHERE c."itemId"=OLD.id AND c.operacion='DELETE' AND ap.tipo='COMPENSACION' AND ap.estado='APLICANDO')) THEN
     RAISE EXCEPTION 'Evidencia de importación protegida' USING ERRCODE='23514';
   END IF;
   NEW.version=OLD.version+1;
 END IF;
 RETURN NEW;
END $$;

-- ── Permisos: separados por etapa. Aplicar conserva la capacidad actual (roles que ya gestionaban docentes);
-- compensar es nueva y no se asigna a ningún rol existente.
INSERT INTO permisos(id,codigo,modulo,descripcion) VALUES
 (gen_random_uuid()::text,'importacion.aplicar','importacion','Aplicar un plan de importación aprobado'),
 (gen_random_uuid()::text,'importacion.compensar','importacion','Compensar una aplicación de importación con motivo')
ON CONFLICT (codigo) DO NOTHING;
INSERT INTO rol_permisos(rol_id,permiso_id)
SELECT rp.rol_id,p.id FROM rol_permisos rp JOIN permisos pc ON pc.id=rp.permiso_id AND pc.codigo='docentes.gestionar'
CROSS JOIN permisos p WHERE p.codigo='importacion.aplicar'
ON CONFLICT DO NOTHING;

COMMIT;
