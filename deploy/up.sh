#!/bin/bash
set -e
cd /root/olympchem-app
git pull origin main
cd /root/olympchem-app/web
npm run build
rm -rf /opt/olympchem/dist
mkdir -p /opt/olympchem/dist
cp -r dist/. /opt/olympchem/dist/
cp -r server/. /opt/olympchem/server/
systemctl restart olympchem
echo "=== DEPLOY OK ==="
systemctl is-active olympchem
