-- DropForeignKey
ALTER TABLE "periodos_designacion" DROP CONSTRAINT "periodos_designacion_designacion_id_fkey";

-- AlterTable
ALTER TABLE "periodos_designacion" ADD COLUMN     "actorId" TEXT,
ADD COLUMN     "contexto" JSONB,
ADD COLUMN     "horas" INTEGER,
ADD COLUMN     "motivoCambio" TEXT,
ADD COLUMN     "ofertaId" TEXT,
ADD COLUMN     "revista" "SituacionRevista";

-- CreateTable
CREATE TABLE "RevisionPeriodo" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "periodoId" TEXT NOT NULL,
    "anterior" JSONB NOT NULL,
    "motivo" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevisionPeriodo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReglaCarga" (
    "id" TEXT NOT NULL,
    "institucionId" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "umbral" INTEGER NOT NULL DEFAULT 32,
    "bloquear" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ReglaCarga_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExcepcionCarga" (
    "id" TEXT NOT NULL,
    "docenteId" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "motivo" TEXT NOT NULL,
    "instrumento" TEXT,
    "actorId" TEXT NOT NULL,
    "creada" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExcepcionCarga_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanEstudio" (
    "id" TEXT NOT NULL,
    "carreraId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "instrumento" TEXT,

    CONSTRAINT "PlanEstudio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanUnidadCurricular" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "espacioId" TEXT NOT NULL,

    CONSTRAINT "PlanUnidadCurricular_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfertaAcademica" (
    "id" TEXT NOT NULL,
    "unidadId" TEXT NOT NULL,
    "sedeId" TEXT NOT NULL,
    "cursoId" TEXT NOT NULL,

    CONSTRAINT "OfertaAcademica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConstanciaEmitida" (
    "id" TEXT NOT NULL,
    "docenteId" TEXT NOT NULL,
    "emisorId" TEXT NOT NULL,
    "corte" DATE NOT NULL,
    "emitida" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "plantilla" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "sha256" TEXT NOT NULL,

    CONSTRAINT "ConstanciaEmitida_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevisionPeriodo_periodoId_fecha_idx" ON "RevisionPeriodo"("periodoId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "ReglaCarga_institucionId_desde_key" ON "ReglaCarga"("institucionId", "desde");

-- CreateIndex
CREATE INDEX "ExcepcionCarga_docenteId_desde_hasta_idx" ON "ExcepcionCarga"("docenteId", "desde", "hasta");

-- CreateIndex
CREATE UNIQUE INDEX "PlanEstudio_carreraId_version_key" ON "PlanEstudio"("carreraId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "PlanUnidadCurricular_planId_espacioId_key" ON "PlanUnidadCurricular"("planId", "espacioId");

-- CreateIndex
CREATE INDEX "OfertaAcademica_cursoId_idx" ON "OfertaAcademica"("cursoId");

-- CreateIndex
CREATE UNIQUE INDEX "OfertaAcademica_unidadId_sedeId_cursoId_key" ON "OfertaAcademica"("unidadId", "sedeId", "cursoId");

-- CreateIndex
CREATE INDEX "ConstanciaEmitida_docenteId_corte_idx" ON "ConstanciaEmitida"("docenteId", "corte");

-- CreateIndex
CREATE INDEX "periodos_designacion_ofertaId_idx" ON "periodos_designacion"("ofertaId");

-- AddForeignKey
ALTER TABLE "periodos_designacion" ADD CONSTRAINT "periodos_designacion_ofertaId_fkey" FOREIGN KEY ("ofertaId") REFERENCES "OfertaAcademica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "periodos_designacion" ADD CONSTRAINT "periodos_designacion_designacion_id_fkey" FOREIGN KEY ("designacion_id") REFERENCES "designaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevisionPeriodo" ADD CONSTRAINT "RevisionPeriodo_periodoId_fkey" FOREIGN KEY ("periodoId") REFERENCES "periodos_designacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReglaCarga" ADD CONSTRAINT "ReglaCarga_institucionId_fkey" FOREIGN KEY ("institucionId") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExcepcionCarga" ADD CONSTRAINT "ExcepcionCarga_docenteId_fkey" FOREIGN KEY ("docenteId") REFERENCES "docentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExcepcionCarga" ADD CONSTRAINT "ExcepcionCarga_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanEstudio" ADD CONSTRAINT "PlanEstudio_carreraId_fkey" FOREIGN KEY ("carreraId") REFERENCES "carreras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanUnidadCurricular" ADD CONSTRAINT "PlanUnidadCurricular_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlanEstudio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanUnidadCurricular" ADD CONSTRAINT "PlanUnidadCurricular_espacioId_fkey" FOREIGN KEY ("espacioId") REFERENCES "espacios_curriculares"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfertaAcademica" ADD CONSTRAINT "OfertaAcademica_unidadId_fkey" FOREIGN KEY ("unidadId") REFERENCES "PlanUnidadCurricular"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfertaAcademica" ADD CONSTRAINT "OfertaAcademica_sedeId_fkey" FOREIGN KEY ("sedeId") REFERENCES "sedes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfertaAcademica" ADD CONSTRAINT "OfertaAcademica_cursoId_fkey" FOREIGN KEY ("cursoId") REFERENCES "cursos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConstanciaEmitida" ADD CONSTRAINT "ConstanciaEmitida_docenteId_fkey" FOREIGN KEY ("docenteId") REFERENCES "docentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConstanciaEmitida" ADD CONSTRAINT "ConstanciaEmitida_emisorId_fkey" FOREIGN KEY ("emisorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- La proyección heredada solo aporta evidencia para un único intervalo coincidente.
CREATE VIEW conciliacion_laboral AS
SELECT d.id, problema
FROM designaciones d JOIN docentes t ON t.id=d.docente_id
JOIN cargos c ON c.id=d.cargo_id
LEFT JOIN cursos u ON u.id=d.curso_id
LEFT JOIN espacios_curriculares e ON e.id=d.espacio_curricular_id
LEFT JOIN sedes s ON s.id=d.sede_id
LEFT JOIN LATERAL (
 SELECT count(*) n,min(alta) inicio, (array_agg(baja ORDER BY alta DESC))[1] fin,
 bool_or(baja<alta) invalido, bool_or(revista IS NULL OR (c.tipo='HORAS_CATEDRA' AND horas IS NULL)) incompleto
 FROM periodos_designacion WHERE designacion_id=d.id
) p ON true
CROSS JOIN LATERAL (VALUES
 ('sin_periodos',p.n=0),
 ('fechas',d.fecha_hasta<d.fecha_desde OR p.invalido OR (p.n>0 AND (p.inicio<>d.fecha_desde OR p.fin IS DISTINCT FROM d.fecha_hasta))),
 ('abierto_inactivo',NOT d.activa AND d.fecha_hasta IS NULL),
 ('horas',c.tipo='HORAS_CATEDRA' AND coalesce(d.horas_catedra,0)<=0),
 ('atributos_sin_confirmar',p.incompleto),
 ('institucion',t.institucion_id<>c.institucion_id OR t.institucion_id<>e.institucion_id OR t.institucion_id<>u.institucion_id OR t.institucion_id<>s.institucion_id),
 ('solapamiento',EXISTS(SELECT FROM periodos_designacion a JOIN periodos_designacion b ON a.designacion_id=b.designacion_id AND a.id<b.id
 WHERE a.designacion_id=d.id AND (a.baja IS NULL OR a.baja>=b.alta) AND (b.baja IS NULL OR b.baja>=a.alta)))
) errores(problema,hay) WHERE hay;

CREATE FUNCTION completar_vigencias() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO periodos_designacion(id,designacion_id,alta,baja,disp_alta,origen)
 SELECT gen_random_uuid()::text,d.id,d.fecha_desde,d.fecha_hasta,coalesce(d.instrumento_numero,d.resolucion),'proyeccion_legacy'
 FROM designaciones d WHERE NOT EXISTS (SELECT FROM periodos_designacion WHERE designacion_id=d.id)
 AND NOT EXISTS (SELECT FROM conciliacion_laboral WHERE id=d.id AND problema<>'sin_periodos');
 -- Solo se conocen los valores al corte de migración. No certifican hechos anteriores.
 UPDATE periodos_designacion p SET revista=d.situacion_revista,
 horas=CASE WHEN c.tipo='HORAS_CATEDRA' THEN d.horas_catedra END,
 contexto=jsonb_build_object('fuente','legacy','corte',CURRENT_DATE)
 FROM designaciones d JOIN cargos c ON c.id=d.cargo_id
 WHERE d.id=p.designacion_id AND p.alta=d.fecha_desde AND p.baja IS NOT DISTINCT FROM d.fecha_hasta
 AND p.baja IS NULL AND p.revista IS NULL AND p.horas IS NULL AND p.contexto IS NULL
 AND NOT EXISTS(SELECT FROM periodos_designacion otro WHERE otro.designacion_id=d.id AND otro.id<>p.id)
 AND NOT EXISTS(SELECT FROM conciliacion_laboral WHERE id=d.id AND problema<>'atributos_sin_confirmar');
END $$;
SELECT completar_vigencias();

