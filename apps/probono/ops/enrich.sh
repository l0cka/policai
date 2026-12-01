#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

exec 9>/tmp/probono-enrich.lock
if ! flock -n 9; then
  echo "[enrich] another pass holds the lock, skipping $(date -Is)"
  exit 0
fi

echo "[enrich] starting $(date -Is)"

PROBONO_DOCKER_BIN="${PROBONO_DOCKER_BIN:-docker}"
PROBONO_NODE_BIN="${PROBONO_NODE_BIN:-node}"
export PROBONO_DOCKER_BIN

items_json="$("$PROBONO_DOCKER_BIN" compose --profile worker run --rm worker src/list-unenriched.ts)"
if [[ "$items_json" == "[]" ]]; then
  echo "[enrich] no items awaiting enrichment $(date -Is)"
  exit 0
fi

printf '%s' "$items_json" | "$PROBONO_NODE_BIN" ops/enrich-ollama.mjs

echo "[enrich] done $(date -Is)"
