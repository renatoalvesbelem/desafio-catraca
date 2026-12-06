#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose -p "${CATRACA_PROJECT:-catraca}" down --remove-orphans
