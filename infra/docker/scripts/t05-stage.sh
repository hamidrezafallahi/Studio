#!/usr/bin/env bash
# Fresh synthetic Linux Docker run; retains volumes and generated keys for inspection.
set -euo pipefail
umask 077
[[ "$(uname -s)" == Linux ]] || { echo 'Native Linux or isolated Linux CI required' >&2; exit 1; }
[[ $# == 1 ]] || { echo 'Usage: bash infra/docker/scripts/t05-stage.sh /absolute/path/to/pinned-luca-checkout' >&2; exit 1; }
studio="$(cd "$(dirname "$0")/../../.." && pwd -P)"
export T05_LUCA_ROOT="$(cd "$1" && pwd -P)"
[[ "$studio" != "$T05_LUCA_ROOT" ]]
[[ "$(git -C "$T05_LUCA_ROOT" rev-parse HEAD)" == 954bdc79f9a82420df64babbb9ec9d76dc887c9b ]] || { echo 'Luca pin mismatch' >&2; exit 1; }
for root in "$studio" "$T05_LUCA_ROOT"; do
  [[ -z "$(git -C "$root" status --porcelain)" ]] || { echo 'Use a clean checkout' >&2; exit 1; }
done
unset DOCKER_HOST DOCKER_CONTEXT COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES COMPOSE_ENV_FILES
docker_cmd=(docker --host unix:///var/run/docker.sock)
"${docker_cmd[@]}" info --format '{{.OSType}}' | grep -qx linux
export T05_DIR="$(mktemp -d /tmp/studio-t05.XXXXXXXX)"
export T05_PROJECT="studio-t05-$(openssl rand -hex 8)"
export STUDIO_SECRETS_DIR="$T05_DIR/studio"
node "$studio/infra/docker/scripts/init-secrets.mjs" "$STUDIO_SECRETS_DIR"
# umask 077 masks requested 0444 to 0400. Individual read-only file mounts
# must be readable by the image UID; the containing directories stay private.
for f in db_admin db_app db_migrator master_key; do
  chmod 0444 "$STUDIO_SECRETS_DIR/$f"
done
for f in luca_db_admin luca_content_db luca_identity_db luca_jwt luca_reader luca_seed luca_pfx_password; do
  openssl rand -hex 32 > "$T05_DIR/$f"
done
for purpose in tls signing encryption; do
  case "$purpose" in
    tls) subject='/CN=luca-t05.example.invalid'; usage='digitalSignature,keyEncipherment'; extra=(-addext 'subjectAltName=DNS:luca-t05.example.invalid' -addext 'extendedKeyUsage=serverAuth') ;;
    signing) subject='/CN=t05-synthetic-signing'; usage='digitalSignature'; extra=() ;;
    encryption) subject='/CN=t05-synthetic-encryption'; usage='keyEncipherment'; extra=() ;;
  esac
  openssl req -x509 -newkey rsa:2048 -nodes -days 7 -sha256 -subj "$subject" \
    -addext "keyUsage=critical,$usage" "${extra[@]}" -keyout "$T05_DIR/$purpose.key" -out "$T05_DIR/$purpose.crt" >/dev/null 2>&1
  openssl pkcs12 -export -in "$T05_DIR/$purpose.crt" -inkey "$T05_DIR/$purpose.key" \
    -out "$T05_DIR/$purpose.pfx" -passout "file:$T05_DIR/luca_pfx_password"
done
# Individual Compose secret mounts must be readable by the non-root runtime.
chmod 0444 "$T05_DIR"/luca_* "$T05_DIR"/*.pfx "$T05_DIR/tls.crt"
# additional_contexts service:luca-build must remain visible for every Compose command.
# Explicit service targets below keep the build-only and probe services out of up.
compose=("${docker_cmd[@]}" compose --env-file /dev/null -f "$studio/infra/docker/compose.t05.yml" -p "$T05_PROJECT" --profile build-only --profile probe)
echo "Synthetic project: $T05_PROJECT; private directory: $T05_DIR"
echo "Studio revision: $(git -C "$studio" rev-parse HEAD)"
echo "Luca revision: $(git -C "$T05_LUCA_ROOT" rev-parse HEAD)"
# No existing project, volumes or network may be adopted.
[[ -z "$("${docker_cmd[@]}" ps -aq --filter "label=com.docker.compose.project=$T05_PROJECT")" ]]
[[ -z "$("${docker_cmd[@]}" volume ls -q --filter "label=com.docker.compose.project=$T05_PROJECT")" ]]
[[ -z "$("${docker_cmd[@]}" network ls -q --filter "label=com.docker.compose.project=$T05_PROJECT")" ]]
"${compose[@]}" config --quiet
"${compose[@]}" config --format json | node "$studio/infra/docker/scripts/t05-verify-compose.mjs" "$T05_PROJECT"
"${compose[@]}" build api luca-build luca-migrate luca-api
# All resources are newly named and synthetic; stop only this project on failure.
cleanup() {
  result=$?
  trap - EXIT INT TERM
  if ! timeout 120 "${compose[@]}" stop; then
    echo 'Staging stop not confirmed; inspect this exact synthetic project, retain volumes.' >&2
    result=1
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Start only the fixed fresh synthetic services. No dashboard, worker or Telegram.
# Verify only readability/format of mounted synthetic credentials under the
# same non-root bootstrap image UID. Never print values or raw exceptions.
"${compose[@]}" run --rm --no-deps --entrypoint node bootstrap -e '
  const fs = require("node:fs");
  for (const name of ["db_admin","db_app","db_migrator"]) {
    try {
      if (!/^[a-f0-9]{64}$/.test(fs.readFileSync("/run/secrets/" + name, "utf8").trim())) throw Error();
    } catch { console.error("Studio bootstrap secret preflight failed: " + name); process.exit(1); }
  }
  console.log("Studio bootstrap secret mount readability PASS");
'
"${compose[@]}" up -d --no-build --wait --wait-timeout 300 api luca-api
# Neither the build-only service nor the one-shot probe is a startup dependency.
[[ -z "$("${compose[@]}" ps -aq luca-build probe)" ]]
"${compose[@]}" exec -T postgres psql -X -U postgres -d studio -At -v ON_ERROR_STOP=1 \
  -c "SELECT json_agg(json_build_object('version',version,'checksum',checksum) ORDER BY version) FROM schema_migrations" |
"${compose[@]}" exec -T api node --input-type=module -e '
  import { assertReviewedMigrationHistory } from "./infra/docker/scripts/backup-schema-security.mjs";
  let data=""; for await (const chunk of process.stdin) data += chunk;
  await assertReviewedMigrationHistory(JSON.parse(data));
  console.log("Studio reviewed schema 0008 migration history PASS");
'
trigger="$("${compose[@]}" exec -T postgres psql -X -U postgres -d studio -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_trigger WHERE tgrelid='public.action_intents'::regclass AND tgname='action_intents_receipt_write_once' AND tgfoid='app.guard_article_receipt_commitment()'::regprocedure AND tgenabled='O' AND NOT tgisinternal")"
[[ "$trigger" == 1 ]]
"${compose[@]}" run --rm --no-deps probe
"${compose[@]}" ps -a
# Stop, do not delete any volume or keys. The exit trap also handles failures.
"${compose[@]}" stop
trap - EXIT INT TERM
echo 'T05 synthetic smoke complete; volumes and private directory retained. No operational acceptance.'
