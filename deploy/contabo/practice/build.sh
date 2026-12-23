#!/usr/bin/env bash
# Builds the practice shop and office. Waits for a live release: two builds together can use up the memory.
set -euo pipefail
cd /opt/sf-practice
exec 9>/opt/sf/release.lock
flock 9
rm -rf /opt/sf-practice/src
git clone -q --depth 1 --branch prod https://github.com/abdallah-hatem/internal_system.git src
build() { docker build -q -f src/deploy/contabo/Dockerfile --target ui --build-arg APP=$1 --build-arg NEXT_PUBLIC_API_URL=https://$2/api/v1 --build-arg NEXT_PUBLIC_SITE_URL=https://practice.sfmotostore.com --build-arg IMAGE_HOSTS=practice.sfmotostore.com -t $3 src; }
build site practice.sfmotostore.com sf-practice-shop
build web practice-admin.sfmotostore.com sf-practice-office
git -C src rev-parse HEAD > built.sha
rm -rf /opt/sf-practice/src
echo BUILT
