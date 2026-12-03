#!/usr/bin/env bash
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Запусти скрипт от root: sudo bash setup-vps.sh [domain]"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="/opt/olympchem"
DOMAIN="${1:-}"

if [ -z "$DOMAIN" ] && [ -t 0 ]; then
  read -r -p "Домен для автоматического HTTPS (например chem.example.ru, или Enter для запуска по IP :80): " DOMAIN
fi
DOMAIN="$(echo "$DOMAIN" | xargs)"

echo "=== 1/6. Обновление пакетов и установка базовых утилит ==="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg apt-transport-https ufw openssl

echo "=== 2/6. Проверка Node.js 22 LTS ==="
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

echo "=== 3/6. Проверка Caddy (автоматический HTTPS Let's Encrypt) ==="
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y debian-keyring debian-archive-keyring
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo "=== 4/6. Копирование файлов приложения в $APP_DIR (ключи учеников сохраняются) ==="
mkdir -p "$APP_DIR/data_store" "$APP_DIR/server" "$APP_DIR/server_data" "$APP_DIR/dist"

rm -rf "$APP_DIR/dist" "$APP_DIR/server"
cp -r "$SCRIPT_DIR/dist" "$APP_DIR/dist"
cp -r "$SCRIPT_DIR/server" "$APP_DIR/server"
cp -r "$SCRIPT_DIR/server_data/"* "$APP_DIR/server_data/"
cp "$SCRIPT_DIR/package.json" "$APP_DIR/package.json"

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
  echo "Создан файл $APP_DIR/.env со случайным MEDIA_SECRET."
else
  echo "Найден существующий $APP_DIR/.env — оставляем без изменений."
fi

echo "=== 5/6. Настройка systemd и Caddy ==="
cp "$SCRIPT_DIR/olympchem.service" /etc/systemd/system/olympchem.service
systemctl daemon-reload
systemctl enable olympchem
systemctl restart olympchem

SITE_ADDR="${DOMAIN:-:80}"
sed "s|__SITE_ADDRESS__|$SITE_ADDR|g" "$SCRIPT_DIR/Caddyfile.template" > /etc/caddy/Caddyfile
systemctl enable caddy
systemctl restart caddy

echo "=== 6/6. Настройка фаервола (UFW: 22, 80, 443) ==="
ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true
if ufw status | grep -q "Status: inactive"; then
  ufw --force enable >/dev/null 2>&1 || true
fi

sleep 2
echo ""
echo "Проверка здоровья сервера:"
curl -fsS http://127.0.0.1:3000/api/health && echo ""
echo ""
echo "ГОТОВО! Приложение запущено."
if [ -n "$DOMAIN" ]; then
  echo "Открой сайт: https://$DOMAIN"
else
  PUBLIC_IP="$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
  echo "Открой сайт по IP: http://$PUBLIC_IP"
  echo "(Позже привяжи домен и пропиши его в /etc/caddy/Caddyfile вместо :80 для HTTPS)"
fi
echo "Ключ первоадмина: KELIF-ROOT-2026-CHEM9"
