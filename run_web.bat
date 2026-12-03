@echo off
chcp 65001 >nul
echo Starting OlimpChem mobile web app on http://localhost:5173 ...
cd /d "%~dp0web"
npx vite --host --port 5173
