param([string]$SourceDirectory = (Join-Path (Split-Path $PSScriptRoot -Parent) 'music'))
$ErrorActionPreference = 'Stop'
$musicDestination = Join-Path $PSScriptRoot 'assets\music'
New-Item -ItemType Directory -Path $musicDestination -Force | Out-Null
if (!(Test-Path -LiteralPath $SourceDirectory -PathType Container)) {
    if ($PSBoundParameters.ContainsKey('SourceDirectory')) {
        throw "Music source directory does not exist: $SourceDirectory"
    }
    # A Git clone already includes the playable files; rebuild its manifest in place.
    $SourceDirectory = $musicDestination
}
$musicFiles = @(Get-ChildItem -LiteralPath $SourceDirectory -File | Where-Object { $_.Extension.ToLowerInvariant() -in @('.mp3', '.m4a', '.ogg', '.wav', '.flac') } | Sort-Object Name)
$playlist = @($musicFiles | ForEach-Object {
    $destination = Join-Path $musicDestination $_.Name
    $existing = Get-Item -LiteralPath $destination -ErrorAction SilentlyContinue
    if (!$existing -or $existing.Length -ne $_.Length -or $existing.LastWriteTimeUtc -ne $_.LastWriteTimeUtc) {
        Copy-Item -LiteralPath $_.FullName -Destination $destination -Force
    }
    [ordered]@{
        title = ($_.BaseName -replace '^\d+[.\s_-]*', '' -replace '-', ' ').Trim()
        src = 'assets/music/' + [Uri]::EscapeDataString($_.Name)
    }
})
$playlistJson = ConvertTo-Json -InputObject $playlist -Depth 4
[IO.File]::WriteAllText((Join-Path $musicDestination 'playlist.js'), "window.SunePlaylist = $playlistJson;`n", [Text.UTF8Encoding]::new($false))
Write-Host "Sune playlist: $($musicFiles.Count) tracks synced."
