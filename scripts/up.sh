#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --wait

cat <<'MSG'

Catraca no ar.

  Produto:  http://localhost:3000
  Saúde:    http://localhost:3000/health

Contas da seed:
  Organizador A  organizador.a@catraca.dev  senha catraca-a
  Organizador B  organizador.b@catraca.dev  senha catraca-b
  Participante   participante@catraca.dev   senha catraca-p

Chave de parceiro (cabeçalho X-Api-Key): catraca-parceiro-local

Para derrubar: ./scripts/down.sh
MSG
