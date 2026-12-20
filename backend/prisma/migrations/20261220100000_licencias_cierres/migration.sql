BEGIN;
-- CreateEnum
CREATE TYPE "EstadoCierre" AS ENUM ('ABIERTO', 'CERRADO', 'REABIERTO');

-- AlterTable
ALTER TABLE "solicitudes_designaciones" ADD COLUMN     "regla_id" TEXT;

-- CreateTable
CREATE TABLE "CierreMensual" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes" INTEGER NOT NULL,
    "estado" "EstadoCierre" NOT NULL DEFAULT 'ABIERTO',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "actualizado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CierreMensual_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CierreEvento" (
    "id" TEXT NOT NULL,
    "cierreId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "desde" "EstadoCierre" NOT NULL,
    "hacia" "EstadoCierre" NOT NULL,
    "revision" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "instrumento" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CierreEvento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CierreRevision" (
    "id" TEXT NOT NULL,
    "cierreId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "resumen" JSONB NOT NULL,
    "huella" TEXT NOT NULL,
    "diferencias" JSONB,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CierreRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MovimientoSaldoLicencia" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "docenteId" TEXT NOT NULL,
    "solicitudId" TEXT NOT NULL,
    "motivoId" TEXT,
    "clave" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "dias" INTEGER NOT NULL,
    "unidad" TEXT NOT NULL,
    "reglaId" TEXT,
    "fecha" DATE NOT NULL,
    "actorId" TEXT NOT NULL,
    "creado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovimientoSaldoLicencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CierreMensual_institucionId_anio_mes_key" ON "CierreMensual"("institucionId", "anio", "mes");

-- CreateIndex
CREATE UNIQUE INDEX "CierreEvento_cierreId_version_key" ON "CierreEvento"("cierreId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CierreRevision_cierreId_revision_key" ON "CierreRevision"("cierreId", "revision");

-- CreateIndex
CREATE INDEX "MovimientoSaldoLicencia_docenteId_motivoId_idx" ON "MovimientoSaldoLicencia"("docenteId", "motivoId");

-- CreateIndex
CREATE INDEX "MovimientoSaldoLicencia_solicitudId_idx" ON "MovimientoSaldoLicencia"("solicitudId");

-- CreateIndex
CREATE UNIQUE INDEX "MovimientoSaldoLicencia_institucionId_clave_key" ON "MovimientoSaldoLicencia"("institucionId", "clave");

-- AddForeignKey
ALTER TABLE "solicitudes_designaciones" ADD CONSTRAINT "solicitudes_designaciones_regla_id_fkey" FOREIGN KEY ("regla_id") REFERENCES "reglas_variantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CierreMensual" ADD CONSTRAINT "CierreMensual_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CierreEvento" ADD CONSTRAINT "CierreEvento_cierreId_fkey" FOREIGN KEY ("cierreId") REFERENCES "CierreMensual"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CierreRevision" ADD CONSTRAINT "CierreRevision_cierreId_fkey" FOREIGN KEY ("cierreId") REFERENCES "CierreMensual"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoSaldoLicencia" ADD CONSTRAINT "MovimientoSaldoLicencia_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoSaldoLicencia" ADD CONSTRAINT "MovimientoSaldoLicencia_solicitudId_fkey" FOREIGN KEY ("solicitudId") REFERENCES "solicitudes_licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoSaldoLicencia" ADD CONSTRAINT "MovimientoSaldoLicencia_reglaId_fkey" FOREIGN KEY ("reglaId") REFERENCES "reglas_variantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────── SPEC-003: invariante de meses cerrados ─────────
-- Política de apertura: un mes sin fila es ABIERTO. La exclusión es por institución: todo escritor toma la fila de la
-- institución FOR SHARE (orden: docente → institución) y el cierre la toma FOR UPDATE. Así no hay TOCTOU sin materializar meses.
CREATE FUNCTION exigir_meses_abiertos(inst text, desde date, hasta date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE c record;
BEGIN
 IF inst IS NULL OR desde IS NULL OR desde > coalesce(hasta,'infinity') THEN RETURN; END IF;
 PERFORM 1 FROM instituciones WHERE id=inst FOR SHARE;
 SELECT anio,mes INTO c FROM "CierreMensual" WHERE "institucionId"=inst AND estado='CERRADO'
   AND make_date(anio,mes,1) BETWEEN date_trunc('month',desde)::date AND coalesce(hasta,'infinity')
   ORDER BY anio,mes LIMIT 1;
 IF FOUND THEN RAISE EXCEPTION 'MES_CERRADO %', to_char(make_date(c.anio,c.mes,1),'YYYY-MM') USING ERRCODE='23514'; END IF;
END $$;

-- Días cuya situación cambia entre dos intervalos [od,oh] y [nd,nh] (NULL = vacío; hasta NULL = sin fin).
CREATE FUNCTION exigir_cambio(inst text, od date, oh date, nd date, nh date) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 oh:=coalesce(oh,'infinity'); nh:=coalesce(nh,'infinity');
 IF od IS NOT NULL AND od>oh THEN od:=NULL; END IF;
 IF nd IS NOT NULL AND nd>nh THEN nd:=NULL; END IF;
 IF od IS NULL AND nd IS NULL THEN RETURN; END IF;
 IF od IS NULL THEN PERFORM exigir_meses_abiertos(inst,nd,nh); RETURN; END IF;
 IF nd IS NULL THEN PERFORM exigir_meses_abiertos(inst,od,oh); RETURN; END IF;
 IF od<>nd THEN PERFORM exigir_meses_abiertos(inst,least(od,nd),greatest(od,nd)-1); END IF;
 IF oh<>nh THEN PERFORM exigir_meses_abiertos(inst,least(oh,nh)+1,greatest(oh,nh)); END IF;
END $$;

CREATE FUNCTION mes_asistencia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM exigir_meses_abiertos(NEW.institucion_id,NEW.fecha,NEW.fecha); RETURN NEW; END $$;
CREATE TRIGGER mes_asistencia BEFORE INSERT OR UPDATE ON asistencias FOR EACH ROW EXECUTE FUNCTION mes_asistencia();

CREATE FUNCTION mes_evento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN PERFORM exigir_meses_abiertos(OLD.institucion_id,OLD.fecha,coalesce(OLD.fecha_hasta,OLD.fecha)); END IF;
 PERFORM exigir_meses_abiertos(NEW.institucion_id,NEW.fecha,coalesce(NEW.fecha_hasta,NEW.fecha));
 RETURN NEW;
END $$;
CREATE TRIGGER mes_evento BEFORE INSERT OR UPDATE ON feriados FOR EACH ROW EXECUTE FUNCTION mes_evento();

CREATE FUNCTION institucion_designacion(g text) RETURNS text LANGUAGE sql STABLE AS
 $$ SELECT d.institucion_id FROM designaciones x JOIN docentes d ON d.id=x.docente_id WHERE x.id=g $$;

CREATE FUNCTION mes_horario() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM exigir_meses_abiertos(institucion_designacion(NEW."designacionId"),NEW.desde,CASE WHEN NEW.excepcion THEN NEW.desde END);
 RETURN NEW;
END $$;
CREATE TRIGGER mes_horario BEFORE INSERT ON "EdicionHorario" FOR EACH ROW EXECUTE FUNCTION mes_horario();

CREATE FUNCTION mes_periodo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inst text:=institucion_designacion(NEW.designacion_id);
BEGIN
 IF TG_OP='INSERT' THEN PERFORM exigir_meses_abiertos(inst,NEW.alta,NEW.baja); RETURN NEW; END IF;
 IF (OLD.designacion_id,OLD.revista,OLD.horas,OLD."ofertaId",OLD.contexto::text,OLD.disp_alta,OLD.disp_baja,OLD.motivo_baja)
   IS DISTINCT FROM (NEW.designacion_id,NEW.revista,NEW.horas,NEW."ofertaId",NEW.contexto::text,NEW.disp_alta,NEW.disp_baja,NEW.motivo_baja) THEN
   PERFORM exigir_meses_abiertos(institucion_designacion(OLD.designacion_id),OLD.alta,OLD.baja);
   PERFORM exigir_meses_abiertos(inst,NEW.alta,NEW.baja);
 ELSE PERFORM exigir_cambio(inst,OLD.alta,OLD.baja,NEW.alta,NEW.baja); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mes_periodo BEFORE INSERT OR UPDATE ON periodos_designacion FOR EACH ROW EXECUTE FUNCTION mes_periodo();

-- Intervalo en que la licencia clasifica obligaciones (mismo criterio que asistencias/obligaciones.ts).
CREATE FUNCTION licencia_efectiva(estado "EstadoSolicitud", sid text, desde date, hasta date, dias int, OUT d date, OUT h date)
LANGUAGE plpgsql STABLE AS $$
DECLARE r date;
BEGIN
 IF estado NOT IN ('AUTORIZADA','FINALIZADA','INTERRUMPIDA','CANCELADA_CESE') OR (estado='CANCELADA_CESE' AND dias<=0) THEN RETURN; END IF;
 d:=desde; h:=hasta;
 IF estado='FINALIZADA' THEN SELECT fecha_efectiva-1 INTO r FROM reincorporaciones WHERE solicitud_id=sid; h:=least(h,r); END IF;
END $$;

CREATE FUNCTION mes_licencia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; n record;
BEGIN
 n:=licencia_efectiva(NEW.estado,NEW.id,NEW.fecha_desde,NEW.fecha_hasta,NEW.dias_computados);
 IF TG_OP='INSERT' THEN PERFORM exigir_meses_abiertos(NEW.institucion_id,n.d,n.h); RETURN NEW; END IF;
 o:=licencia_efectiva(OLD.estado,OLD.id,OLD.fecha_desde,OLD.fecha_hasta,OLD.dias_computados);
 IF (OLD.motivo_id,OLD.tipo_licencia_id,OLD.docente_id) IS DISTINCT FROM (NEW.motivo_id,NEW.tipo_licencia_id,NEW.docente_id) THEN
   PERFORM exigir_meses_abiertos(NEW.institucion_id,o.d,o.h);
   PERFORM exigir_meses_abiertos(NEW.institucion_id,n.d,n.h);
 ELSE PERFORM exigir_cambio(NEW.institucion_id,o.d,o.h,n.d,n.h); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mes_licencia BEFORE INSERT OR UPDATE ON solicitudes_licencias FOR EACH ROW EXECUTE FUNCTION mes_licencia();

CREATE FUNCTION mes_licencia_designacion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record; e record; f record;
BEGIN
 FOR f IN SELECT * FROM (SELECT (CASE WHEN TG_OP<>'INSERT' THEN OLD.solicitud_id END) AS id
   UNION SELECT (CASE WHEN TG_OP<>'DELETE' THEN NEW.solicitud_id END)) x WHERE id IS NOT NULL LOOP
   SELECT * INTO s FROM solicitudes_licencias WHERE id=f.id;
   IF FOUND THEN
     e:=licencia_efectiva(s.estado,s.id,s.fecha_desde,s.fecha_hasta,s.dias_computados);
     IF TG_OP<>'UPDATE' OR (OLD.designacion_id,OLD.variante_id,OLD.revista) IS DISTINCT FROM (NEW.designacion_id,NEW.variante_id,NEW.revista) THEN
       PERFORM exigir_meses_abiertos(s.institucion_id,e.d,e.h);
     END IF;
   END IF;
 END LOOP;
 RETURN coalesce(NEW,OLD);
END $$;
CREATE TRIGGER mes_licencia_designacion BEFORE INSERT OR UPDATE OR DELETE ON solicitudes_designaciones FOR EACH ROW EXECUTE FUNCTION mes_licencia_designacion();

CREATE FUNCTION mes_suplencia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inst text; ok boolean;
BEGIN
 SELECT institucion_id INTO inst FROM reemplazos WHERE id=coalesce(NEW.reemplazo_id,OLD.reemplazo_id);
 IF TG_OP='INSERT' THEN PERFORM exigir_meses_abiertos(inst,NEW.fecha_desde,NEW.fecha_hasta);
 ELSIF TG_OP='DELETE' THEN PERFORM exigir_meses_abiertos(inst,OLD.fecha_desde,OLD.fecha_hasta);
 ELSIF (OLD.suplente_id,OLD.reemplazo_id) IS DISTINCT FROM (NEW.suplente_id,NEW.reemplazo_id) THEN
   PERFORM exigir_meses_abiertos(inst,OLD.fecha_desde,OLD.fecha_hasta); PERFORM exigir_meses_abiertos(inst,NEW.fecha_desde,NEW.fecha_hasta);
 ELSE PERFORM exigir_cambio(inst,OLD.fecha_desde,OLD.fecha_hasta,NEW.fecha_desde,NEW.fecha_hasta); END IF;
 RETURN coalesce(NEW,OLD);
END $$;
CREATE TRIGGER mes_suplencia BEFORE INSERT OR UPDATE OR DELETE ON reemplazo_docentes FOR EACH ROW EXECUTE FUNCTION mes_suplencia();

CREATE FUNCTION mes_reemplazo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ef text[]:=ARRAY['ACTIVO','FINALIZADO']; od date; oh date; nd date; nh date;
BEGIN
 IF NEW.estado::text=ANY(ef) THEN nd:=NEW.fecha_desde; nh:=NEW.fecha_hasta; END IF;
 IF TG_OP='UPDATE' AND OLD.estado::text=ANY(ef) THEN od:=OLD.fecha_desde; oh:=OLD.fecha_hasta; END IF;
 IF TG_OP='UPDATE' AND (OLD.designacion_id,OLD.titular_id) IS DISTINCT FROM (NEW.designacion_id,NEW.titular_id) THEN
   PERFORM exigir_meses_abiertos(NEW.institucion_id,od,oh); PERFORM exigir_meses_abiertos(NEW.institucion_id,nd,nh);
 ELSE PERFORM exigir_cambio(NEW.institucion_id,od,oh,nd,nh); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mes_reemplazo BEFORE INSERT OR UPDATE ON reemplazos FOR EACH ROW EXECUTE FUNCTION mes_reemplazo();

-- Reglas: versiones inmutables. Solo se acota la vigencia de la última.
CREATE FUNCTION regla_inmutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD.variante_id,OLD.version,OLD.vigencia_desde,OLD.definicion::text,OLD.nota,OLD.creada_por_id)
   IS DISTINCT FROM (NEW.variante_id,NEW.version,NEW.vigencia_desde,NEW.definicion::text,NEW.nota,NEW.creada_por_id)
   OR (NEW.vigencia_hasta IS NOT NULL AND NEW.vigencia_hasta<NEW.vigencia_desde)
 THEN RAISE EXCEPTION 'Regla versionada: cree una nueva versión' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER regla_inmutable BEFORE UPDATE ON reglas_variantes FOR EACH ROW EXECUTE FUNCTION regla_inmutable();
CREATE TRIGGER regla_conservada BEFORE DELETE OR TRUNCATE ON reglas_variantes FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
ALTER TABLE solicitudes_designaciones ADD CONSTRAINT regla_de_la_variante CHECK (regla_id IS NULL OR variante_id IS NOT NULL);
CREATE FUNCTION regla_de_variante() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.regla_id IS NOT NULL AND NOT EXISTS(SELECT FROM reglas_variantes WHERE id=NEW.regla_id AND variante_id=NEW.variante_id)
 THEN RAISE EXCEPTION 'Regla ajena a la variante' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER regla_de_variante BEFORE INSERT OR UPDATE ON solicitudes_designaciones FOR EACH ROW EXECUTE FUNCTION regla_de_variante();

-- Libro de saldos: inmutable, dentro de meses abiertos y sin saldo negativo por solicitud.
ALTER TABLE "MovimientoSaldoLicencia" ADD CHECK (dias<>0 AND tipo IN ('CONSUMO','REVERSION','AJUSTE','MIGRACION') AND trim(clave)<>'');
CREATE FUNCTION movimiento_saldo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM solicitudes_licencias WHERE id=NEW."solicitudId" AND institucion_id=NEW."institucionId" AND docente_id=NEW."docenteId"
   AND motivo_id IS NOT DISTINCT FROM NEW."motivoId") THEN RAISE EXCEPTION 'Movimiento ajeno a la solicitud' USING ERRCODE='23514'; END IF;
 IF NEW.tipo<>'MIGRACION' THEN PERFORM exigir_meses_abiertos(NEW."institucionId",NEW.fecha,NEW.fecha); END IF;
 IF (SELECT coalesce(sum(dias),0) FROM "MovimientoSaldoLicencia" WHERE "solicitudId"=NEW."solicitudId")+NEW.dias<0
 THEN RAISE EXCEPTION 'Saldo negativo' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER movimiento_saldo BEFORE INSERT ON "MovimientoSaldoLicencia" FOR EACH ROW EXECUTE FUNCTION movimiento_saldo();

-- Cierre: transiciones con versión, evento y revisión en la misma transacción (constraint trigger diferido).
ALTER TABLE "CierreMensual" ADD CHECK (mes BETWEEN 1 AND 12 AND anio BETWEEN 1900 AND 2999 AND revision>=0 AND version>0);
ALTER TABLE "CierreEvento" ADD CHECK (trim(motivo)<>'' AND desde<>hacia);
ALTER TABLE "CierreRevision" ADD CHECK (trim(motivo)<>'' AND revision>0 AND huella ~ '^[a-f0-9]{64}$');
CREATE FUNCTION validar_cierre() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND (NEW.estado<>'ABIERTO' OR NEW.version<>1 OR NEW.revision<>0) THEN
   RAISE EXCEPTION 'Cierre inicial inválido' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND ((OLD.id,OLD."institucionId",OLD.anio,OLD.mes) IS DISTINCT FROM (NEW.id,NEW."institucionId",NEW.anio,NEW.mes)
   OR NEW.version<>OLD.version+1
   OR NOT ((OLD.estado IN ('ABIERTO','REABIERTO') AND NEW.estado='CERRADO' AND NEW.revision=OLD.revision+1)
        OR (OLD.estado='CERRADO' AND NEW.estado='REABIERTO' AND NEW.revision=OLD.revision)))
 THEN RAISE EXCEPTION 'Transición de cierre inválida' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validar_cierre BEFORE INSERT OR UPDATE ON "CierreMensual" FOR EACH ROW EXECUTE FUNCTION validar_cierre();
CREATE FUNCTION cierre_documentado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM "CierreEvento" WHERE "cierreId"=NEW.id AND version=NEW.version AND desde=OLD.estado AND hacia=NEW.estado AND revision=NEW.revision)
 OR (NEW.estado='CERRADO' AND NOT EXISTS(SELECT FROM "CierreRevision" WHERE "cierreId"=NEW.id AND revision=NEW.revision))
 THEN RAISE EXCEPTION 'Cierre sin evento o resumen' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER cierre_documentado AFTER UPDATE ON "CierreMensual" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cierre_documentado();
