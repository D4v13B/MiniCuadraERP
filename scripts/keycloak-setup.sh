#!/usr/bin/env bash
# Crea en el Keycloak de desarrollo los usuarios demo (mismos emails que el seed de CuadraERP).
# La contraseña sale de KEYCLOAK_DEMO_PASSWORD en .env (generada por pnpm setup:env); no se versiona.
set -euo pipefail
cd "$(dirname "$0")/.."
# Lee solo las variables necesarias (no ejecuta .env como script)
getvar() { grep -E "^$1=" .env | head -1 | cut -d= -f2-; }
KEYCLOAK_ADMIN_PASSWORD="$(getvar KEYCLOAK_ADMIN_PASSWORD)"; : "${KEYCLOAK_ADMIN_PASSWORD:?Ejecute pnpm setup:env}"
KEYCLOAK_DEMO_PASSWORD="$(getvar KEYCLOAK_DEMO_PASSWORD)"; : "${KEYCLOAK_DEMO_PASSWORD:?Ejecute pnpm setup:env}"
KC="docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh"
$KC config credentials --server http://localhost:8081 --realm master --user admin --password "$KEYCLOAK_ADMIN_PASSWORD" >/dev/null
for email in admin@demo.pa contador@demo.pa vendedor@demo.pa; do
  if [ -z "$($KC get users -r cuadra -q email="$email" --fields id --format csv --noquotes)" ]; then
    $KC create users -r cuadra -s username="$email" -s email="$email" -s emailVerified=true -s enabled=true -s firstName="${email%%@*}" -s lastName=Demo >/dev/null
  fi
  $KC set-password -r cuadra --username "$email" --new-password "$KEYCLOAK_DEMO_PASSWORD" >/dev/null
  echo "✓ $email"
done
echo "Usuarios SSO listos. Contraseña: la variable KEYCLOAK_DEMO_PASSWORD de .env"
