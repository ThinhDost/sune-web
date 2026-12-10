param(
  [string]$Endpoint = '',
  [switch]$ReadOnly,
  [switch]$FreshAuth,
  [string]$ClientName = 'Sune World Steward (AI Agent)'
)
$ErrorActionPreference = 'Stop'

$argsList = @(
  (Join-Path $PSScriptRoot 'demo-mcp-agent.mjs'),
  '--client-name', $ClientName
)
if (-not [string]::IsNullOrWhiteSpace($Endpoint)) {
  $argsList += @('--endpoint', $Endpoint.Trim())
}
if ($ReadOnly) {
  $argsList += '--read-only'
}
if ($FreshAuth) {
  $argsList += '--fresh-auth'
}

& node @argsList
