param(
    [Parameter(Mandatory = $true)][string]$SourcePath,
    [Parameter(Mandatory = $true)][string]$ConnectionId,
    [string]$VolumeName = 'studio-t04_luca_approval'
)

$ErrorActionPreference = 'Stop'
$uuid = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
if ($ConnectionId -cnotmatch $uuid) { throw 'Invalid connection ID.' }
$source = (Resolve-Path -LiteralPath $SourcePath).Path
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
if ($source.StartsWith($repo + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the private key outside the repository.'
}
$file = Get-Item -LiteralPath $source
if ($file.PSIsContainer -or $file.Length -lt 1 -or $file.Length -gt 16384) { throw 'Invalid key file size.' }
if (-not ([IO.File]::ReadAllText($source).StartsWith('-----BEGIN PRIVATE KEY-----'))) { throw 'Expected PKCS8 PEM private key.' }

$target = '/run/secrets/studio_approval_' + $ConnectionId + '.pem'
$container = 'studio-luca-key-import-' + [Guid]::NewGuid().ToString('N')
$image = 'studio-runtime:t04-dev'
& docker volume inspect $VolumeName *> $null
if ($LASTEXITCODE -ne 0) { throw 'Approval volume does not exist. Start the local Compose overlay first.' }

try {
    & docker create --name $container --network none --user 0:0 --mount "type=volume,src=$VolumeName,dst=/run/secrets" --entrypoint /bin/sh $image -c 'sleep 120' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create import container.' }
    & docker start $container *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start import container.' }
    & docker exec $container /usr/bin/test ! -e $target *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Approval key already exists; refusing to replace it.' }
    & docker cp $source "${container}:$target" *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy approval key.' }
    & docker exec $container /bin/chown 1000:1000 $target *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not set worker ownership.' }
    & docker exec $container /bin/chmod 0400 $target *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict key permissions.' }
    & docker exec --user 1000:1000 $container /usr/bin/test -r $target *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Worker cannot read the approval key.' }
    Write-Output 'Worker-only approval key imported and restricted; key contents were not displayed.'
} finally {
    & docker rm -f $container *> $null
}
