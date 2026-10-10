param([switch]$Download)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\.local\minecraft-test'))
$taskLocal=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\.local'))
if(-not $taskRoot.StartsWith($taskLocal+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Invalid test workspace'}
New-Item -ItemType Directory -Path $taskRoot -Force | Out-Null
$taskEula=Join-Path $taskRoot 'eula.txt'
if(-not(Test-Path -LiteralPath $taskEula)){[IO.File]::WriteAllText($taskEula,"# Read https://www.minecraft.net/en-us/eula before accepting.`neula=false`n")}
$taskConfig=Join-Path $taskRoot 'config.private.json'
if(-not(Test-Path -LiteralPath $taskConfig)){
  $taskPassword=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
  $taskSettings=@{rconHost='127.0.0.1';rconPort=25576;rconPassword=$taskPassword;gamePort=25570;version='1.21.11'}
  [IO.File]::WriteAllText($taskConfig,($taskSettings|ConvertTo-Json))
}
$taskSettings=Get-Content -LiteralPath $taskConfig -Raw | ConvertFrom-Json
$taskProperties=Join-Path $taskRoot 'server.properties'
if(-not(Test-Path -LiteralPath $taskProperties)){
  [IO.File]::WriteAllText($taskProperties,@"
server-ip=127.0.0.1
server-port=25570
enable-rcon=true
rcon.port=25576
rcon.password=$($taskSettings.rconPassword)
enable-query=false
online-mode=true
max-players=20
view-distance=2
simulation-distance=2
spawn-chunk-radius=0
level-type=minecraft:flat
level-name=sune-test-world
motd=Sune local integration test
"@)
}
# These are newly created local test files. Preserve existing files and protect
# credentials on Windows; POSIX mode bits alone do not enforce Windows ACLs.
$taskIdentity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $taskRoot '/inheritance:r' '/grant:r' ($taskIdentity+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Could not protect the dedicated test directory'}
if(-not $Download){Write-Output 'Prepared local test configuration; EULA acceptance is still required before download/start.';exit}
if(-not([IO.File]::ReadAllText($taskEula) -match '(?m)^eula=true\s*$')){throw 'Read the Minecraft EULA and personally set eula=true before downloading/starting the server'}
function Receive-VerifiedFile($taskUrl,$taskDestination,$taskExpected,$taskAlgorithm){
  if(Test-Path -LiteralPath $taskDestination){if((Get-FileHash -LiteralPath $taskDestination -Algorithm $taskAlgorithm).Hash -ine $taskExpected){throw 'Existing test artifact checksum differs; preserve it and investigate'};return}
  $taskPartial=$taskDestination+'.partial'
  if(Test-Path -LiteralPath $taskPartial){throw 'A previous partial download exists; preserve it and investigate'}
  & curl.exe --silent --show-error --fail --location --retry 2 --connect-timeout 15 --max-time 180 --output $taskPartial $taskUrl
  if($LASTEXITCODE -ne 0){throw 'Artifact download incomplete; preserve the partial file and investigate'}
  if((Get-FileHash -LiteralPath $taskPartial -Algorithm $taskAlgorithm).Hash -ine $taskExpected){throw 'Downloaded artifact checksum differs; do not execute it'}
  Move-Item -LiteralPath $taskPartial -Destination $taskDestination
}
$taskManifest=Invoke-RestMethod 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json' -TimeoutSec 30
$taskVersion=@($taskManifest.versions | Where-Object id -eq '1.21.11')[0]
if(-not $taskVersion -or ([Uri]$taskVersion.url).Host -ne 'piston-meta.mojang.com'){throw 'Unrecognized official version metadata'}
$taskDetails=Invoke-RestMethod $taskVersion.url -TimeoutSec 30
if($taskDetails.javaVersion.majorVersion -ne 21 -or ([Uri]$taskDetails.downloads.server.url).Host -ne 'piston-data.mojang.com'){throw 'Unexpected server runtime/artifact'}
Receive-VerifiedFile $taskDetails.downloads.server.url (Join-Path $taskRoot 'server.jar') $taskDetails.downloads.server.sha1 'SHA1'
Write-Output 'Minecraft server artifact checksum verified.'
$taskJava=@(Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse' -TimeoutSec 30)[0]
if(-not $taskJava -or ([Uri]$taskJava.binary.package.link).Host -ne 'github.com'){throw 'Unexpected Temurin artifact'}
$taskZip=Join-Path $taskRoot 'java21.zip'
Receive-VerifiedFile $taskJava.binary.package.link $taskZip $taskJava.binary.package.checksum 'SHA256'
$taskRuntime=Join-Path $taskRoot 'java21'
if(-not(Test-Path -LiteralPath $taskRuntime)){Expand-Archive -LiteralPath $taskZip -DestinationPath $taskRuntime}
Write-Output 'Verified Minecraft 1.21.11 and private Java 21 runtime prepared. No system Java, PATH or firewall rule changed.'
