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
  docker pull -q "$image:$app-$sha"
  [[ $(docker inspect "$image:$app-$sha" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$sha" ]] ||
    { echo "$app is not built from $sha"; exit 1; }
done
for app in "${apps[@]}"; do
  old=$(docker images -q "sf-practice-$app")
  docker tag "$image:$app-$sha" "sf-practice-$app"
  docker rmi "$image:$app-$sha" >/dev/null
  docker compose -p sf-practice up -d "practice-$app" 2>&1 | tail -1
  # The live API's image can carry the old practice name too; docker refuses to remove one in use.
  [[ -z $old || $old == "$(docker images -q "sf-practice-$app")" ]] || docker rmi "$old" >/dev/null 2>&1 || true
done
echo "$sha" > built.sha
echo "PULLED $sha"
