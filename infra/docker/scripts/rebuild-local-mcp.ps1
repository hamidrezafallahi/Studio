param()
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
Push-Location $root
try {
  docker image inspect 'studio-runtime:t04-dev' *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Missing local studio-runtime:t04-dev base image.' }
  docker image inspect 'studio-dashboard:t04-dev' *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Missing local studio-dashboard:t04-dev base image.' }
  pnpm typecheck
  if ($LASTEXITCODE -ne 0) { throw 'Typecheck failed.' }
  pnpm build
  if ($LASTEXITCODE -ne 0) { throw 'Dashboard build failed.' }
  docker buildx build --pull=false --load -f infra/docker/Dockerfile.local-runtime -t studio-runtime:t04-local .
  if ($LASTEXITCODE -ne 0) { throw 'Local runtime image failed.' }
  docker buildx build --pull=false --load -f infra/docker/Dockerfile.local-dashboard -t studio-dashboard:t04-local2 apps/dashboard/.next
  if ($LASTEXITCODE -ne 0) { throw 'Local dashboard image failed.' }
  $files = @('-f','infra/docker/compose.yml','-f','infra/docker/compose.luca-local.yml','-f','infra/docker/compose.local-rebuild.yml')
  docker compose --env-file .env @files config --quiet
  if ($LASTEXITCODE -ne 0) { throw 'Compose configuration failed.' }
  docker compose --env-file .env @files run --rm --no-deps migrate
  if ($LASTEXITCODE -ne 0) { throw 'Local migration failed.' }
  docker compose --env-file .env @files up -d --no-build --no-deps --force-recreate api worker dashboard
  if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed.' }
} finally {
  Pop-Location
}
