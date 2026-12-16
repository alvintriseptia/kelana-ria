#!/usr/bin/env bash
# Install a reviewed copy on the host; use a dedicated restricted SSH key.
# The host config is owned by the operator and is never sent by CI.
set -euo pipefail
umask 077
command_line=${SSH_ORIGINAL_COMMAND:-}
if [[ ! "$command_line" =~ ^kelana-release\ ([a-f0-9]{40})\ (sha256:[a-f0-9]{64})\ ([a-f0-9]{64})$ ]]; then
  echo 'Invalid release command' >&2
  exit 2
fi
revision=${BASH_REMATCH[1]}
image_id=${BASH_REMATCH[2]}
checksum=${BASH_REMATCH[3]}
# shellcheck source=/dev/null
# Opt-out is accepted only from the operator-owned configuration, not SSH environment.
KELANA_ALLOW_STAGING_DEPLOY_WITHOUT_BACKUP=false
KELANA_PRE_DEPLOY_HOOK=""
KELANA_HEALTH_HOST=""
source /etc/kelana-deploy.conf
: "${KELANA_PROJECT:?}" "${KELANA_SERVICE:?}" "${KELANA_DEPLOY_DIR:?}"
: "${KELANA_ENV_FILE:?}" "${KELANA_BIND_PORT:?}"
if [[ ! "$KELANA_HEALTH_HOST" =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$ ]]; then
  echo 'Configure KELANA_HEALTH_HOST with the HTTPS proxy hostname' >&2
  exit 1
fi
# Fail before accepting an archive if the local deployment policy is incomplete.
# An opt-out never disables a configured hook or applies to a different project.
if [[ -n "$KELANA_PRE_DEPLOY_HOOK" ]]; then
  [[ "$KELANA_PRE_DEPLOY_HOOK" == /* && -f "$KELANA_PRE_DEPLOY_HOOK" && -x "$KELANA_PRE_DEPLOY_HOOK" ]] || {
    echo 'Configure an absolute, executable pre-deployment hook' >&2
    exit 1
  }
elif [[ "$KELANA_ALLOW_STAGING_DEPLOY_WITHOUT_BACKUP" == true && "$KELANA_PROJECT" == kelana-staging && "$KELANA_SERVICE" == kelana ]]; then
  echo 'WARNING: operator opted out of the staging backup/compatibility hook; database changes may not be reversible' >&2
else
  echo 'Configure the host backup and compatibility check (staging-only opt-out must be explicit)' >&2
  exit 1
fi
export KELANA_ENV_FILE KELANA_BIND_PORT
mkdir -p "$KELANA_DEPLOY_DIR"
exec 9>"$KELANA_DEPLOY_DIR/release.lock"
flock -n 9 || { echo 'Another deployment is running' >&2; exit 1; }
archive="$(mktemp "$KELANA_DEPLOY_DIR/release.XXXXXXXX")"
trap 'rm -f "$archive"' EXIT
cat > "$archive"
printf '%s  %s\n' "$checksum" "$archive" | sha256sum --check --status
# Avoid configuring a wrong project or losing the existing volume.
export KELANA_IMAGE="$image_id"
# Preserve the same ordered Compose files used by the existing project.
if ! declare -p KELANA_COMPOSE_FILES >/dev/null 2>&1; then
  KELANA_COMPOSE_FILES=("${KELANA_COMPOSE_FILE:?}")
fi
[[ ${#KELANA_COMPOSE_FILES[@]} -ge 1 ]]
compose=(docker compose --project-name "$KELANA_PROJECT")
for compose_file in "${KELANA_COMPOSE_FILES[@]}"; do
  [[ "$compose_file" == /* && -f "$compose_file" ]]
  compose+=(--file "$compose_file")
done
if [[ -n "${KELANA_COMPOSE_PROJECT_DIR:-}" ]]; then
  compose+=(--project-directory "$KELANA_COMPOSE_PROJECT_DIR")
fi
if [[ -n "${KELANA_COMPOSE_ENV_FILE:-}" ]]; then
  compose+=(--env-file "$KELANA_COMPOSE_ENV_FILE")
fi
# Must actually use the requested image for the existing service.
"${compose[@]}" config --format json | python3 -c '
import json,sys
service=json.load(sys.stdin)["services"][sys.argv[1]]
assert service.get("image")==sys.argv[2], "Existing Compose service does not use KELANA_IMAGE"
' "$KELANA_SERVICE" "$image_id"
old_container="$("${compose[@]}" ps -q "$KELANA_SERVICE")"
[[ -n "$old_container" && "$old_container" != *$'\n'* ]]
old_image="$(docker inspect --format '{{.Image}}' "$old_container")"
# Load only the archive sourced from the trusted CI pipeline.
docker load --input "$archive"
[[ "$(docker image inspect --format '{{.Id}}' "kelana-ria:$revision")" == "$image_id" ]]
[[ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image_id")" == "$revision" ]]
[[ "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image_id")" == "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$old_image")" ]]
printf 'previous=%s\nnext=%s\nrevision=%s\n' "$old_image" "$image_id" "$revision" > "$KELANA_DEPLOY_DIR/pending-release"
# Use the existing operator-owned backup/compatibility procedure before changing the running container.
# This hook must preserve the data volume and refuse incompatible unattended upgrades.
if [[ -n "$KELANA_PRE_DEPLOY_HOOK" ]]; then
  "$KELANA_PRE_DEPLOY_HOOK" "$old_container" "$old_image" "$image_id"
fi
"${compose[@]}" up --detach --no-build --pull never --no-deps --wait --wait-timeout 90 "$KELANA_SERVICE"
new_container="$("${compose[@]}" ps -q "$KELANA_SERVICE")"
[[ "$(docker inspect --format '{{.Image}}' "$new_container")" == "$image_id" ]]
curl --disable --fail --silent --show-error --max-time 15 \
  --noproxy '*' --resolve "$KELANA_HEALTH_HOST:443:127.0.0.1" \
  "https://$KELANA_HEALTH_HOST/api/health" |
  python3 -c 'import json,sys; x=json.load(sys.stdin); assert x["ok"] is True and x["staticWeb"] is True'
mv "$KELANA_DEPLOY_DIR/pending-release" "$KELANA_DEPLOY_DIR/last-release"
echo "Loaded and started verified release $revision"
