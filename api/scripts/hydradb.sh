#!/usr/bin/env bash
# Run a single local HydraDB node for Clew: Bolt on 7687, HTTP on 8443.
# HYDRADB_BIN points at a graph-node binary (built from github.com/hydra-db/hydradb, or taken from its image).
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
bin="${HYDRADB_BIN:-graph-node}"
data="${HYDRADB_DATA:-$here/data/hydradb}"
mkdir -p "$data/objects" "$data/cache"
token_file="$data/token"
[ -f "$token_file" ] || printf '%s' "${CLEW_HYDRADB_TOKEN:-local-development-token-32-bytes}" > "$token_file"

export CLOUD_PROVIDER=local LOCAL_PATH="$data/objects" \
  GRAPH_NAMESPACE=default GRAPH_ID=default GRAPH_CELL_ID=cell-0 GRAPH_CELLS=cell-0 GRAPH_NODE_ID=node-0 \
  GRAPH_BOLT_NODE_ADDRESSES=node-0=127.0.0.1:7687 GRAPH_ADVERTISED_BOLT_ADDR=127.0.0.1:7687 \
  GRAPH_DATA_CACHE_DIR="$data/cache" GRAPH_AUTH_TOKEN_FILE="$token_file" GRAPH_ALLOW_PLAINTEXT=true \
  RUST_MIN_STACK=33554432 GRAPH_USAGE_REPORT_ENABLED="${GRAPH_USAGE_REPORT_ENABLED:-false}"
exec "$bin"
