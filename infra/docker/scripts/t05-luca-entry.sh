#!/bin/sh
# Only fixed synthetic Docker targets; never load host .env or accept DB URLs.
set -eu
# Fail closed before migration/provision/serve if the shell lost either marker.
[ "${ServiceIdentity__WorkloadMcpClients__t05_stage_reader:-}" = true ] &&
[ "${ContentIntegration__RequiredDelegatedApprovalClients__t05_stage_reader:-}" = true ] ||
  { echo 'Synthetic MCP reader policy markers missing' >&2; exit 1; }
secret() { cat "/run/secrets/$1"; }
export ConnectionStrings__DefaultConnection="Host=luca-postgres;Port=5432;Database=luca_content_stage;Username=luca_content;Password=$(secret luca_content_db)"
export ConnectionStrings__ServiceIdentity="Host=luca-postgres;Port=5432;Database=luca_identity_stage;Username=luca_identity;Password=$(secret luca_identity_db)"
export Jwt__Key="$(secret luca_jwt)"
export Seed__AdminPassword="$(secret luca_seed)"
export ServiceIdentity__SigningCertificatePath=/run/secrets/luca_signing
export ServiceIdentity__EncryptionCertificatePath=/run/secrets/luca_encryption
export ServiceIdentity__SigningCertificatePassword="$(secret luca_pfx_password)"
export ServiceIdentity__EncryptionCertificatePassword="$ServiceIdentity__SigningCertificatePassword"
export ASPNETCORE_Kestrel__Certificates__Default__Path=/run/secrets/luca_tls
export ASPNETCORE_Kestrel__Certificates__Default__Password="$ServiceIdentity__SigningCertificatePassword"
case "$1" in
  migrate)
    cd /src
    for context in AppDbContext ServiceIdentityDbContext; do
      dotnet ef migrations has-pending-model-changes --no-build --configuration Release --context "$context" --project Infrastructure/Infrastructure.csproj --startup-project Api/Api.csproj
      dotnet ef database update --no-build --configuration Release --context "$context" --project Infrastructure/Infrastructure.csproj --startup-project Api/Api.csproj
    done
    ;;
  provision)
    export ServiceIdentity__Provision__ClientId=t05_stage_reader
    export ServiceIdentity__Provision__Scopes__0=articles.read
    export ServiceIdentity__Provision__ClientSecret="$(secret luca_reader)"
    exec dotnet Api.dll --t05-service-client=create
    ;;
  rotate)
    export ServiceIdentity__Provision__ClientId=t05_stage_reader
    export ServiceIdentity__Provision__ClientSecret="$(secret luca_reader_rotated)"
    exec dotnet Api.dll --t05-service-client=rotate
    ;;
  revoke)
    export ServiceIdentity__Provision__ClientId=t05_stage_reader
    exec dotnet Api.dll --t05-service-client=revoke
    ;;
  serve) exec dotnet Api.dll ;;
  *) exit 2 ;;
esac
