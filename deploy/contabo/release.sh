#!/usr/bin/env bash
# Installed by the owner on the S&F review server. Never execute repository scripts as root.
set -euo pipefail
umask 077
cd /opt/sf
exec 9>release.lock
flock -n 9 || exit 0
repo=abdallah-hatem/internal_system
remote="https://github.com/$repo.git"
service=$(cat service.id)
compose=(docker compose -p "$service" -f "/data/coolify/services/$service/docker-compose.yml")
tip() { git ls-remote --exit-code "$remote" refs/heads/prod | cut -f1; }
sha=$(tip)
[[ $sha =~ ^[a-f0-9]{40}$ ]] || exit 1
if [[ -f deployed.sha && $(cat deployed.sha) == "$sha" ]]; then exit 0; fi
ci_status() {
  curl --max-time 25 -fsS "https://api.github.com/repos/$repo/actions/workflows/339448814/runs?branch=prod&event=push&head_sha=$sha&per_page=1" |
    python3 -c '
import json, sys
runs=json.load(sys.stdin)["workflow_runs"]
if not runs:
    print("waiting")
else:
    r=runs[0]
    if (r["head_branch"],r["head_sha"],r["event"],r["head_repository"]["full_name"],r["path"]) != ("prod",sys.argv[1],"push",sys.argv[2],".github/workflows/ci.yml"):
        raise SystemExit("Unexpected CI source")
    print(r["conclusion"] if r["status"]=="completed" else "waiting")
' "$sha" "$repo"
}
# The owner's default since 2026-12-22: with the file release-now here, a push is released while
# its checks still run. Checks that already failed always stop it. Remove the file to wait again.
may_release() { [[ $1 == success || ( $1 == waiting && -e release-now ) ]]; }
status=$(ci_status)
echo "prod $sha CI $status"
may_release "$status" || exit 0
[[ ${1:-} != --check ]] || exit 0
[[ ! -e paused && ! -e failed-"$sha" ]] || exit 0
[[ $(docker inspect sf-review-db --format '{{range .Mounts}}{{.Name}}{{end}}') == sf-review-postgres ]]
# Behind Coming Soon nobody should be able to order. Once the store is open (preview/open), taking orders is the office's own switch.
[[ -e preview/open || $(docker exec sf-review-db psql -X -U sf -d sf -Atc "select shop_orders_open from site_settings where id='default'") == f ]]
[[ $(df --output=avail -k /opt/sf | tail -1) -gt 12582912 ]]
work=$(mktemp -d /opt/sf/release.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
git clone --depth 1 --single-branch --branch prod "$remote" "$work/src"
src="$work/src"
[[ $(git -C "$src" rev-parse HEAD) == "$sha" ]] || exit 0
# Review new migrations separately. Do not change the database in a code release.
docker exec sf-review-db psql -X -U sf -d sf -Atc 'select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null' | LC_ALL=C sort >"$work/applied"
find "$src/apps/api/prisma/migrations" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | LC_ALL=C sort >"$work/required"
diff -u "$work/applied" "$work/required" || { echo 'Migration review required'; exit 1; }
apps=(sf-api sf-shop sf-office)
# Coolify builds and starts each app, so every release has its own page, log and history there.
deploy() {
  local app=$1 commit=$2 rollback=${3:-0} id state
  id=$(docker exec -e APP_NAME="$app" -e SHA="$commit" -e ROLLBACK="$rollback" coolify \
    php artisan tinker --execute "$(cat coolify-deploy.php)" | sed -n 's/.*deployment=\([a-z0-9]*\).*/\1/p')
  [[ -n $id ]] || { echo "$app was not queued"; return 1; }
  echo "$app deployment $id"
  for _ in {1..480}; do
    state=$(docker exec coolify-db psql -X -U coolify -d coolify -Atc "select status from application_deployment_queues where deployment_uuid='$id'")
    case $state in
      finished) return 0 ;;
      queued|in_progress) sleep 5 ;;
      *) echo "$app deployment ended as $state"; return 1 ;;
    esac
  done
  echo "$app deployment timed out"; return 1
}
mkdir "$work/assets"
for asset in deploy/contabo/{gate.mjs,soon.html} apps/site/public/{sf-moto.svg,images/sf-email-avatar.png,images/hero-headset.png}; do
  [[ $(realpath "$src/$asset") == "$src/$asset" ]]
  install -m644 "$src/$asset" "$work/assets/"
done
mv "$work/assets/hero-headset.png" "$work/assets/hero.png"
[[ $(tip) == "$sha" && ! -e paused ]] || exit 0
may_release "$(ci_status)" || exit 0
cp -a preview "$work/previous"
previous=$(cat deployed.sha)
switched=()
gate() {
  cp "$1"/* preview/ || return 1
  "${compose[@]}" up -d --pull never --no-build --force-recreate sf-gate || return 1
  for attempt in {1..15}; do
    sleep 5
    python3 check.py && return 0
  done
  return 1
}
restore() {
  trap - ERR INT TERM
  touch "failed-$sha"
  echo "Restoring previous release"
  for app in "${switched[@]}"; do deploy "$app" "$previous" 1 || echo "$app rollback needs attention"; done
  gate "$work/previous" || echo "Rollback needs attention"
  exit 1
}
trap restore ERR INT TERM
# One at a time: two builds together can use up the server's memory.
for app in "${apps[@]}"; do
  switched+=("$app")
  # A dropped download fails a whole build (2026-12-22), so a failed one gets a second try.
  deploy "$app" "$sha" || { echo "Trying $app again"; deploy "$app" "$sha"; } || false
done
gate "$work/assets" || false
trap - ERR INT TERM
echo "$sha" >deployed.sha
# Only the three running images stay on the server (owner 2026-12-22): older copies go once the new ones passed.
for app in "${apps[@]}"; do
  id=$(docker exec coolify-db psql -X -U coolify -d coolify -Atc "select uuid from applications where name='$app'")
  [[ $id =~ ^[a-z0-9]{20,}$ ]] || continue
  docker images "$id" --format '{{.Repository}}:{{.Tag}}' | grep -v ":$sha$" | xargs -r docker rmi || echo "Old $app images left behind"
done
echo "Deployed $sha"
