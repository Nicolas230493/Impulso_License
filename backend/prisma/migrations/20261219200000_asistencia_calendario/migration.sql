BEGIN;
-- AlterEnum
ALTER TYPE "EstadoAsistencia" ADD VALUE 'NO_APLICA';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoDiaNoLaborable" ADD VALUE 'PARO';
ALTER TYPE "TipoDiaNoLaborable" ADD VALUE 'JORNADA';
ALTER TYPE "TipoDiaNoLaborable" ADD VALUE 'EXCEPCION';


DROP INDEX "feriados_institucion_id_fecha_key";

-- AlterTable
ALTER TABLE "Incidencia" ADD COLUMN     "asistenciaId" TEXT;

-- AlterTable
ALTER TABLE "asistencias" ADD COLUMN     "evidencia" TEXT,
ADD COLUMN     "fuente" JSONB,
ADD COLUMN     "horarioId" TEXT,
ADD COLUMN     "motivo" TEXT,
ADD COLUMN     "periodoId" TEXT,
ADD COLUMN     "reemplazoDocenteId" TEXT,
ADD COLUMN     "retiro" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tardanza" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "feriados" ADD COLUMN     "activo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "actorId" TEXT,
ADD COLUMN     "administrativo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lectivo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "motivo" TEXT,
ADD COLUMN     "prioridad" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sedeId" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "horarios" ADD COLUMN     "actividad" TEXT NOT NULL DEFAULT 'LECTIVA',
ADD COLUMN     "cantidad" INTEGER,
ADD COLUMN     "comision" TEXT,
ADD COLUMN     "edicionId" TEXT,
ADD COLUMN     "turno" "Turno",
ADD COLUMN     "unidad" TEXT NOT NULL DEFAULT 'MINUTOS';

