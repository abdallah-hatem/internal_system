#!/usr/bin/env bash
# Tells the partners' phones when the night's backup did not finish (owner 2026-12-23).
set -Eeuo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Written last by sf-backup.sh, once everything is uploaded and checked.
if [[ -n $(find /var/lib/sf-backup/latest-verified -mmin -1560 2>/dev/null) ]]; then echo 'Backup is fresh'; exit 0; fi
echo 'No checked backup in 26 hours'
id=$(docker exec coolify-db psql -X -U coolify -d coolify -Atc "select uuid from applications where name='sf-api'")
[[ $id =~ ^[a-z0-9]{20,}$ ]]
api=$(docker ps --filter "name=^$id" --format '{{.Names}}' | head -1)
docker exec "$api" node --env-file=/run/keys -e '
fetch("http://127.0.0.1:3001/api/v1/jobs/backup-missed",{headers:{authorization:"Bearer "+process.env.CRON_SECRET,"x-forwarded-proto":"https"}})
  .then(async r=>{console.log(r.status,await r.text());process.exit(r.ok?0:1)},e=>{console.error(e.message);process.exit(1)})'
