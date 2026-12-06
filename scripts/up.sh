#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="${CATRACA_PROJECT:-catraca}"
export CATRACA_PORT="${CATRACA_PORT:-3000}"

docker compose -p "$PROJECT" up -d --build --wait

cat <<MSG

Catraca no ar.

  Produto:  http://localhost:${CATRACA_PORT}
  Saúde:    http://localhost:${CATRACA_PORT}/health

Contas da seed:
  Organizador A  organizador.a@catraca.dev  senha catraca-a
  Organizador B  organizador.b@catraca.dev  senha catraca-b
  Participante   participante@catraca.dev   senha catraca-p

Chave de parceiro (cabeçalho X-Api-Key): catraca-parceiro-local

Para derrubar: ./scripts/down.sh
MSG
