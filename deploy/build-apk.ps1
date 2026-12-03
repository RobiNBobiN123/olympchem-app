param(
  [string]$ApiUrl = "",
  [switch]$SkipWebBuild
)

$ErrorActionPreference = "Stop"

$DeployDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $DeployDir
$WebDir = Join-Path $RepoRoot "web"
$AndroidDir = Join-Path $WebDir "android"
$OutDir = Join-Path $DeployDir "out"
$OutApk = Join-Path $OutDir "olympchem.apk"

$JdkBase = Join-Path $env:LOCALAPPDATA "Programs\olympchem-jdk21"
$SdkRoot = Join-Path $env:LOCALAPPDATA "Android\Sdk"

$javaExe = Get-ChildItem -Path $JdkBase -Filter "java.exe" -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.Directory.Name -eq "bin" } |
  Select-Object -First 1

if ($javaExe) {
  $env:JAVA_HOME = Split-Path -Parent $javaExe.DirectoryName
} elseif (-not $env:JAVA_HOME) {
  throw "Не найден JDK 21 в $JdkBase и не задан JAVA_HOME."
}

if (-not (Test-Path $SdkRoot)) {
  throw "Не найден Android SDK в $SdkRoot."
}

$env:ANDROID_HOME = $SdkRoot
$env:ANDROID_SDK_ROOT = $SdkRoot

if (-not $SkipWebBuild) {
  Push-Location $WebDir
  try {
    if ($ApiUrl.Trim()) {
      $cleanUrl = $ApiUrl.Trim().TrimEnd("/")
      Write-Host "1/3. Сборка тонкого клиента с адресом сервера $cleanUrl..." -ForegroundColor Cyan
      [System.IO.File]::WriteAllText((Join-Path $WebDir ".env.apk"), "VITE_API_BASE_URL=$cleanUrl`n", [System.Text.Encoding]::UTF8)
      npm run build:apk-web
    } else {
      Write-Host "1/3. Сборка тонкого клиента (с настройкой адреса VPS на экране входа)..." -ForegroundColor Cyan
      npm run build
    }
    if ($LASTEXITCODE -ne 0) { throw "Ошибка сборки фронтенда" }

    Write-Host "2/3. Синхронизация Capacitor Android..." -ForegroundColor Cyan
    npx cap sync android
    if ($LASTEXITCODE -ne 0) { throw "Ошибка npx cap sync android" }
  } finally {
    Pop-Location
  }
}

$escapedSdk = ($SdkRoot -replace '\\', '\\') -replace ':', '\:'
[System.IO.File]::WriteAllText((Join-Path $AndroidDir "local.properties"), "sdk.dir=$escapedSdk`n", [System.Text.Encoding]::ASCII)

Write-Host "3/3. Компиляция Android APK через Gradle..." -ForegroundColor Cyan

function Invoke-GradleAssemble([string]$ProjectDir) {
  $gradleProxyFlags = ""
  $rawProxy = if ($env:HTTPS_PROXY) { $env:HTTPS_PROXY } elseif ($env:HTTP_PROXY) { $env:HTTP_PROXY } else { "" }
  if ($rawProxy) {
    try {
      $u = [Uri]$rawProxy
      $gradleProxyFlags = "-Dhttp.proxyHost=$($u.Host) -Dhttp.proxyPort=$($u.Port) -Dhttps.proxyHost=$($u.Host) -Dhttps.proxyPort=$($u.Port) -Dhttp.nonProxyHosts=localhost|127.0.0.1"
    } catch {
      # ignore invalid proxy URI
    }
  }
  Push-Location $ProjectDir
  try {
    cmd /c "gradlew.bat assembleDebug --no-daemon $gradleProxyFlags"
    return $LASTEXITCODE
  } finally {
    Pop-Location
  }
}

$builtApkPath = Join-Path $AndroidDir "app\build\outputs\apk\debug\app-debug.apk"
$code = Invoke-GradleAssemble $AndroidDir

if ($code -ne 0) {
  Write-Host "Повторная сборка через ASCII-путь (обход кириллицы Windows)..." -ForegroundColor Yellow
  $asciiBuildDir = Join-Path $env:TEMP "olympchem-android-build"
  if (Test-Path $asciiBuildDir) { Remove-Item -Recurse -Force $asciiBuildDir }
  robocopy $AndroidDir $asciiBuildDir /E /XD ".gradle" "build" "app\build" /NFL /NDL /NJH /NJS /NC /NS | Out-Null
  $code2 = Invoke-GradleAssemble $asciiBuildDir
  if ($code2 -ne 0) {
    throw "Ошибка сборки Gradle (код $code2)"
  }
  $builtApkPath = Join-Path $asciiBuildDir "app\build\outputs\apk\debug\app-debug.apk"
}

if (-not (Test-Path $builtApkPath)) {
  throw "APK не найден после сборки: $builtApkPath"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item -Force $builtApkPath $OutApk

$sizeMb = [math]::Round((Get-Item $OutApk).Length / 1MB, 2)
Write-Host "Готово! APK сохранён: $OutApk ($sizeMb MB)" -ForegroundColor Green
