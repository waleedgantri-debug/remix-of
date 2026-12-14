#!/usr/bin/env bash
# Builds the desktop app, serves it with Node and runs the browser checks against a fresh local database.
# Usage (project root): bash desktop/scripts/check-local.sh [--skip-build]
set -u
WORK="${DESKTOP_WORK:-/tmp/mutaaliq-desktop-check}"
STAGE="$WORK/stage"
mkdir -p "$WORK"
if [ "${1:-}" != "--skip-build" ] || [ ! -f "$STAGE/dist/server/index.mjs" ]; then
  DESKTOP_STAGE="$STAGE" node desktop/scripts/build.mjs > "$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; exit 1; }
else
  cp -r desktop/backend desktop/app-server.mjs desktop/license.mjs desktop/onboarding.mjs desktop/schema desktop/main.cjs "$STAGE/"
fi
rm -rf "$WORK/data"
node desktop/scripts/serve-local.mjs "$STAGE" "$WORK/data" > "$WORK/serve.log" 2>&1 &
SERVER=$!
for _ in $(seq 1 60); do grep -q "ready" "$WORK/serve.log" && break; sleep 1; done
cat "$WORK/serve.log"
SK=$(python3 -c "import json;print(json.load(open('$WORK/data/secrets.json'))['serviceKey'])")
curl -s -o /dev/null -w "seed product: %{http_code}\n" -X POST "http://127.0.0.1:47821/rest/v1/products" -H "apikey: $SK" \
  -H "Content-Type: application/json" -d '{"name":"سجاد عادي","pricing_mode":"per_sqm","unit_price":5,"sort_order":1}'
STATUS=0
for t in desktop/tests/*.py; do
  echo "== $t"
  TEST_LOG="$WORK/$(basename "$t").log"
  SHOTS="$WORK/shots" python3 "$t" > "$TEST_LOG" 2>&1 || STATUS=1
  grep -v "^Skipping host" "$TEST_LOG" || true
done
echo "== restart keeps data"
kill $SERVER 2>/dev/null; wait $SERVER 2>/dev/null
node desktop/scripts/serve-local.mjs "$STAGE" "$WORK/data" > "$WORK/serve2.log" 2>&1 &
SERVER=$!
for _ in $(seq 1 60); do grep -q "ready" "$WORK/serve2.log" && break; sleep 1; done
curl -s "http://127.0.0.1:47821/rest/v1/invoices?select=invoice_number,status" -H "apikey: $SK"; echo
ls "$WORK/data/backups" | tail -3
echo "== server log"
tail -30 "$WORK/serve.log"
kill $SERVER 2>/dev/null
wait $SERVER 2>/dev/null
exit $STATUS
