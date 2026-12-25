#!/usr/bin/env bash
# Brings the practice shop to a version: its database's new columns, the API image, and a fresh build of its shop and
# office. Its orders, products and settings stay. Run on the server:
#   bash /opt/sf-practice/update.sh          the version that is live
#   bash /opt/sf-practice/update.sh <sha>    a branch that is not live yet, whose files were sent to ./src (docs/deployment.md)
set -euo pipefail
cd /opt/sf-practice
branch=${1:-}
if [[ $branch ]]; then
  [[ -f src/deploy/contabo/Dockerfile ]] || { echo 'Send the files to /opt/sf-practice/src first'; exit 1; }
  version=$branch
else
  version=$(cat /opt/sf/deployed.sha)
  live_api=$(docker ps --format '{{.Image}}' | grep "^6nriqfuqq6.*:$version$") || { echo 'The live API is not on the deployed commit: a release is running'; exit 1; }
fi
# From what is running, not from the names: a release that clears its old images takes the API's name with them.
for app in api shop office; do
  docker tag "$(docker inspect -f '{{.Image}}' "$(docker compose -p sf-practice ps -q "practice-$app")")" "sf-practice-$app:before"
done
back() {
  echo 'FAILED: putting the version before back (new columns stay, the old version ignores them)'
  for app in api shop office; do docker tag "sf-practice-$app:before" "sf-practice-$app"; done
  docker compose -p sf-practice up -d --force-recreate --no-deps practice-api practice-shop practice-office 2>&1 | tail -3
}
trap back ERR
answers() { # service, port, path
  for _ in $(seq 1 40); do
    docker compose -p sf-practice exec -T practice-gate node -e "fetch('http://$1:$2$3',{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))" && { echo "$1 answers"; return 0; }
    sleep 3
  done
  echo "$1 does not answer"; return 1
}
# Everything is built before anything changes.
bash build.sh "$branch"
[[ $(cat built.sha) == "$version" ]] || { echo 'A newer version was pushed meanwhile: run this again once it is live'; false; }
[[ $branch ]] || docker tag "$live_api" sf-practice-api
docker run --rm --network sf-practice_inside -v /opt/sf-practice/api.env:/run/keys:ro --entrypoint sh sf-practice-api \
  -c 'node --env-file=/run/keys node_modules/prisma/build/index.js migrate deploy' 2>&1 | tail -6
docker compose -p sf-practice up -d --force-recreate --no-deps practice-api 2>&1 | tail -1
answers practice-api 3001 /api/v1/public/shop/config
docker compose -p sf-practice up -d --force-recreate --no-deps practice-shop practice-office 2>&1 | tail -2
answers practice-shop 3000 /en
answers practice-office 3000 /en/login
trap - ERR
for app in api shop office; do docker rmi "sf-practice-$app:before" >/dev/null || true; done
echo "UPDATED $version"