CREATE TRIGGER conservar_cierre BEFORE DELETE OR TRUNCATE ON "CierreMensual" FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia();
DO $$ DECLARE tabla text; BEGIN
 FOREACH tabla IN ARRAY ARRAY['CierreEvento','CierreRevision','MovimientoSaldoLicencia'] LOOP
   EXECUTE format('CREATE TRIGGER inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION preservar_historia()',tabla);
 END LOOP;
END $$;

-- Backfill: consumos solo de licencias con autorización registrada en su historial. Sin evidencia → incidencia.
-- No se crean cierres: los meses históricos quedan ABIERTOS (estado desconocido, nunca cerrado ficticio).
INSERT INTO "MovimientoSaldoLicencia"(id,"institucionId","docenteId","solicitudId","motivoId",clave,tipo,dias,unidad,fecha,"actorId")
 SELECT gen_random_uuid()::text,s.institucion_id,s.docente_id,s.id,s.motivo_id,'migracion:'||s.id,'MIGRACION',s.dias_computados,
   'DIAS_COMPUTADOS',s.fecha_desde,'migracion-003'
 FROM solicitudes_licencias s
 WHERE s.motivo_id IS NOT NULL AND s.origen='SOLICITUD' AND s.dias_computados>0
   AND (licencia_efectiva(s.estado,s.id,s.fecha_desde,s.fecha_hasta,s.dias_computados)).d IS NOT NULL
   AND EXISTS(SELECT FROM historial_estados h WHERE h.solicitud_id=s.id AND h.estado_nuevo='AUTORIZADA');
