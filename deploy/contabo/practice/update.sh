#!/usr/bin/env bash
# Brings the practice shop to the version that is live: its database's new columns, the live API image, and a fresh
# build of its shop and office. Its orders, products and settings stay. Run on the server: bash /opt/sf-practice/update.sh
set -euo pipefail
cd /opt/sf-practice
live=$(cat /opt/sf/deployed.sha)
api=$(docker ps --format '{{.Image}}' | grep "^6nriqfuqq6.*:$live$") || { echo 'The live API is not on the deployed commit: a release is running'; exit 1; }
for app in api shop office; do docker tag "sf-practice-$app" "sf-practice-$app:before"; done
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
docker run --rm --network sf-practice_inside -v /opt/sf-practice/api.env:/run/keys:ro --entrypoint sh "$api" \
  -c 'node --env-file=/run/keys node_modules/prisma/build/index.js migrate deploy' 2>&1 | tail -6
docker tag "$api" sf-practice-api
docker compose -p sf-practice up -d --force-recreate --no-deps practice-api 2>&1 | tail -1
answers practice-api 3001 /api/v1/public/shop/config
bash build.sh
[[ $(cat built.sha) == "$live" ]] || { echo 'A newer version was pushed meanwhile: run this again once it is live'; false; }
docker compose -p sf-practice up -d --force-recreate --no-deps practice-shop practice-office 2>&1 | tail -2
answers practice-shop 3000 /en
answers practice-office 3000 /en/login
trap - ERR
for app in api shop office; do docker rmi "sf-practice-$app:before" >/dev/null || true; done
echo "UPDATED $live"
