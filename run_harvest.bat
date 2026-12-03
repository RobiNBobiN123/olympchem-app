@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
echo === Запуск сбора и разбора олимпиад по химии (ВсОШ 2017-2026 + Всесиб/МОШ ЗЭ) ===
echo Примерное время полного прогона: 3-5 минут.
python -m chem_db.pipeline %*
echo.
pause
