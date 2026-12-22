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
status=$(ci_status)
echo "prod $sha CI $status"
[[ $status == success ]] || exit 0
[[ ${1:-} != --check ]] || exit 0
[[ ! -e paused && ! -e failed-"$sha" ]] || exit 0
[[ $(docker inspect sf-review-db --format '{{range .Mounts}}{{.Name}}{{end}}') == sf-review-postgres ]]
[[ $(docker exec sf-review-db psql -X -U sf -d sf -Atc "select shop_orders_open from site_settings where id='default'") == f ]]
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
apps=(api site web)
for app in "${apps[@]}"; do
  args=(--target api)
  if [[ $app != api ]]; then
    host=sfmotostore.com
    if [[ $app == web ]]; then host=admin.sfmotostore.com; fi
    args=(--target ui --build-arg NEXT_PUBLIC_MEDIA_URL=https://media.sfmotostore.com --build-arg "APP=$app" --build-arg "NEXT_PUBLIC_API_URL=https://$host/api/v1" --build-arg NEXT_PUBLIC_SITE_URL=https://sfmotostore.com)
  fi
  docker build -f "$src/deploy/contabo/Dockerfile" "${args[@]}" --label "org.opencontainers.image.revision=$sha" -t "localhost/sf-$app:$sha" "$src"
done
mkdir "$work/assets"
for asset in deploy/contabo/{gate.mjs,soon.html} apps/site/public/{sf-moto.svg,images/sf-email-avatar.png,images/hero-headset.png}; do
  [[ $(realpath "$src/$asset") == "$src/$asset" ]]
  install -m644 "$src/$asset" "$work/assets/"
done
mv "$work/assets/hero-headset.png" "$work/assets/hero.png"
[[ $(tip) == "$sha" && $(ci_status) == success && ! -e paused ]] || exit 0
cp -a preview "$work/previous"
for app in "${apps[@]}"; do
  docker tag "$(docker inspect "sf-$app-$service" --format '{{.Image}}')" "localhost/sf-$app:previous"
done
activate() {
  local version=$1 assets=$2
  for app in "${apps[@]}"; do
    docker tag "localhost/sf-$app:$version" "localhost/sf-$app:20261221" || return 1
  done
  cp "$assets"/* preview/ || return 1
  "${compose[@]}" up -d --pull never --no-build --force-recreate sf-api sf-web sf-site sf-gate || return 1
  for attempt in {1..15}; do
    sleep 5
    python3 check.py && return 0
  done
  return 1
}
trap 'trap - ERR INT TERM; touch "failed-$sha"; echo "Restoring previous release"; activate previous "$work/previous" || echo "Rollback needs attention"; exit 1' ERR INT TERM
activate "$sha" "$work/assets" || false
trap - ERR INT TERM
echo "$sha" >deployed.sha
# Only the three running images stay on the server (owner 2026-12-22): older copies go once the new ones passed.
docker images 'localhost/sf-*' --format '{{.Repository}}:{{.Tag}}' | grep -E '^localhost/sf-(api|site|web):' | grep -v ':20261221$' | xargs -r docker rmi || echo "Old images left behind"
echo "Deployed $sha"
