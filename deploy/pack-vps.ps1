param(
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$DeployDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $DeployDir
$WebDir = Join-Path $RepoRoot "web"
$DistDir = Join-Path $WebDir "dist"
$ServerDir = Join-Path $WebDir "server"
$ServerDataDir = Join-Path $WebDir "server_data"
$OutDir = Join-Path $DeployDir "out"
$OutArchive = Join-Path $OutDir "olympchem-vps.tar.gz"

function Write-UnixText([string]$SourcePath, [string]$DestPath) {
  $raw = [System.IO.File]::ReadAllText($SourcePath, [System.Text.Encoding]::UTF8)
  $lf = $raw -replace "`r`n", "`n"
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($DestPath, $lf, $utf8NoBom)
}

if (-not $SkipBuild) {
  Write-Host "1/4. Сборка тонкого клиента (web/dist)..." -ForegroundColor Cyan
  Push-Location $WebDir
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Ошибка npm run build" }
  } finally {
    Pop-Location
  }
}

if (-not (Test-Path (Join-Path $DistDir "index.html"))) {
  throw "Не найден $DistDir\index.html"
}
if (Test-Path (Join-Path $DistDir "data\real_problems.json")) {
  throw "ОШИБКА БЕЗОПАСНОСТИ: real_problems.json обнаружен внутри dist/!"
}
if (Test-Path (Join-Path $DistDir "real_media")) {
  throw "ОШИБКА БЕЗОПАСНОСТИ: real_media обнаружена внутри dist/!"
}
if (-not (Test-Path (Join-Path $ServerDataDir "curriculum.json"))) {
  throw "Не найден $ServerDataDir\curriculum.json"
}

Write-Host "2/4. Подготовка файлов для VPS..." -ForegroundColor Cyan
$StageDir = Join-Path ([System.IO.Path]::GetTempPath()) ("olympchem-stage-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

try {
  Copy-Item -Recurse -Force $DistDir (Join-Path $StageDir "dist")
  Copy-Item -Recurse -Force $ServerDir (Join-Path $StageDir "server")
  Copy-Item -Recurse -Force $ServerDataDir (Join-Path $StageDir "server_data")

  # Минимальный package.json для ESM на Node.js
  $pkgJson = @'
{
  "name": "olympchem-vps-server",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node server/index.mjs"
  }
}
'@
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText((Join-Path $StageDir "package.json"), ($pkgJson -replace "`r`n", "`n"), $utf8NoBom)

  Write-UnixText (Join-Path $DeployDir "setup-vps.sh") (Join-Path $StageDir "setup-vps.sh")
  Write-UnixText (Join-Path $DeployDir "olympchem.service") (Join-Path $StageDir "olympchem.service")
  Write-UnixText (Join-Path $DeployDir "Caddyfile.template") (Join-Path $StageDir "Caddyfile.template")

  Write-Host "3/4. Упаковка архива olympchem-vps.tar.gz..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
  if (Test-Path $OutArchive) { Remove-Item -Force $OutArchive }

  tar -czf $OutArchive -C $StageDir .
  if ($LASTEXITCODE -ne 0) { throw "Ошибка упаковки tar" }

  $sizeMb = [math]::Round((Get-Item $OutArchive).Length / 1MB, 2)
  Write-Host "4/4. Готово! Архив: $OutArchive ($sizeMb MB)" -ForegroundColor Green
  Write-Host ""
  Write-Host "Следующий шаг — скопировать архив на VPS (подставь свой IP):" -ForegroundColor Yellow
  Write-Host "  scp `"$OutArchive`" root@IP_ТВОЕГО_VPS:/root/"
  Write-Host ""
  Write-Host "И на самом VPS выполнить:" -ForegroundColor Yellow
  Write-Host "  mkdir -p ~/olympchem-upload && tar -xzf ~/olympchem-vps.tar.gz -C ~/olympchem-upload && cd ~/olympchem-upload && bash setup-vps.sh ТВОЙ_ДОМЕН.ru"
} finally {
  if (Test-Path $StageDir) {
    Remove-Item -Recurse -Force $StageDir
  }
}
