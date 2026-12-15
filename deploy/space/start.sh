#!/usr/bin/env bash
# Start HydraDB, wait for its Bolt port, then serve the Clew API on :7860.
set -euo pipefail
cd /app/api
scripts/hydradb.sh > /tmp/hydradb.log 2>&1 &
for _ in $(seq 1 60); do
  (echo > /dev/tcp/127.0.0.1/7687) 2>/dev/null && break
  sleep 1
done
if ! (echo > /dev/tcp/127.0.0.1/7687) 2>/dev/null; then
  echo "HydraDB did not start:" >&2
  tail -50 /tmp/hydradb.log >&2
  exit 1
fi
exec uvicorn clew.api:app --host 0.0.0.0 --port "${PORT:-7860}" --proxy-headers --forwarded-allow-ips '*'
