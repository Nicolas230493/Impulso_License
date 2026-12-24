#!/usr/bin/env bash
# SPEC-006 · CAL-001 (H-016): E2E de CI dentro del laboratorio efímero DB-008.
# PostgreSQL 16 desechable en tmpfs, rol sin privilegios, una base nueva por suite, puerto propio y guard de destino
# (test/destino.cjs) antes de cualquier escritura. Credenciales aleatorias generadas por el laboratorio; ninguna real.
# Node 22 fijado dentro del laboratorio. Cualquier fallo (incluida una suite sin comprobaciones) termina con código ≠ 0.
# Uso (desde la raíz, con backend/frontend ya instalados con npm ci):  bash backend/test/ci-laboratorio.sh
#   SUITES="smoke seguridad006"  para elegir suites;  NAVEGADOR=1  agrega las de navegador (requiere Chrome).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
NODE_LAB="${NODE_LAB:-22.24.0}"
LAB="$(mktemp -d /tmp/lic001b.XXXXXXXX)"
lab() { (cd "$LAB" && python3 -B "$REPO/backend/test/laboratorio001b.py" "$@"); }
cerrar() { lab cerrar >/dev/null 2>&1 || true; rm -rf "$LAB"; }
trap cerrar EXIT

SUITES="${SUITES:-smoke seguridad ley647 secretaria asistencia002 cierre003 documentos004 importacion005b seguridad006 tareas007 disposiciones010}"
[ "${NAVEGADOR:-0}" = "1" ] && SUITES="$SUITES navegador002 navegador004b navegador005b"

(cd "$LAB" && npm install --no-audit --no-fund --ignore-scripts --silent "node-linux-x64@$NODE_LAB")
lab copiar "$REPO"
lab crear
lab nueva 1
lab backend 1 prisma validate
lab backend 1 prisma generate >/dev/null
lab backend 1 nest build
# Siempre: además de las suites de navegador, seguridad006 revisa que no haya secretos en frontend/dist.
lab frontend 1 vite build >/dev/null

i=1; fallas=0
for s in $SUITES; do
  i=$((i + 1))
  lab nueva "$i"
  lab backend "$i" prisma migrate deploy >/dev/null
  lab backend "$i" ts-node --transpile-only prisma/seed.ts >/dev/null
  echo "::group::E2E $s"
  if lab backend "$i" node test/ejecutar-e2e.mjs "$s"; then echo "OK $s"; else echo "FALLÓ $s"; fallas=$((fallas + 1)); fi
  echo "::endgroup::"
done
echo "Suites: $(echo $SUITES | wc -w), fallidas: $fallas"
[ "$fallas" -eq 0 ]
