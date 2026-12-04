-- CreateEnum
CREATE TYPE "Sexo" AS ENUM ('F', 'M');

-- CreateEnum
CREATE TYPE "SerieDisposicion" AS ENUM ('LICENCIAS', 'JUSTIFICADAS');

-- CreateEnum
CREATE TYPE "TipoImportacion" AS ENUM ('PLANILLA_MENSUAL', 'CONSTANCIA_SERVICIOS');

-- CreateEnum
CREATE TYPE "EstadoLoteImportacion" AS ENUM ('ANALIZADO', 'APLICADO', 'DESCARTADO');

-- CreateEnum
CREATE TYPE "EstadoItemImportacion" AS ENUM ('NUEVO', 'EXISTENTE', 'CONFLICTO', 'APLICADO', 'DESCARTADO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EstadoAsistencia" ADD VALUE 'RETIRO';
ALTER TYPE "EstadoAsistencia" ADD VALUE 'PARO';

-- AlterEnum
ALTER TYPE "TipoInstrumento" ADD VALUE 'ACTO';

-- AlterTable
ALTER TABLE "cargos" ADD COLUMN     "codigo_oficial" TEXT;

-- AlterTable
ALTER TABLE "designaciones" ADD COLUMN     "instrumento_numero" TEXT,
ADD COLUMN     "sede_id" TEXT;

-- AlterTable
ALTER TABLE "docentes" ADD COLUMN     "apellido_soltera" TEXT,
ADD COLUMN     "sexo" "Sexo";

-- AlterTable
ALTER TABLE "espacios_curriculares" ADD COLUMN     "anio_carrera" INTEGER,
ADD COLUMN     "carrera_id" TEXT,
ADD COLUMN     "division" TEXT;

-- AlterTable
ALTER TABLE "instituciones" ADD COLUMN     "cuof" TEXT,
ADD COLUMN     "localidad" TEXT,
ADD COLUMN     "nivel" TEXT,
ADD COLUMN     "nombre_autoridad" TEXT,
ADD COLUMN     "nombre_vice" TEXT,
ADD COLUMN     "region" TEXT,
ADD COLUMN     "titulo_autoridad" TEXT NOT NULL DEFAULT 'Director/a',
ADD COLUMN     "titulo_vice" TEXT;

-- AlterTable
ALTER TABLE "instrumentos_legales" ADD COLUMN     "anio" INTEGER,
ADD COLUMN     "correlativo" INTEGER,
ADD COLUMN     "serie" "SerieDisposicion";

-- AlterTable
ALTER TABLE "solicitudes_licencias" ADD COLUMN     "continua" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tramo" INTEGER;

-- CreateTable
CREATE TABLE "sedes" (
    "id" TEXT NOT NULL,
    "institucion_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "localidad" TEXT,
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "activa" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sedes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carreras" (
    "id" TEXT NOT NULL,
    "institucion_id" TEXT NOT NULL,
    "sigla" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "sede_id" TEXT,
    "activa" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "carreras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "periodos_designacion" (
    "id" TEXT NOT NULL,
    "designacion_id" TEXT NOT NULL,
    "alta" DATE NOT NULL,
    "baja" DATE,
    "disp_alta" TEXT,
    "disp_baja" TEXT,
    "motivo_baja" TEXT,
    "hasta_primera_obligacion" BOOLEAN NOT NULL DEFAULT false,
    "origen" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "periodos_designacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconocimientos_medicos" (
    "id" TEXT NOT NULL,
    "institucion_id" TEXT NOT NULL,
    "solicitud_id" TEXT NOT NULL,
    "instrumento_id" TEXT NOT NULL,
    "numero_sr01" TEXT NOT NULL,
    "fecha_solicitud" DATE,
    "fecha_reconocimiento" DATE NOT NULL,
    "tipo_licencia" TEXT,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "dias_corridos" INTEGER NOT NULL,
    "auditor" TEXT,
    "familiar_cifrado" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconocimientos_medicos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendario_escolar" (
    "institucion_id" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes" INTEGER NOT NULL,
    "dias_clase" INTEGER NOT NULL,
    "dias_otras_obligaciones" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "calendario_escolar_pkey" PRIMARY KEY ("institucion_id","anio","mes")
);

-- CreateTable
CREATE TABLE "actas_inasistencia" (
    "id" TEXT NOT NULL,
    "institucion_id" TEXT NOT NULL,
    "docente_id" TEXT NOT NULL,
    "asistencia_ids" TEXT[],
    "fechas" DATE[],
    "generada_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviada_en" TIMESTAMP(3),
    "enviada_a" TEXT,
    "enviada_por_id" TEXT,

    CONSTRAINT "actas_inasistencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "importaciones_lotes" (
    "id" TEXT NOT NULL,
    "institucion_id" TEXT NOT NULL,
    "tipo" "TipoImportacion" NOT NULL,
    "archivo_nombre" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "estado" "EstadoLoteImportacion" NOT NULL DEFAULT 'ANALIZADO',
    "resumen" JSONB NOT NULL,
    "creado_por_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aplicado_en" TIMESTAMP(3),

    CONSTRAINT "importaciones_lotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "importaciones_items" (
    "id" TEXT NOT NULL,
    "lote_id" TEXT NOT NULL,
    "fila" INTEGER NOT NULL,
    "dni" TEXT,
    "datos" JSONB NOT NULL,
    "estado" "EstadoItemImportacion" NOT NULL,
    "problemas" TEXT[],
    "entidad_id" TEXT,

    CONSTRAINT "importaciones_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sedes_institucion_id_nombre_key" ON "sedes"("institucion_id", "nombre");

-- CreateIndex
CREATE UNIQUE INDEX "carreras_institucion_id_sigla_key" ON "carreras"("institucion_id", "sigla");

-- CreateIndex
CREATE INDEX "periodos_designacion_designacion_id_alta_idx" ON "periodos_designacion"("designacion_id", "alta");

-- CreateIndex
CREATE UNIQUE INDEX "reconocimientos_medicos_instrumento_id_key" ON "reconocimientos_medicos"("instrumento_id");

-- CreateIndex
CREATE INDEX "reconocimientos_medicos_solicitud_id_idx" ON "reconocimientos_medicos"("solicitud_id");

-- CreateIndex
CREATE UNIQUE INDEX "reconocimientos_medicos_institucion_id_numero_sr01_key" ON "reconocimientos_medicos"("institucion_id", "numero_sr01");

-- CreateIndex
CREATE INDEX "actas_inasistencia_institucion_id_generada_en_idx" ON "actas_inasistencia"("institucion_id", "generada_en");

-- CreateIndex
CREATE INDEX "importaciones_lotes_institucion_id_created_at_idx" ON "importaciones_lotes"("institucion_id", "created_at");

-- CreateIndex
CREATE INDEX "importaciones_items_lote_id_estado_idx" ON "importaciones_items"("lote_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "instrumentos_legales_institucion_id_serie_anio_correlativo_key" ON "instrumentos_legales"("institucion_id", "serie", "anio", "correlativo");

-- AddForeignKey
ALTER TABLE "espacios_curriculares" ADD CONSTRAINT "espacios_curriculares_carrera_id_fkey" FOREIGN KEY ("carrera_id") REFERENCES "carreras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "designaciones" ADD CONSTRAINT "designaciones_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sedes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sedes" ADD CONSTRAINT "sedes_institucion_id_fkey" FOREIGN KEY ("institucion_id") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carreras" ADD CONSTRAINT "carreras_institucion_id_fkey" FOREIGN KEY ("institucion_id") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carreras" ADD CONSTRAINT "carreras_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sedes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "periodos_designacion" ADD CONSTRAINT "periodos_designacion_designacion_id_fkey" FOREIGN KEY ("designacion_id") REFERENCES "designaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconocimientos_medicos" ADD CONSTRAINT "reconocimientos_medicos_institucion_id_fkey" FOREIGN KEY ("institucion_id") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconocimientos_medicos" ADD CONSTRAINT "reconocimientos_medicos_solicitud_id_fkey" FOREIGN KEY ("solicitud_id") REFERENCES "solicitudes_licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconocimientos_medicos" ADD CONSTRAINT "reconocimientos_medicos_instrumento_id_fkey" FOREIGN KEY ("instrumento_id") REFERENCES "instrumentos_legales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendario_escolar" ADD CONSTRAINT "calendario_escolar_institucion_id_fkey" FOREIGN KEY ("institucion_id") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_inasistencia" ADD CONSTRAINT "actas_inasistencia_institucion_id_fkey" FOREIGN KEY ("institucion_id") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_inasistencia" ADD CONSTRAINT "actas_inasistencia_docente_id_fkey" FOREIGN KEY ("docente_id") REFERENCES "docentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importaciones_lotes" ADD CONSTRAINT "importaciones_lotes_institucion_id_fkey" FOREIGN KEY ("institucion_id") REFERENCES "instituciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importaciones_items" ADD CONSTRAINT "importaciones_items_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "importaciones_lotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────── Datos ───────────

-- IL-01 = agrupación 1 (salud); IL-02 = agrupaciones 2, 3 y 4. Corrige la asignación provisoria (comunes/extraordinarias).
UPDATE "motivos_licencia" SET "planilla_il" = CASE
  WHEN "agrupacion" = 1 THEN 'IL1'::"PlanillaIL"
  WHEN "agrupacion" IN (2, 3, 4) THEN 'IL2'::"PlanillaIL"
  ELSE 'NINGUNA'::"PlanillaIL" END;

-- Disposiciones existentes ("N/AAAA"): pasan a la serie LICENCIAS con el formato del libro "N/AA".
UPDATE "instrumentos_legales"
SET "serie" = 'LICENCIAS',
    "correlativo" = split_part("numero", '/', 1)::int,
    "anio" = split_part("numero", '/', 2)::int,
    "numero" = split_part("numero", '/', 1) || '/' || right(split_part("numero", '/', 2), 2)
WHERE "tipo" = 'DISPOSICION' AND "numero" ~ '^[0-9]+/[0-9]{4}$';

UPDATE "secuencias_documentos" SET "tipo" = 'DISPOSICION_LICENCIAS' WHERE "tipo" = 'DISPOSICION';

-- Las planillas de Secretaría no traen CUIL ni turno: pasan a ser opcionales.
ALTER TABLE "docentes" ALTER COLUMN "cuil" DROP NOT NULL;
ALTER TABLE "designaciones" ALTER COLUMN "turno" DROP NOT NULL;
