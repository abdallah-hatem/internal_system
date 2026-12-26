#!/usr/bin/env bash
# The database of a CI job: scripts/ci-postgres.sh <database name>. GitHub's machines only.
#
# A step of ours and not a `services:` entry, because that names one source and fails the whole job when the source has had
# enough of GitHub's shared addresses (Docker Hub 429, then "Data limit exceeded" at Amazon's mirror, twice on 2026-12-26).
# The same official image, from the first of three that gives it. Leaves its id in DB_CONTAINER for the later steps.
set -euo pipefail
NAME=${1:?database name}
IMAGE=
for from in public.ecr.aws/docker/library mirror.gcr.io/library docker.io/library; do
  for try in 1 2; do
    if docker pull -q "$from/postgres:16-alpine"; then IMAGE="$from/postgres:16-alpine"; break 2; fi
    echo "::warning::$from did not give the database image (try $try)"
    sleep "${CI_POSTGRES_PAUSE:-3}"
  done
done
[ -n "$IMAGE" ] || { echo "::error::no source gave the database image"; exit 1; }
ID=$(docker run -d -p 5432:5432 -e "POSTGRES_DB=$NAME" -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres "$IMAGE")
echo "DB_CONTAINER=$ID" >> "$GITHUB_ENV"
# Over TCP: while the image sets itself up it answers on its socket only, and then restarts.
for _ in $(seq 1 60); do
  if docker exec "$ID" pg_isready -q -h 127.0.0.1 -U postgres -d "$NAME"; then echo "ready: $IMAGE"; exit 0; fi
  sleep 1
done
docker logs "$ID"
echo "::error::the database did not start"
exit 1
