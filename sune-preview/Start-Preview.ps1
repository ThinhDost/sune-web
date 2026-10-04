param([ValidateRange(1024, 65535)][int]$Port = 4173)
$ErrorActionPreference = 'Stop'
$previewDirectory = $PSScriptRoot
& (Join-Path $PSScriptRoot 'Sync-Music.ps1')
$pythonCommand = Get-Command python -ErrorAction SilentlyContinue
$bundledPythonPath = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
if (Test-Path -LiteralPath $bundledPythonPath) {
    $previewPython = $bundledPythonPath
} elseif ($pythonCommand) {
    $previewPython = $pythonCommand.Source
} else {
    throw 'Python was not found. Serve this folder with a static HTTP server, or open index.html directly.'
}
Write-Host "Sune preview: http://127.0.0.1:$Port/"
Write-Host 'Press Ctrl+C to stop the preview server.'
& $previewPython (Join-Path $PSScriptRoot 'preview-server.py') --port $Port --directory $previewDirectory
