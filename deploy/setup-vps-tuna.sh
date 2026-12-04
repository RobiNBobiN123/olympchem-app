#!/usr/bin/env bash
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Запусти скрипт от root: sudo bash setup-vps-tuna.sh"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_DIR="/opt/olympchem"

echo "=== 1/6. Проверка базовых пакетов и Node.js 22 LTS ==="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg openssl ufw

NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
  if [ "${NODE_MAJOR:-0}" -ge 20 ]; then
    NEED_NODE=0
  fi
fi
if [ "$NEED_NODE" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "Node: $(node -v)"

echo "=== 2/6. Сборка тонкого веб-клиента из исходников GitHub ==="
cd "$REPO_DIR/web"
npm ci
npm run build

echo "=== 3/6. Развёртывание в $APP_DIR (ключи и база сохраняются) ==="
mkdir -p "$APP_DIR/data_store" "$APP_DIR/server_data/real_media"
rm -rf "$APP_DIR/dist" "$APP_DIR/server"
cp -r "$REPO_DIR/web/dist" "$APP_DIR/dist"
cp -r "$REPO_DIR/web/server" "$APP_DIR/server"

cat > "$APP_DIR/package.json" <<'EOF'
{
  "name": "olympchem-vps-server",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node server/index.mjs"
  }
}
EOF

if [ ! -f "$APP_DIR/.env" ]; then
  MEDIA_SECRET="$(openssl rand -hex 32)"
  cat > "$APP_DIR/.env" <<EOF
PORT=3000
HOST=127.0.0.1
ROOT_ADMIN_KEY=KELIF-ROOT-2026-CHEM9
MEDIA_SECRET=$MEDIA_SECRET
CORS_ORIGINS=*
RATE_LIMIT_HOURLY=45
RATE_LIMIT_DAILY=140
EOF
  chmod 600 "$APP_DIR/.env"
fi

echo "=== 4/6. Настройка службы olympchem ==="
cp "$REPO_DIR/deploy/olympchem.service" /etc/systemd/system/olympchem.service
systemctl daemon-reload
systemctl enable olympchem
systemctl restart olympchem

sleep 2
echo "Проверка сервера:"
curl -fsS http://127.0.0.1:3000/api/health
echo ""

echo "=== 5/6. Установка российского туннеля Tuna ==="
if ! command -v tuna >/dev/null 2>&1; then
  sh -c "$(curl -sSLf https://releases.tuna.am/tuna/get.sh)"
fi

echo "=== 6/6. Настройка фаервола (UFW) ==="
ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true

echo ""
echo "ГОТОВО! Сервер OlympChem запущен на порту 3000."
echo "Остались 2 команды для запуска туннеля Tuna:"
echo "  1) tuna login --no-browser"
echo "  2) tuna service install -- tuna http 3000 --subdomain=ТВОЙ_ПОДДОМЕН"
