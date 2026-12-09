﻿﻿$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$repoDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoDir

Write-Host ""
Write-Host "=== Обновление VPS + сборка и публикация нового APK ===" -ForegroundColor Cyan
Write-Host "Папка: $repoDir"
Write-Host ""

$defaultVer = "1.1.$(Get-Date -Format 'MMddHHmm')"
$ver = Read-Host "Введите версию APK (например 1.2.0) или нажмите Enter для [$defaultVer]"
if ([string]::IsNullOrWhiteSpace($ver)) {
    $ver = $defaultVer
}
$ver = $ver.Trim() -replace '[^0-9A-Za-z._-]', '-'
$tag = "apk-v$ver"

Write-Host ""
Write-Host "1/3 Отправка ветки main (авто-деплой на VPS)..." -ForegroundColor Yellow
git push origin main
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ОШИБКА] Не удалось выполнить git push origin main." -ForegroundColor Red
    Read-Host "Нажмите Enter для выхода"
    exit 1
}

Write-Host "2/3 Создание тега $tag и запуск сборки APK..." -ForegroundColor Yellow
git tag -f $tag
git push origin -f "refs/tags/$tag"
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ОШИБКА] Не удалось отправить тег $tag." -ForegroundColor Red
    Read-Host "Нажмите Enter для выхода"
    exit 1
}

Write-Host ""
Write-Host "[ГОТОВО] Всё запущено!" -ForegroundColor Green
Write-Host "- VPS обновится через ~1-2 минуты." -ForegroundColor Green
Write-Host "- Подписанный APK v$ver соберётся и сам выложится на VPS через ~4-5 минут." -ForegroundColor Green
Write-Host "Статус: https://github.com/RobiNBobiN123/olympchem-app/actions"
Write-Host ""
Read-Host "Нажмите Enter для закрытия"
