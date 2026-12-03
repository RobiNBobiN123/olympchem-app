@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
echo === Нейросетевая разметка олимпиадных задач по химии (Gemini Flash) ===
echo Примерное время: ~2-3 минуты на полную базу (уже размеченные задачи пропускаются).
python -m chem_db.enricher %*
echo.
pause
