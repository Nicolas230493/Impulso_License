#!/usr/bin/env bash
# Desde el directorio privado del laboratorio. Solo restaura en una base recién creada.
set -euo pipefail
origen="${1:?Número de la base del laboratorio}"
destino="${2:?Número de base nueva}"
script="$(realpath "$(dirname "$0")")/laboratorio001b.py"
operar() { python3 -B "$script" "$@"; }
resumen() {
  operar sql "$1" <<'SQL'
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY id)) FROM "Incidencia" t;
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY id)) FROM "CambioIncidencia" t;
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY id)) FROM "RevisionPeriodo" t;
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY id)) FROM periodos_designacion t;
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY "solicitudId")) FROM "CoberturaAprobada" t;
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY id)) FROM "ConstanciaEmitida" t;
SELECT count(*),md5(string_agg(to_jsonb(t)::text,',' ORDER BY id)) FROM importaciones_items t;
SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal;
DO $$ BEGIN
 IF EXISTS(SELECT FROM conflictos_vinculo) OR EXISTS(SELECT FROM pg_constraint WHERE contype='f' AND NOT convalidated)
 THEN RAISE EXCEPTION 'Integridad pendiente'; END IF;
END $$;
SQL
}
previo=$(resumen "$origen")
operar backup "$origen"
operar nueva "$destino"
operar restaurar "$destino"
posterior=$(resumen "$destino")
[[ -n "$previo" && "$previo" == "$posterior" ]]
echo 'Restauración verificada. Conteos de incidencias, cambios, revisiones, períodos, decisiones, constancias, filas y triggers'
cut -d '|' -f 1 <<< "$posterior"
