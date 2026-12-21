-- CreateEnum
CREATE TYPE "EstadoEjecucionTarea" AS ENUM ('EJECUTANDO', 'EXITOSA', 'FALLIDA');

-- CreateTable
CREATE TABLE "ejecuciones_tarea" (
    "id" UUID NOT NULL,
    "tarea" VARCHAR(60) NOT NULL,
    "ventana" VARCHAR(10) NOT NULL,
    "estado" "EstadoEjecucionTarea" NOT NULL,
    "dueno" VARCHAR(120) NOT NULL,
    "intentos" INTEGER NOT NULL DEFAULT 1,
    "lease_hasta" TIMESTAMP(3) NOT NULL,
    "iniciada_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalizada_en" TIMESTAMP(3),
    "duracion_ms" INTEGER,
    "resultado" JSONB,
    "error" VARCHAR(500),
    "origen" VARCHAR(20) NOT NULL DEFAULT 'interno',

    CONSTRAINT "ejecuciones_tarea_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ejecuciones_tarea_tarea_estado_finalizada_en_idx" ON "ejecuciones_tarea"("tarea", "estado", "finalizada_en");

-- CreateIndex
CREATE UNIQUE INDEX "ejecuciones_tarea_tarea_ventana_key" ON "ejecuciones_tarea"("tarea", "ventana");

