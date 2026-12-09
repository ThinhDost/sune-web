param(
  [switch]$AcceptEula,
  [switch]$Flat,
  [switch]$ResetWorld,
  [int]$GamePort = 25565,
  [int]$RconPort = 25575
)
$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '.local'))
$demoRoot = [IO.Path]::GetFullPath((Join-Path $localRoot 'minecraft-demo'))
$testRoot = [IO.Path]::GetFullPath((Join-Path $localRoot 'minecraft-test'))

if (-not $demoRoot.StartsWith($localRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Invalid local demo workspace path'
}

if ($GamePort -lt 1024 -or $GamePort -gt 65535 -or $RconPort -lt 1024 -or $RconPort -gt 65535 -or $GamePort -eq $RconPort) {
  throw 'GamePort and RconPort must be distinct valid user ports (1024-65535)'
}

New-Item -ItemType Directory -Path $demoRoot -Force | Out-Null

$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $demoRoot '/inheritance:r' '/grant:r' ($identity + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw 'Could not set Windows ACL protection on backend\.local\minecraft-demo'
}

if ($ResetWorld) {
  $worldDir = Join-Path $demoRoot 'sune-demo-world'
  if (Test-Path -LiteralPath $worldDir) {
    Remove-Item -LiteralPath $worldDir -Recurse -Force
    Write-Output 'Removed previous sune-demo-world directory for a fresh demo world.'
  }
}

$eulaPath = Join-Path $demoRoot 'eula.txt'
$testEulaPath = Join-Path $testRoot 'eula.txt'
$alreadyAcceptedInTest = (Test-Path -LiteralPath $testEulaPath) -and ([IO.File]::ReadAllText($testEulaPath) -match '(?m)^eula=true\s*$')

if ($AcceptEula -or $alreadyAcceptedInTest) {
  [IO.File]::WriteAllText($eulaPath, "# Read https://www.minecraft.net/en-us/eula`neula=true`n", $utf8NoBom)
} elseif (-not (Test-Path -LiteralPath $eulaPath)) {
  [IO.File]::WriteAllText($eulaPath, "# Read https://www.minecraft.net/en-us/eula before accepting.`neula=false`n", $utf8NoBom)
}

if (-not ([IO.File]::ReadAllText($eulaPath) -match '(?m)^eula=true\s*$')) {
  Write-Output 'Minecraft EULA is not accepted yet.'
  Write-Output 'Please read https://www.minecraft.net/en-us/eula, then re-run with -AcceptEula (or set eula=true in backend\.local\minecraft-demo\eula.txt).'
  exit 1
}

function New-RandomHex32 {
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return ([System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant())
}

$configPath = Join-Path $demoRoot 'config.private.json'
$rconPassword = ''
$directorSecret = ''
if (Test-Path -LiteralPath $configPath) {
  $rawCfg = Get-Content -LiteralPath $configPath -Raw
  if (-not [string]::IsNullOrWhiteSpace($rawCfg)) {
    $existing = $rawCfg | ConvertFrom-Json
    if ($existing) {
      $rconPassword = [string]$existing.rconPassword
      $directorSecret = [string]$existing.directorSecret
    }
  }
}
if ([string]::IsNullOrWhiteSpace($rconPassword)) {
  $rconPassword = New-RandomHex32
}
if ([string]::IsNullOrWhiteSpace($directorSecret)) {
  $directorSecret = New-RandomHex32
}

$settingsObj = [ordered]@{
  rconHost       = '127.0.0.1'
  rconPort       = $RconPort
  rconPassword   = $rconPassword
  directorSecret = $directorSecret
  gamePort       = $GamePort
  version        = '1.21.11'
}
[IO.File]::WriteAllText($configPath, ($settingsObj | ConvertTo-Json), $utf8NoBom)

$levelType = if ($Flat) { 'minecraft:flat' } else { 'minecraft:normal' }
$propertiesPath = Join-Path $demoRoot 'server.properties'
$propertiesContent = @"
server-ip=127.0.0.1
server-port=$GamePort
enable-rcon=true
rcon.port=$RconPort
rcon.password=$rconPassword
enable-query=false
online-mode=false
enforce-secure-profile=false
max-players=20
difficulty=peaceful
gamemode=survival
spawn-protection=0
view-distance=6
simulation-distance=4
level-type=$levelType
level-name=sune-demo-world
motd=Sune MCP Local Demo World
"@
[IO.File]::WriteAllText($propertiesPath, $propertiesContent, $utf8NoBom)

function Receive-VerifiedFile($url, $destination, $expectedHash, $algorithm) {
  if (Test-Path -LiteralPath $destination) {
    if ((Get-FileHash -LiteralPath $destination -Algorithm $algorithm).Hash -ine $expectedHash) {
      throw "Checksum mismatch on existing file: $destination"
    }
    return
  }
  $partial = $destination + '.partial'
  if (Test-Path -LiteralPath $partial) {
    Remove-Item -LiteralPath $partial -Force
  }
  & curl.exe --silent --show-error --fail --location --retry 2 --connect-timeout 15 --max-time 240 --output $partial $url
  if ($LASTEXITCODE -ne 0) {
    throw "Download failed for $url"
  }
  if ((Get-FileHash -LiteralPath $partial -Algorithm $algorithm).Hash -ine $expectedHash) {
    throw "Downloaded file checksum mismatch for $destination"
  }
  Move-Item -LiteralPath $partial -Destination $destination
}

$httpHeaders = @{ 'User-Agent' = 'SuneLocalDemo/1.0' }
$expectedServerSha1 = '64bb6d763bed0a9f1d632ec347938594144943ed'
$serverJar = Join-Path $demoRoot 'server.jar'
$testServerJar = Join-Path $testRoot 'server.jar'

if (-not (Test-Path -LiteralPath $serverJar) -and (Test-Path -LiteralPath $testServerJar)) {
  if ((Get-FileHash -LiteralPath $testServerJar -Algorithm 'SHA1').Hash -ieq $expectedServerSha1) {
    Copy-Item -LiteralPath $testServerJar -Destination $serverJar
    Write-Output 'Reused verified Minecraft 1.21.11 server.jar from minecraft-test.'
  }
}

if (-not (Test-Path -LiteralPath $serverJar)) {
  Write-Output 'Downloading official Minecraft 1.21.11 server.jar...'
  $manifest = Invoke-RestMethod -Uri 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json' -Headers $httpHeaders -TimeoutSec 30
  $versionEntry = @($manifest.versions | Where-Object id -eq '1.21.11')[0]
  if (-not $versionEntry -or ([Uri]$versionEntry.url).Host -ne 'piston-meta.mojang.com') {
    throw 'Unrecognized official Minecraft version metadata'
  }
  $details = Invoke-RestMethod -Uri $versionEntry.url -Headers $httpHeaders -TimeoutSec 30
  if ($details.javaVersion.majorVersion -ne 21 -or ([Uri]$details.downloads.server.url).Host -ne 'piston-data.mojang.com') {
    throw 'Unexpected Minecraft server download metadata'
  }
  Receive-VerifiedFile $details.downloads.server.url $serverJar $details.downloads.server.sha1 'SHA1'
  Write-Output 'Verified Minecraft 1.21.11 server.jar checksum.'
} elseif ((Get-FileHash -LiteralPath $serverJar -Algorithm 'SHA1').Hash -ine $expectedServerSha1) {
  throw 'Existing demo server.jar checksum does not match official Minecraft 1.21.11'
}

function Find-Java21Exe($baseDir) {
  if (-not (Test-Path -LiteralPath $baseDir)) { return $null }
  $dir = Get-ChildItem -LiteralPath $baseDir -Directory | Where-Object { $_.Name -match '^jdk-21.*-jre$' } | Select-Object -First 1
  if (-not $dir) { return $null }
  $exe = Join-Path $dir.FullName 'bin\java.exe'
  if (Test-Path -LiteralPath $exe) { return $exe }
  return $null
}

$javaExe = Find-Java21Exe (Join-Path $testRoot 'java21')
if (-not $javaExe) {
  $javaExe = Find-Java21Exe (Join-Path $demoRoot 'java21')
}

if (-not $javaExe) {
  Write-Output 'Downloading private Temurin Java 21 JRE...'
  $javaAsset = @(Invoke-RestMethod -Uri 'https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse' -Headers $httpHeaders -TimeoutSec 30)[0]
  if (-not $javaAsset -or ([Uri]$javaAsset.binary.package.link).Host -ne 'github.com') {
    throw 'Unexpected Adoptium Temurin metadata'
  }
  $javaZip = Join-Path $demoRoot 'java21.zip'
  Receive-VerifiedFile $javaAsset.binary.package.link $javaZip $javaAsset.binary.package.checksum 'SHA256'
  Write-Output 'Extracting private Java 21 runtime...'
  $javaDir = Join-Path $demoRoot 'java21'
  $prevProgress = $ProgressPreference
  $ProgressPreference = 'SilentlyContinue'
  try {
    Expand-Archive -LiteralPath $javaZip -DestinationPath $javaDir -Force
  } finally {
    $ProgressPreference = $prevProgress
  }
  $javaExe = Find-Java21Exe $javaDir
  if (-not $javaExe) {
    throw 'Could not locate java.exe inside extracted Java 21 runtime'
  }
}

Write-Output '============================================================'
Write-Output "Sune Local Demo Minecraft 1.21.11 (Loopback Only)"
Write-Output "Game address : 127.0.0.1:$GamePort (join from Minecraft Launcher or Start-Demo-Players.ps1)"
Write-Output "Private RCON : 127.0.0.1:$RconPort (credentials stored privately in backend\.local\minecraft-demo)"
Write-Output "Wait for 'Done (...)!' before starting virtual players and Sune connector."
Write-Output "Type 'stop' in this window when finished."
Write-Output '============================================================'

Push-Location $demoRoot
try {
  & $javaExe '-Xms512M' '-Xmx1536M' '-jar' 'server.jar' 'nogui'
} finally {
  Pop-Location
}