INSERT INTO "Incidencia"(id,"institucionId",huella,clase,fuente,"solicitudId",actualizada)
 SELECT gen_random_uuid()::text,s.institucion_id,'saldo:'||s.id,'SALDO_SIN_ACREDITAR','migracion-003:'||s.id,s.id,now()
 FROM solicitudes_licencias s
 WHERE s.motivo_id IS NOT NULL AND s.origen='SOLICITUD' AND s.dias_computados>0
   AND (licencia_efectiva(s.estado,s.id,s.fecha_desde,s.fecha_hasta,s.dias_computados)).d IS NOT NULL
   AND NOT EXISTS(SELECT FROM historial_estados h WHERE h.solicitud_id=s.id AND h.estado_nuevo='AUTORIZADA');

INSERT INTO permisos(id,codigo,modulo,descripcion) VALUES
 (gen_random_uuid()::text,'cierres.ver','cierres','Consultar cierres mensuales y su preflight'),
 (gen_random_uuid()::text,'cierres.cerrar','cierres','Cerrar o recerrar un mes con resumen consolidado'),
 (gen_random_uuid()::text,'cierres.reabrir','cierres','Reabrir un mes cerrado con motivo e instrumento')
ON CONFLICT(codigo) DO NOTHING;
COMMIT;
