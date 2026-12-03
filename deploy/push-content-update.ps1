param(
  [Parameter(Mandatory = $true)]
  [string]$VpsHost,
  [string]$RemoteDir = "/opt/olympchem",
  [string]$AdminKey = "KELIF-ROOT-2026-CHEM9",
  [string]$SiteUrl = "",
  [switch]$Repack,
  [switch]$WithRealProblems,
  [switch]$WithMedia
)

$ErrorActionPreference = "Stop"

$DeployDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $DeployDir
$WebDir = Join-Path $RepoRoot "web"
$ServerDataDir = Join-Path $WebDir "server_data"

if ($Repack) {
  Write-Host "Пересборка curriculum.json из модулей..." -ForegroundColor Cyan
  Push-Location $WebDir
  try {
    node scripts/validate_and_pack.mjs
    if ($LASTEXITCODE -ne 0) { throw "Ошибка validate_and_pack.mjs" }
  } finally {
    Pop-Location
  }
}

$CurrFile = Join-Path $ServerDataDir "curriculum.json"
if (-not (Test-Path $CurrFile)) {
  throw "Не найден файл $CurrFile"
}

Write-Host "Загрузка curriculum.json на $VpsHost..." -ForegroundColor Cyan
scp $CurrFile "${VpsHost}:${RemoteDir}/server_data/curriculum.json"
if ($LASTEXITCODE -ne 0) { throw "Ошибка scp curriculum.json" }

if ($WithRealProblems) {
  $RealFile = Join-Path $ServerDataDir "real_problems.json"
  Write-Host "Загрузка real_problems.json на $VpsHost..." -ForegroundColor Cyan
  scp $RealFile "${VpsHost}:${RemoteDir}/server_data/real_problems.json"
  if ($LASTEXITCODE -ne 0) { throw "Ошибка scp real_problems.json" }
}

if ($WithMedia) {
  $MediaDir = Join-Path $ServerDataDir "real_media"
  Write-Host "Загрузка папки real_media на $VpsHost (может занять пару минут)..." -ForegroundColor Cyan
  scp -r $MediaDir "${VpsHost}:${RemoteDir}/server_data/"
  if ($LASTEXITCODE -ne 0) { throw "Ошибка scp real_media" }
}

Write-Host "Обновление кэша сервера без перезагрузки..." -ForegroundColor Cyan
if ($SiteUrl) {
  $url = $SiteUrl.TrimEnd("/") + "/api/admin/reload"
  $resp = Invoke-RestMethod -Uri $url -Method Post -Headers @{ "x-access-key" = $AdminKey }
  Write-Host ("Сервер обновлён: v:" + $resp.curriculumVersion + ", модулей: " + $resp.lessonsCount) -ForegroundColor Green
} else {
  ssh $VpsHost "curl -fsS -X POST -H 'x-access-key: $AdminKey' http://127.0.0.1:3000/api/admin/reload && echo ''"
  if ($LASTEXITCODE -ne 0) { throw "Не удалось вызвать /api/admin/reload по SSH" }
  Write-Host "Готово! У пользователей контент обновится сам в течение ~35 сек." -ForegroundColor Green
}
