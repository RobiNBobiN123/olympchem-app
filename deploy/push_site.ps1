﻿﻿$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$repoDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoDir

Write-Host ""
Write-Host "=== Отправка изменений в GitHub и авто-обновление VPS ===" -ForegroundColor Cyan
Write-Host "Папка: $repoDir"
Write-Host ""

git push origin main
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "[ОШИБКА] Не удалось выполнить git push origin main." -ForegroundColor Red
    Read-Host "Нажмите Enter для выхода"
    exit 1
}

Write-Host ""
Write-Host "[ГОТОВО] Код отправлен в GitHub!" -ForegroundColor Green
Write-Host "Через 1-2 минуты GitHub Actions сам обновит VPS и перезапустит сервер." -ForegroundColor Green
Write-Host "Статус: https://github.com/RobiNBobiN123/olympchem-app/actions"
Write-Host ""
Read-Host "Нажмите Enter для закрытия"
