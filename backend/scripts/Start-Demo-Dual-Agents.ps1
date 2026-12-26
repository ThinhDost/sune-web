param(
  [string]$Endpoint = '',
  [switch]$FreshAuth,
  [string]$SoraName = 'Sora (Builder AI)',
  [string]$ShiroName = 'Shiro (Steward AI)'
)
$ErrorActionPreference = 'Stop'

$argsList = @(
  (Join-Path $PSScriptRoot 'demo-dual-agents.mjs'),
  '--sora-name', $SoraName,
  '--shiro-name', $ShiroName
)
if (-not [string]::IsNullOrWhiteSpace($Endpoint)) {
  $argsList += @('--endpoint', $Endpoint.Trim())
}
if ($FreshAuth) {
  $argsList += '--fresh-auth'
}

& node @argsList
