#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
exec 9>/run/sf-backup.lock
flock -n 9 || exit 1
db=sf-review-db
[[ $(docker inspect "$db" --format '{{range .Mounts}}{{.Name}}{{end}}') == sf-review-postgres ]]
image=$(docker inspect "$db" --format '{{.Image}}')
dir=$(mktemp -d /var/lib/sf-backup/run.XXXXXXXX)
check=sf-verify-${dir##*.}
cleanup() {
  docker rm -fv "$check" >/dev/null 2>&1 || true
  rm -rf -- "$dir"
}
trap cleanup EXIT
trap 'exit 1' TERM INT
export GNUPGHOME="$dir"
secret=/etc/sf-backup/backup.pass
remote=r2:sfmoto-contabo-backups/contabo
r2() (
  set -a
  source /etc/sf-backup/backup-r2.env
  export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare
  export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true RCLONE_CONFIG_R2_REGION=auto
  /usr/local/lib/sf-backup/rclone --config /dev/null "$@"
)
crypt() {
  gpg --batch --no-symkey-cache --pinentry-mode loopback --passphrase-file "$secret" "$@"
}
sql="select count(*) from pg_tables where schemaname='public'"
tables=$(docker exec "$db" psql -XAt -U sf -d sf -c "$sql")
(( tables >= 76 ))
name="sf-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
echo "Starting $name"
docker exec "$db" pg_dump -U sf -d sf -Fc --no-owner --no-privileges --lock-wait-timeout=30s |
  crypt --cipher-algo AES256 --compress-algo none --symmetric -o "$dir/$name"
r2 copyto --immutable "$dir/$name" "$remote/$name"
r2 copyto "$remote/$name" "$dir/download.gpg"
cmp "$dir/$name" "$dir/download.gpg"
echo "R2 round trip verified ($(stat -c %s "$dir/$name") bytes)"
# No host ports, external networking or source volumes on the restore target.
docker run -d --network none --name "$check" --label sf.restore=nightly \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" -e POSTGRES_DB=verify "$image" >/dev/null
for i in {1..60}; do
  if docker exec "$check" pg_isready -h 127.0.0.1 -U postgres -d verify >/dev/null; then break; fi
  sleep 1
done
crypt --decrypt "$dir/download.gpg" |
  docker exec -i "$check" pg_restore -U postgres -d verify --exit-on-error --no-owner --no-privileges
restored=$(docker exec "$check" psql -XAt -U postgres -d verify -c "$sql")
[[ "$restored" == "$tables" ]]
docker exec "$check" psql -XAt -U postgres -d verify -c \
  'select exists(select from users) and exists(select from products) and exists(select from _prisma_migrations) and exists(select from financial_transactions)' | grep -qx t
echo "Restore verified: $restored tables and nonempty core records"
docker rm -fv "$check" >/dev/null
r2 delete "$remote/" --max-depth 1 --include 'sf-????????T??????Z.dump.gpg' --min-age 30d
echo "$name" > /var/lib/sf-backup/latest-verified
echo "Backup complete: $name"
