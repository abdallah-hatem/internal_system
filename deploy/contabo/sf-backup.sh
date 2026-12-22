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
# What the database does not hold (owner 2026-12-23): the server's settings, and the pictures.
settings="settings-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.gpg"
docker exec coolify-db pg_dump -U coolify -d coolify -Fc --no-owner --no-privileges >"$dir/coolify.dump"
tar -czf - -C / opt/sf/api.env opt/sf/db.env opt/sf/gate.env opt/sf/site.env opt/sf/service.id \
  opt/sf/release.sh opt/sf/check.py opt/sf/coolify-deploy.php data/coolify/source/.env data/coolify/services \
  data/coolify/applications data/coolify/proxy/dynamic data/coolify/ssh etc/sf-backup/backup-r2.env etc/sf-ingress.nft \
  usr/local/lib/sf-backup/sf-backup.sh usr/local/lib/sf-backup/sf-backup-watch.sh \
  $(cd / && ls etc/systemd/system/sf-*.service etc/systemd/system/sf-*.timer) -C "$dir" coolify.dump |
  crypt --cipher-algo AES256 --compress-algo none --symmetric -o "$dir/$settings"
r2 copyto --immutable "$dir/$settings" "$remote/$settings"
r2 copyto "$remote/$settings" "$dir/settings.gpg"
crypt --decrypt "$dir/settings.gpg" | tar -tzf - >"$dir/settings.list"
for need in opt/sf/api.env data/coolify/source/.env coolify.dump; do grep -qx "$need" "$dir/settings.list"; done
echo "Settings verified: $(wc -l <"$dir/settings.list") files"
# Copied, never deleted there: a picture removed from the office by mistake is still in the backup.
media() (
  set -a
  source /opt/sf/api.env
  export RCLONE_CONFIG_PUB_TYPE=s3 RCLONE_CONFIG_PUB_PROVIDER=Cloudflare RCLONE_CONFIG_PUB_NO_CHECK_BUCKET=true
  export RCLONE_CONFIG_PUB_ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" RCLONE_CONFIG_PUB_REGION=auto
  case $1 in
    public) from=$R2_BUCKET RCLONE_CONFIG_PUB_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID RCLONE_CONFIG_PUB_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY ;;
    private) from=$R2_PRIVATE_BUCKET RCLONE_CONFIG_PUB_ACCESS_KEY_ID=$R2_PRIVATE_ACCESS_KEY_ID RCLONE_CONFIG_PUB_SECRET_ACCESS_KEY=$R2_PRIVATE_SECRET_ACCESS_KEY ;;
  esac
  r2 copy --size-only "pub:$from" "r2:sfmoto-contabo-backups/media/$1"
  r2 check --one-way --size-only "pub:$from" "r2:sfmoto-contabo-backups/media/$1"
  echo "Pictures verified ($1): $(r2 lsf -R --files-only "r2:sfmoto-contabo-backups/media/$1" | wc -l) files"
)
media public
media private
r2 delete "$remote/" --max-depth 1 --include 'settings-????????T??????Z.tar.gz.gpg' --min-age 30d
r2 delete "$remote/" --max-depth 1 --include 'sf-????????T??????Z.dump.gpg' --min-age 30d
echo "$name" > /var/lib/sf-backup/latest-verified
echo "Backup complete: $name"
