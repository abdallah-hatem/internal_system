#!/usr/bin/env bash
# Builds the practice shop and office from `prod`, or from a branch's files already in ./src when given its commit; then
# the API too, which has no live image. Waits for a live release: two builds together can use up the memory.
set -euo pipefail
cd /opt/sf-practice
branch=${1:-}
exec 9>/opt/sf/release.lock
flock 9
if [[ ! $branch ]]; then
  rm -rf /opt/sf-practice/src
  git clone -q --depth 1 --branch prod https://github.com/abdallah-hatem/internal_system.git src
fi
ui() { docker build -q -f src/deploy/contabo/Dockerfile --target ui --build-arg APP=$1 --build-arg NEXT_PUBLIC_API_URL=https://$2/api/v1 --build-arg NEXT_PUBLIC_SITE_URL=https://practice.sfmotostore.com --build-arg IMAGE_HOSTS=practice.sfmotostore.com -t $3 src; }
[[ ! $branch ]] || docker build -q -f src/deploy/contabo/Dockerfile --target api -t sf-practice-api src
ui site practice.sfmotostore.com sf-practice-shop
ui web practice-admin.sfmotostore.com sf-practice-office
if [[ $branch ]]; then echo "$branch"; else git -C src rev-parse HEAD; fi > built.sha
rm -rf /opt/sf-practice/src
echo BUILT
