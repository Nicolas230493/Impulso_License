#!/usr/bin/env bash
# Solo crea bases nuevas en el contenedor efímero de prueba dedicado.
set -euo pipefail
# Ejecutar desde el directorio privado del laboratorio, con una base nueva.
lab="$(realpath "$(dirname "$0")")/laboratorio001b.py"
db="${1:?Número de base nueva}"
python3 -B "$lab" nueva "$db"
psql_test() {
  python3 -B "$lab" sql "$db"
}
migrar() { psql_test < "repo/backend/prisma/migrations/$1/migration.sql"; }
for sql in repo/backend/prisma/migrations/{202611*,20261204*}/migration.sql; do psql_test < "$sql"; done
psql_test <<'SQL'
INSERT INTO instituciones(id,nombre,codigo,tipo_gestion,updated_at) VALUES ('i','Prueba','I','PUBLICA',now());
INSERT INTO docentes(id,institucion_id,dni,legajo,nombre,apellido,fecha_ingreso,updated_at)
VALUES ('t','i','00000000','1','Prueba','Sintética','2020-01-01',now());
INSERT INTO cargos(id,institucion_id,codigo,nombre,tipo) VALUES ('c','i','A','Docencia','HORAS_CATEDRA');
INSERT INTO designaciones(id,docente_id,cargo_id,situacion_revista,horas_catedra,fecha_desde)
VALUES ('d','t','c','TITULAR',20,'2020-01-01'),('e','t','c','INTERINO',12,'2020-02-01');
INSERT INTO periodos_designacion(id,designacion_id,alta,baja)
VALUES ('p','e','2020-01-01','2020-03-31'),('q','e','2020-03-31',NULL);
SQL
migrar 20261219100000_vigencia
psql_test <<'SQL'
SELECT completar_vigencias();
DO $$ BEGIN
 IF (SELECT count(*) FROM periodos_designacion)<>3 OR
    (SELECT count(*) FROM conciliacion_laboral WHERE problema IN ('fechas','solapamiento','atributos_sin_confirmar'))<>3
 THEN RAISE EXCEPTION 'Falló detección o idempotencia'; END IF;
END $$;
SQL
if migrar 20261219110000_integridad; then echo "Se aceptaron conflictos"; exit 1; fi
# Datos confirmados exclusivamente por el fixture.
psql_test <<'SQL'
UPDATE periodos_designacion SET alta='2020-02-01',baja='2020-03-30' WHERE id='p';
UPDATE periodos_designacion SET revista='INTERINO',horas=12,origen='fixture' WHERE designacion_id='e';
SELECT completar_vigencias();
SQL
migrar 20261219110000_integridad
migrar 20261219120000_referencias_laborales
psql_test <<'SQL'
DO $$ BEGIN
 IF EXISTS(SELECT FROM conciliacion_laboral) OR (SELECT count(*) FROM periodos_designacion)<>3 OR
 (SELECT count(*) FROM periodos_designacion WHERE id IN ('p','q'))<>2 OR
 NOT EXISTS(SELECT FROM pg_constraint WHERE conname='periodos_disjuntos') OR
 NOT EXISTS(SELECT FROM pg_constraint WHERE conname='periodos_designacion_designacion_id_fkey' AND confdeltype='r')
 THEN RAISE EXCEPTION 'Falló actualización'; END IF;
END $$;
SQL
echo 'T14 T15 OK'
psql_test <<'SQL'
INSERT INTO usuarios(id,institucion_id,email,password_hash,nombre,apellido,updated_at)
VALUES ('u','i','demo@example.invalid','no-login','Prueba','Demo',now());
INSERT INTO "ConstanciaEmitida"(id,"docenteId","emisorId",corte,plantilla,datos,sha256)
VALUES ('doc','t','u','2020-04-01','v1','{"prueba":1}',repeat('a',64));
INSERT INTO importaciones_lotes(id,institucion_id,tipo,archivo_nombre,sha256,resumen,creado_por_id)
VALUES ('l','i','PLANILLA_MENSUAL','demo',repeat('b',64),'{}','u');
INSERT INTO importaciones_items(id,lote_id,fila,datos,estado,problemas)
VALUES ('item','l',1,'{}','CONFLICTO',ARRAY['fecha']);
SELECT estado,count(*) FROM importaciones_items GROUP BY estado;
SQL
psql_test < "$(dirname "$0")/preflight-001b.sql"
migrar 20261219160000_cobertura_conciliacion
migrar 20261219170000_evidencia
migrar 20261219180000_acreditar_legado
psql_test <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM periodos_designacion WHERE revision=1)<>3
 OR (SELECT count(*) FROM periodos_designacion WHERE id IN ('p','q'))<>2
 OR NOT EXISTS(SELECT FROM "ConstanciaEmitida" WHERE id='doc' AND datos='{"prueba":1}' AND sha256=repeat('a',64))
 OR NOT EXISTS(SELECT FROM importaciones_items WHERE id='item' AND estado='CONFLICTO' AND original IS NULL)
 OR EXISTS(SELECT FROM conflictos_vinculo) OR EXISTS(SELECT FROM "CoberturaAprobada")
 OR EXISTS(SELECT FROM pg_constraint WHERE contype='f' AND NOT convalidated)
 THEN RAISE EXCEPTION 'Falló conservación'; END IF;
END $$;
SELECT estado,count(*) FROM importaciones_items GROUP BY estado;
SELECT count(*) FROM periodos_designacion WHERE contexto IS NULL OR contexto->>'fuente'='legacy';
SQL
echo 'B18 B19 OK'