-- CreateTable
CREATE TABLE "EdicionHorario" (
    "id" TEXT NOT NULL,
    "designacionId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "excepcion" BOOLEAN NOT NULL DEFAULT false,
    "actorId" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "creada" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EdicionHorario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CambioCalendario" (
    "id" TEXT NOT NULL,
    "eventoId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anterior" JSONB,
    "nuevo" JSONB NOT NULL,

    CONSTRAINT "CambioCalendario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CambioAsistencia" (
    "id" TEXT NOT NULL,
    "asistenciaId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anterior" JSONB,
    "nuevo" JSONB NOT NULL,

    CONSTRAINT "CambioAsistencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReciboAsistencia" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "respuesta" JSONB NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReciboAsistencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EdicionHorario_designacionId_revision_key" ON "EdicionHorario"("designacionId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "CambioCalendario_eventoId_version_key" ON "CambioCalendario"("eventoId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CambioAsistencia_asistenciaId_version_key" ON "CambioAsistencia"("asistenciaId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ReciboAsistencia_institucionId_actorId_clave_key" ON "ReciboAsistencia"("institucionId", "actorId", "clave");

-- CreateIndex
CREATE INDEX "Incidencia_asistenciaId_idx" ON "Incidencia"("asistenciaId");

-- CreateIndex
CREATE INDEX "asistencias_designacion_id_fecha_idx" ON "asistencias"("designacion_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "asistencias_horarioId_fecha_docente_id_key" ON "asistencias"("horarioId", "fecha", "docente_id");

-- CreateIndex
CREATE INDEX "feriados_institucion_id_fecha_fecha_hasta_idx" ON "feriados"("institucion_id", "fecha", "fecha_hasta");

-- CreateIndex
CREATE INDEX "horarios_designacion_id_edicionId_idx" ON "horarios"("designacion_id", "edicionId");

-- AddForeignKey
ALTER TABLE "EdicionHorario" ADD CONSTRAINT "EdicionHorario_designacionId_fkey" FOREIGN KEY ("designacionId") REFERENCES "designaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horarios" ADD CONSTRAINT "horarios_edicionId_fkey" FOREIGN KEY ("edicionId") REFERENCES "EdicionHorario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feriados" ADD CONSTRAINT "feriados_sedeId_fkey" FOREIGN KEY ("sedeId") REFERENCES "sedes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioCalendario" ADD CONSTRAINT "CambioCalendario_eventoId_fkey" FOREIGN KEY ("eventoId") REFERENCES "feriados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioAsistencia" ADD CONSTRAINT "CambioAsistencia_asistenciaId_fkey" FOREIGN KEY ("asistenciaId") REFERENCES "asistencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistencias" ADD CONSTRAINT "asistencias_horarioId_fkey" FOREIGN KEY ("horarioId") REFERENCES "horarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistencias" ADD CONSTRAINT "asistencias_periodoId_fkey" FOREIGN KEY ("periodoId") REFERENCES "periodos_designacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistencias" ADD CONSTRAINT "asistencias_reemplazoDocenteId_fkey" FOREIGN KEY ("reemplazoDocenteId") REFERENCES "reemplazo_docentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incidencia" ADD CONSTRAINT "Incidencia_asistenciaId_fkey" FOREIGN KEY ("asistenciaId") REFERENCES "asistencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ningún horario anterior tenía vigencia acreditada. El registro conserva su ID y precisión diaria.
ALTER TABLE "Incidencia" DROP CONSTRAINT "Incidencia_check1",
  ADD CHECK (num_nonnulls("itemId","periodoId","solicitudId","asistenciaId")>=1);
CREATE FUNCTION validar_caso_asistencia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (TG_OP='UPDATE' AND OLD."asistenciaId" IS DISTINCT FROM NEW."asistenciaId")
 OR (NEW."asistenciaId" IS NOT NULL AND NOT EXISTS (
   SELECT FROM asistencias WHERE id=NEW."asistenciaId" AND institucion_id=NEW."institucionId"))
 THEN RAISE EXCEPTION 'Asistencia incompatible' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER caso_asistencia BEFORE INSERT OR UPDATE ON "Incidencia" FOR EACH ROW EXECUTE FUNCTION validar_caso_asistencia();

INSERT INTO "Incidencia"(id,"institucionId",huella,clase,fuente,"asistenciaId",actualizada)
 SELECT gen_random_uuid()::text,institucion_id,'diaria:'||id,'ASISTENCIA_DIARIA','diaria:'||id,id,now()
 FROM asistencias WHERE "horarioId" IS NULL;
INSERT INTO "CambioAsistencia"(id,"asistenciaId",version,"actorId",fecha,nuevo)
 SELECT gen_random_uuid()::text,id,1,registrada_por_id,updated_at,to_jsonb(a) FROM asistencias a;
INSERT INTO "CambioCalendario"(id,"eventoId",version,"actorId",nuevo)
 SELECT gen_random_uuid()::text,id,1,'migracion-002',to_jsonb(f) FROM feriados f;
DO $$ BEGIN
 IF EXISTS(SELECT FROM asistencias a LEFT JOIN "Incidencia" i ON i."asistenciaId"=a.id WHERE i.id IS NULL)
 THEN RAISE EXCEPTION 'Registro diario sin revisar'; END IF;
END $$;
CREATE UNIQUE INDEX asistencias_diarias_legado ON asistencias(designacion_id,fecha) WHERE "horarioId" IS NULL;
DROP INDEX "asistencias_designacion_id_fecha_key";

ALTER TABLE "EdicionHorario" ADD CHECK (revision>0 AND trim(motivo)<>'');
ALTER TABLE horarios ADD CHECK ("edicionId" IS NULL OR
 (dia_semana BETWEEN 1 AND 7 AND hora_desde ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 AND hora_hasta ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND hora_desde<>hora_hasta
 AND actividad IN ('LECTIVA','CARGO','NO_LECTIVA','ESPECIAL')
 AND ((unidad='MINUTOS' AND cantidad IS NULL) OR
 (unidad IN ('CATEDRA','DIA','OBLIGACION') AND cantidad IS NOT NULL AND cantidad>0))));
CREATE FUNCTION validar_horario() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM "EdicionHorario" e WHERE e.id=NEW."edicionId" AND e."designacionId"=NEW.designacion_id AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'Cree una edición para las franjas de la designación' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER horario_propio BEFORE INSERT ON horarios FOR EACH ROW EXECUTE FUNCTION validar_horario();
CREATE TRIGGER conservar_horario BEFORE UPDATE OR DELETE OR TRUNCATE ON horarios FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_edicion BEFORE UPDATE OR DELETE OR TRUNCATE ON "EdicionHorario" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();

CREATE FUNCTION validar_hecho() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE h horarios; g designaciones; minutos integer;
BEGIN
 IF (TG_OP='INSERT' AND NEW.version<>1) OR (TG_OP='UPDATE' AND
  (NEW.version<>OLD.version+1 OR nullif(trim(NEW.motivo),'') IS NULL
   OR (OLD.id,OLD.institucion_id,OLD.docente_id,OLD.designacion_id,OLD.fecha,OLD.created_at)
    IS DISTINCT FROM (NEW.id,NEW.institucion_id,NEW.docente_id,NEW.designacion_id,NEW.fecha,NEW.created_at)
   OR (OLD."horarioId" IS DISTINCT FROM NEW."horarioId" AND nullif(trim(NEW.evidencia),'') IS NULL)))
 THEN RAISE EXCEPTION 'Versión o causa inválida' USING ERRCODE='23514'; END IF;
 SELECT * INTO g FROM designaciones WHERE id=NEW.designacion_id;
 SELECT * INTO h FROM horarios WHERE id=NEW."horarioId" AND designacion_id=g.id;
 IF h.id IS NULL OR h.dia_semana<>extract(isodow FROM NEW.fecha) OR NEW.fuente IS NULL
 OR NEW.fecha>(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
 OR h."edicionId" IS DISTINCT FROM (SELECT id FROM "EdicionHorario" WHERE "designacionId"=g.id AND desde<=NEW.fecha
   AND (NOT excepcion OR desde=NEW.fecha) ORDER BY excepcion DESC,desde DESC,revision DESC LIMIT 1)
 OR NOT EXISTS(SELECT FROM periodos_designacion p WHERE p.id=NEW."periodoId" AND p.designacion_id=g.id
  AND p.alta<=NEW.fecha AND (p.baja IS NULL OR p.baja>=NEW.fecha) AND p.revision::text=NEW.fuente->>'revision')
 OR NOT EXISTS(SELECT FROM usuarios WHERE id=NEW.registrada_por_id AND institucion_id=NEW.institucion_id)
 OR (SELECT count(*) FROM docentes WHERE id IN(g.docente_id,NEW.docente_id) AND institucion_id=NEW.institucion_id)
   <> (CASE WHEN g.docente_id=NEW.docente_id THEN 1 ELSE 2 END)
 OR (NEW."reemplazoDocenteId" IS NULL AND g.docente_id<>NEW.docente_id)
 OR (NEW."reemplazoDocenteId" IS NOT NULL AND NOT EXISTS(
  SELECT FROM reemplazo_docentes rd JOIN reemplazos r ON r.id=rd.reemplazo_id
  WHERE rd.id=NEW."reemplazoDocenteId" AND rd.suplente_id=NEW.docente_id AND rd.suplente_id<>g.docente_id
  AND r.designacion_id=g.id AND r.titular_id=g.docente_id AND r.institucion_id=NEW.institucion_id
  AND r.estado IN ('ACTIVO','FINALIZADO') AND NEW.fecha BETWEEN rd.fecha_desde AND rd.fecha_hasta
  AND NEW.fecha BETWEEN r.fecha_desde AND r.fecha_hasta
  AND (NOT EXISTS(SELECT FROM coberturas c WHERE c.reemplazo_docente_id=rd.id)
   OR EXISTS(SELECT FROM coberturas c WHERE c.reemplazo_docente_id=rd.id AND c.horario_id=h.id))))
 THEN RAISE EXCEPTION 'Obligación incompatible' USING ERRCODE='23514'; END IF;
 minutos=(1440+extract(epoch FROM (h.hora_hasta::time-h.hora_desde::time))::integer/60)%1440;
 IF NEW.tardanza<0 OR NEW.retiro<0 OR NEW.tardanza+NEW.retiro>=minutos OR
    (NEW.estado<>'PRESENTE' AND NEW.tardanza+NEW.retiro>0) OR NEW.estado IN ('TARDANZA','RETIRO','LICENCIA')
 THEN RAISE EXCEPTION 'Duración o hecho inválido' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validar_hecho BEFORE INSERT OR UPDATE ON asistencias FOR EACH ROW EXECUTE FUNCTION validar_hecho();

CREATE FUNCTION validar_evento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.fecha_hasta<NEW.fecha OR NEW.prioridad NOT BETWEEN 0 AND 100
 OR (NEW."sedeId" IS NOT NULL AND NOT EXISTS(SELECT FROM sedes WHERE id=NEW."sedeId" AND institucion_id=NEW.institucion_id))
 OR (TG_OP='INSERT' AND NEW.version<>1)
 OR (TG_OP='UPDATE' AND (NEW.version<>OLD.version+1 OR NEW.id<>OLD.id OR NEW.institucion_id<>OLD.institucion_id
  OR NEW."actorId" IS NULL OR nullif(trim(NEW.motivo),'') IS NULL))
 THEN RAISE EXCEPTION 'Calendario incompatible' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER verificar_evento BEFORE INSERT OR UPDATE ON feriados FOR EACH ROW EXECUTE FUNCTION validar_evento();
CREATE FUNCTION auditar_franja() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='asistencias' THEN
   INSERT INTO "CambioAsistencia"(id,"asistenciaId",version,"actorId",anterior,nuevo)
   VALUES(gen_random_uuid()::text,NEW.id,NEW.version,NEW.registrada_por_id,to_jsonb(OLD),to_jsonb(NEW));
 ELSE
   INSERT INTO "CambioCalendario"(id,"eventoId",version,"actorId",anterior,nuevo)
   VALUES(gen_random_uuid()::text,NEW.id,NEW.version,coalesce(NEW."actorId",'seed'),to_jsonb(OLD),to_jsonb(NEW));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auditar_hecho AFTER INSERT OR UPDATE ON asistencias FOR EACH ROW EXECUTE FUNCTION auditar_franja();
CREATE TRIGGER auditar_evento AFTER INSERT OR UPDATE ON feriados FOR EACH ROW EXECUTE FUNCTION auditar_franja();
CREATE TRIGGER conservar_hecho BEFORE DELETE OR TRUNCATE ON asistencias FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_evento BEFORE DELETE OR TRUNCATE ON feriados FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_h_asistencia BEFORE UPDATE OR DELETE OR TRUNCATE ON "CambioAsistencia" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_h_calendario BEFORE UPDATE OR DELETE OR TRUNCATE ON "CambioCalendario" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
CREATE TRIGGER conservar_recibo BEFORE UPDATE OR DELETE OR TRUNCATE ON "ReciboAsistencia" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
INSERT INTO permisos(id,codigo,modulo,descripcion) VALUES(gen_random_uuid()::text,'asistencia.rectificar','asistencias','Rectificar asistencia con motivo') ON CONFLICT(codigo) DO NOTHING;
COMMIT;
