#!/usr/bin/env bash
# Puts the images GitHub built (.github/workflows/images.yml) on the practice shop. build.sh is the
# other way, on this server. Nothing changes until all three have arrived and name the right commit.
set -euo pipefail
cd /opt/sf-practice
sha=${1:-$(git ls-remote --exit-code https://github.com/abdallah-hatem/internal_system.git refs/heads/practice-build | cut -f1)}
[[ $sha =~ ^[a-f0-9]{40}$ ]] || { echo 'Not a commit'; exit 1; }
image=ghcr.io/abdallah-hatem/sf-practice
apps=(api shop office)
for app in "${apps[@]}"; do
  # This server's downloads drop now and then (2026-12-23). What already arrived is kept between tries.
  for try in 1 2 3 4; do
    docker pull -q "$image:$app-$sha" && break
    [[ $try -lt 4 ]] || { echo "$app did not arrive"; exit 1; }
    echo "again: try $try failed"; sleep $((try * 5))
  done
  [[ $(docker inspect "$image:$app-$sha" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$sha" ]] ||
    { echo "$app is not built from $sha"; exit 1; }
done
for app in "${apps[@]}"; do
  old=$(docker images -q "sf-practice-$app")
  docker tag "$image:$app-$sha" "sf-practice-$app"
  docker rmi "$image:$app-$sha" >/dev/null
  docker compose -p sf-practice up -d "practice-$app" 2>&1 | tail -1
  # The old practice API may be the live API's image under a second name: remove only one left with no name.
  if [[ -n $old && -z $(docker inspect "$old" --format '{{join .RepoTags " "}}') ]]; then docker rmi "$old" >/dev/null || true; fi
done
echo "$sha" > built.sha
echo "PULLED $sha"
