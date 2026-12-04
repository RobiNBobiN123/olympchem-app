param(
  [Parameter(Mandatory = $true)]
  [string]$SiteUrl,
  [string]$AdminKey = "KELIF-ROOT-2026-CHEM9",
  [switch]$Repack,
  [switch]$SkipRealProblems,
  [switch]$SkipMedia,
  [int]$BatchSize = 10
)

$ErrorActionPreference = "Stop"

$DeployDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $DeployDir
$WebDir = Join-Path $RepoRoot "web"
$ServerDataDir = Join-Path $WebDir "server_data"
$CurlExe = "C:\Windows\System32\curl.exe"

$BaseUrl = $SiteUrl.Trim().TrimEnd("/")
if (-not ($BaseUrl -match "^https?://")) {
  $BaseUrl = "https://$BaseUrl"
}

if ($Repack) {
  Write-Host "[0/4] Пересборка curriculum.json из модулей..." -ForegroundColor Cyan
  Push-Location $WebDir
  try {
    node scripts/validate_and_pack.mjs
    if ($LASTEXITCODE -ne 0) { throw "Ошибка validate_and_pack.mjs" }
  } finally {
    Pop-Location
  }
}

Write-Host "[1/4] Проверка связи с сервером $BaseUrl..." -ForegroundColor Cyan
$healthRaw = & $CurlExe -fsS --retry 2 "$BaseUrl/api/health"
if ($LASTEXITCODE -ne 0) {
  throw "Сервер $BaseUrl/api/health не отвечает. Проверь, запущен ли Tuna и olympchem на VPS."
}
Write-Host "Связь OK: $healthRaw" -ForegroundColor Green

$CurrFile = Join-Path $ServerDataDir "curriculum.json"
if (-not (Test-Path $CurrFile)) {
  throw "Не найден $CurrFile"
}
Write-Host "[2/4] Загрузка curriculum.json ($([math]::Round((Get-Item $CurrFile).Length / 1MB, 2)) MB)..." -ForegroundColor Cyan
$resCur = & $CurlExe -fsS --retry 3 --retry-delay 2 -X POST `
  -H "Content-Type: application/json" `
  -H "x-access-key: $AdminKey" `
  --data-binary "@$CurrFile" `
  "$BaseUrl/api/admin/upload-content?target=curriculum"
if ($LASTEXITCODE -ne 0) { throw "Ошибка загрузки curriculum.json" }
Write-Host "curriculum.json загружен: $resCur" -ForegroundColor Green

if (-not $SkipRealProblems) {
  $RealFile = Join-Path $ServerDataDir "real_problems.json"
  if (-not (Test-Path $RealFile)) {
    throw "Не найден $RealFile"
  }
  Write-Host "[3/4] Загрузка real_problems.json ($([math]::Round((Get-Item $RealFile).Length / 1MB, 2)) MB)..." -ForegroundColor Cyan
  $resReal = & $CurlExe -fsS --retry 3 --retry-delay 2 -X POST `
    -H "Content-Type: application/json" `
    -H "x-access-key: $AdminKey" `
    --data-binary "@$RealFile" `
    "$BaseUrl/api/admin/upload-content?target=real_problems"
  if ($LASTEXITCODE -ne 0) { throw "Ошибка загрузки real_problems.json" }
  Write-Host "real_problems.json загружен: $resReal" -ForegroundColor Green
} else {
  Write-Host "[3/4] Пропуск real_problems.json (-SkipRealProblems)." -ForegroundColor Yellow
}

if (-not $SkipMedia) {
  $MediaDir = Join-Path $ServerDataDir "real_media"
  if (-not (Test-Path $MediaDir)) {
    throw "Не найдена папка $MediaDir"
  }

  Write-Host "[4/4] Проверка уже загруженных картинок на сервере..." -ForegroundColor Cyan
  $listRaw = & $CurlExe -fsS --retry 3 -H "x-access-key: $AdminKey" "$BaseUrl/api/admin/media-list"
  if ($LASTEXITCODE -ne 0) { throw "Ошибка запроса /api/admin/media-list" }
  $listObj = $listRaw | ConvertFrom-Json
  $remoteSet = New-Object 'System.Collections.Generic.HashSet[string]'
  foreach ($name in $listObj.files) {
    [void]$remoteSet.Add([string]$name)
  }

  $localFiles = Get-ChildItem -Path $MediaDir -File | Where-Object { $_.Extension -match "^\.(webp|png|jpg|jpeg|svg)$" }
  $pending = @($localFiles | Where-Object { -not $remoteSet.Contains($_.Name) })

  Write-Host "На сервере: $($remoteSet.Count) | Нужно загрузить: $($pending.Count) из $($localFiles.Count)" -ForegroundColor Cyan

  if ($pending.Count -gt 0) {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $tmpJson = Join-Path ([System.IO.Path]::GetTempPath()) ("olympchem-media-batch-" + $PID + ".json")
    try {
      $uploaded = 0
      for ($i = 0; $i -lt $pending.Count; $i += $BatchSize) {
        $end = [Math]::Min($i + $BatchSize - 1, $pending.Count - 1)
        $batchItems = @()
        for ($j = $i; $j -le $end; $j++) {
          $f = $pending[$j]
          $b64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($f.FullName))
          $batchItems += [PSCustomObject]@{ name = $f.Name; base64 = $b64 }
        }
        $payload = @{ files = $batchItems } | ConvertTo-Json -Compress -Depth 4
        [System.IO.File]::WriteAllText($tmpJson, $payload, $utf8NoBom)

        $batchRes = & $CurlExe -fsS --retry 4 --retry-delay 2 -X POST `
          -H "Content-Type: application/json" `
          -H "x-access-key: $AdminKey" `
          --data-binary "@$tmpJson" `
          "$BaseUrl/api/admin/upload-media-batch"
        if ($LASTEXITCODE -ne 0) {
          throw "Сбой загрузки батча на $uploaded / $($pending.Count). Просто запусти скрипт снова — он продолжит с этого места!"
        }
        $uploaded += $batchItems.Count
        if (($uploaded % ($BatchSize * 5) -eq 0) -or ($uploaded -eq $pending.Count)) {
          Write-Host "  Загружено схем: $uploaded / $($pending.Count)" -ForegroundColor DarkCyan
        }
      }
    } finally {
      if (Test-Path $tmpJson) { Remove-Item -Force $tmpJson -ErrorAction SilentlyContinue }
    }
  }
} else {
  Write-Host "[4/4] Пропуск real_media (-SkipMedia)." -ForegroundColor Yellow
}

$finalHealth = & $CurlExe -fsS "$BaseUrl/api/health"
Write-Host ""
Write-Host "ГОТОВО! Актуальное состояние сервера:" -ForegroundColor Green
Write-Host "  $finalHealth" -ForegroundColor Green
