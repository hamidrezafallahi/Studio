param()
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
Push-Location $root
try {
  docker compose --env-file .env -f infra/docker/compose.yml exec -it api node infra/docker/scripts/reset-owner.ts
  if ($LASTEXITCODE -ne 0) { throw 'Owner recovery failed.' }
} finally {
  Pop-Location
}
