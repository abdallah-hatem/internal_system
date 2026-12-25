#!/usr/bin/env bash
# Practises rebuilding the business from the off-site backup alone, beside the live server and without touching it.
#   sudo bash recovery-drill.sh          one PASS or FAIL line per check; exit 0 only when every check passed
#
# Everything restored comes from R2: the database, the settings, the pictures. The live server is only read, to
# borrow two images already on it, to print its counts beside the restored ones, and to list what it uses.
#
# What this can never do, and what stops it:
# - Change a live container, network or volume. `docker` below is a function: reading is allowed, a change needs a
#   name made by this run, and stop, restart, kill, update, cp, compose, rmi and prune are refused outright.
# - Write to the live database. live_sql is the only way to it, in a read-only session and `begin read only`.
# - Write to R2. r2() lets through listing, and copying towards this run's own folder. Nothing else.
# - Reach the world from the restored API: see "The restored API" below.
# - Show secrets or customers. Counts, file names of settings and cleaned error lines only.
set +x
set -Eeuo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
SECONDS=0

live_db=sf-review-db
live_volume=sf-review-postgres
secret=/etc/sf-backup/backup.pass
r2_env=/etc/sf-backup/backup-r2.env
rclone=/usr/local/lib/sf-backup/rclone
bucket=r2:sfmoto-contabo-backups
min_tables=76                 # the same floor as sf-backup.sh
margin_kb=$((12 * 1024 * 1024)) # release.sh needs 12 GB free to build: the drill never eats into that
min_memory_kb=$((2560 * 1024))  # the two containers below may use 2 GB between them

refuse() { echo "REFUSED  $*" >&2; exit 2; }

[[ $# == 0 ]] || refuse 'this script takes no arguments'
[[ $(uname -s) == Linux && $EUID == 0 ]] || refuse 'run it as root on the server'
for tool in docker gpg openssl flock systemctl pgrep; do
  command -v "$tool" >/dev/null || refuse "$tool is not installed"
done
for file in "$secret" "$r2_env" "$rclone"; do [[ -s $file ]] || refuse "$file is missing"; done

run=sf-drill-$(openssl rand -hex 4)
[[ $run =~ ^sf-drill-[0-9a-f]{8}$ ]] || refuse 'no drill name'
db=$run-db api=$run-api probe=$run-probe net=$run-net data=$run-data
dir=/var/tmp/$run

# Every name this run may create, change or remove.
is_ours() { [[ $1 =~ ^sf-drill-[0-9a-f]{8}-(db|api|probe|net|data)$ && $1 == "$run"-* ]]; }

docker() {
  local verb=$1 arg ours=0
  case "$verb ${2:-}" in
    'network create'|'network rm'|'volume create'|'volume rm') ;;
    'network inspect'|'volume inspect'|'network ls'|'volume ls') command docker "$@"; return ;;
    *) case $verb in
         inspect|ps|info|logs) command docker "$@"; return ;;
         create|start|run|exec|rm) ;;
         *) refuse "docker $verb is not allowed in a drill" ;;
       esac ;;
  esac
  for arg in "$@"; do
    case $arg in sf-review*|sf-gate*|sf-api*|sf-site*|sf-shop*|sf-web*|sf-office*|coolify*|*sf-uploads*) refuse 'a live name in a command that changes things' ;; esac
    if is_ours "$arg"; then ours=1; fi
  done
  (( ours )) || refuse "docker $verb without a name of this drill"
  # Removing: every name must be this run's, not only one of them.
  if [[ $verb == rm || ${2:-} == rm ]]; then
    for arg in "$@"; do
      case $arg in rm|network|volume|-*) ;; *) is_ours "$arg" || refuse 'removing something the drill did not make' ;; esac
    done
  fi
  command docker "$@"
}

# The live databases, read only twice over: the session refuses writes, and so does the transaction.
read_only() {
  printf 'begin read only;\n%s;\nrollback;\n' "$4" |
    command docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=30s' "$1" \
      psql -XqAt -v ON_ERROR_STOP=1 -U "$2" -d "$3"
}
live_sql() { read_only "$live_db" sf sf "$1"; }
coolify_sql() { read_only coolify-db coolify coolify "$1"; }
drill_sql() { docker exec "$db" psql -XqAt -v ON_ERROR_STOP=1 -U sf -d "${2:-sf}" -c "$1"; }

# As in sf-backup.sh, but it cannot upload or delete.
r2() (
  case $1 in
    lsf|size) ;;
    copy|copyto) [[ ${*: -1} == "$dir"/* ]] || refuse 'R2 is only read in a drill' ;;
    *) refuse "rclone $1 is not allowed in a drill" ;;
  esac
  set -a
  # shellcheck source=/dev/null
  source "$r2_env"
  export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare
  export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true RCLONE_CONFIG_R2_REGION=auto
  "$rclone" --config /dev/null --contimeout 30s --timeout 5m "$@"
)
decrypt() {
  gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-file "$secret" --decrypt "$1"
}

passes=0 fails=0 finished=0 line=0 recovered=
pass() { passes=$((passes + 1)); echo "PASS  $*"; }
fail() { fails=$((fails + 1)); echo "FAIL  $*"; }
note() { echo "      $*"; }
stop() { fail "$*"; exit 1; }
# The kind of error, without the values a database puts in quotes, addresses or long numbers.
why() {
  { grep -hE 'ERROR|FATAL|CRITICAL|Failed|error:|gpg:' "$1" || true; } | grep -vE 'DETAIL|CONTEXT' |
    sed -E "s/\"[^\"]*(\"|$)/…/g; s/'[^']*('|$)/…/g; s#[a-z]+://[^ ]+#(address)#g; s/[0-9]{4,}/N/g" | head -3 | sed 's/^/      /' || true
}

# Removes only what carries both this run's name and its label. Nothing else on the server matches either.
cleanup() {
  local name kind
  for name in "$api" "$probe" "$db"; do
    if [[ $(docker inspect "$name" --format '{{index .Config.Labels "sf.drill"}}' 2>/dev/null) == "$run" ]]; then
      docker rm -fv "$name" >/dev/null 2>&1 || true
    fi
  done
  for kind in "network $net" "volume $data"; do
    if [[ $(docker "${kind% *}" inspect "${kind#* }" --format '{{index .Labels "sf.drill"}}' 2>/dev/null) == "$run" ]]; then
      docker "${kind% *}" rm "${kind#* }" >/dev/null 2>&1 || true
    fi
  done
  if [[ $dir =~ ^/var/tmp/sf-drill-[0-9a-f]{8}$ && -d $dir && ! -L $dir ]]; then
    gpgconf --homedir "$dir" --kill gpg-agent >/dev/null 2>&1 || true
    rm -rf --one-file-system -- "$dir" || true
  fi
  [[ ! -e $dir && -z $(docker ps -aq --filter "label=sf.drill=$run") &&
     -z $(docker network ls -q --filter "label=sf.drill=$run") && -z $(docker volume ls -q --filter "label=sf.drill=$run") ]]
}
finish() {
  local code=$?
  trap - EXIT ERR
  trap '' INT TERM HUP PIPE
  set +e
  if (( ! finished && fails == 0 )); then fail "The drill stopped before the end (exit $code, near line $line)"; fi
  if cleanup; then pass 'Cleaned up: nothing of the drill is left'; else fail "Something named $run is still here: remove it by hand"; fi
  echo
  if [[ -n $recovered ]]; then echo "Recovery took $((recovered / 60))m $((recovered % 60))s from nothing to an answering API; the whole drill $((SECONDS / 60))m $((SECONDS % 60))s"
  else echo "No recovery: the API never answered. The drill ran $((SECONDS / 60))m $((SECONDS % 60))s"; fi
  if (( ! finished )); then echo 'The later checks did not run.'; fi
  echo "$passes passed, $fails failed"
  if (( fails == 0 && finished )); then exit 0; else exit 1; fi
}

# ── Before anything is created ────────────────────────────────────────────────────────────────────────────────────
exec 8>/run/sf-drill.lock
flock -n 8 || refuse 'another drill is running'
# Asked of systemd and the process list, never by taking their locks: holding one could make a nightly backup skip.
for job in backup release; do
  case $(systemctl show "sf-$job.service" -p ActiveState --value) in active|activating|deactivating) refuse "sf-$job is running; try again when it is done" ;; esac
  if pgrep -f "/sf-$job\.sh|/opt/sf/$job\.sh" >/dev/null; then refuse "$job is running; try again when it is done"; fi
done
[[ $(docker inspect "$live_db" --format '{{range .Mounts}}{{.Name}}{{end}}') == "$live_volume" ]] || refuse "$live_db is not the server this was written for"
[[ $(docker inspect "$live_db" --format '{{.State.Running}}') == true ]] || refuse "$live_db is not running"
(( $(awk '/^MemAvailable/{print $2}' /proc/meminfo) >= min_memory_kb )) || refuse 'under 2.5 GB of memory is free: the live apps come first'
old=$(docker ps -aq --filter label=sf.drill | wc -l)
if (( old > 0 )); then echo "Note: $old container(s) of an earlier drill are still here. This run leaves them alone."; fi

docker_root=$(docker info --format '{{.DockerRootDir}}')
room() { # room <kilobytes needed on top of the margin>
  local place free
  for place in /var/tmp "$docker_root"; do
    free=$(df --output=avail -k "$place" | tail -1)
    (( free >= margin_kb + $1 )) || refuse "not enough free disk on $place"
  done
}
room 0

db_image=$(docker inspect "$live_db" --format '{{.Image}}')
app_id=$(coolify_sql "select uuid from applications where name='sf-api'")
[[ $app_id =~ ^[a-z0-9]{20,}$ ]] || refuse 'Coolify does not know sf-api'
live_api=$(docker ps --filter "name=^$app_id" --format '{{.Names}}' | head -1)
[[ -n $live_api ]] || refuse 'the live API is not running'
api_image=$(docker inspect "$live_api" --format '{{.Image}}')
[[ $db_image =~ ^sha256:[a-f0-9]{64}$ && $api_image =~ ^sha256:[a-f0-9]{64}$ ]] || refuse 'the live images were not found'

mkdir -m 700 "$dir" || refuse "$dir could not be made"
trap finish EXIT
trap 'line=$LINENO' ERR
trap 'exit 130' INT TERM HUP PIPE
export GNUPGHOME=$dir
mkdir -p "$dir/settings" "$dir/media/public" "$dir/media/private"
echo "Drill $run"

# ── 1. The newest backup, from R2 only ────────────────────────────────────────────────────────────────────────────
r2 lsf --files-only --max-depth 1 "$bucket/contabo" >"$dir/objects" 2>"$dir/err" || { why "$dir/err"; stop 'R2 answers'; }
newest() { { grep -E "$1" "$dir/objects" || true; } | LC_ALL=C sort | tail -1; }
dump=$(newest '^sf-[0-9]{8}T[0-9]{6}Z\.dump\.gpg$')
settings=$(newest '^settings-[0-9]{8}T[0-9]{6}Z\.tar\.gz\.gpg$')
[[ -n $dump && -n $settings ]] || stop 'R2 holds a database backup and a settings backup'
when() { local s=${1#*-}; date -u -d "${s:0:4}-${s:4:2}-${s:6:2} ${s:9:2}:${s:11:2}:${s:13:2}" +%s; }
dump_at=$(when "$dump") settings_at=$(when "$settings")
age=$((($(date +%s) - dump_at) / 3600))
echo "Database backup taken $(TZ=Africa/Cairo date -d "@$dump_at" '+%Y-%m-%d %H:%M') Cairo, $age hours ago ($dump)"
echo "Settings backup taken $(TZ=Africa/Cairo date -d "@$settings_at" '+%Y-%m-%d %H:%M') Cairo ($settings)"
apart=$((settings_at - dump_at))
if (( age <= 26 && apart >= 0 && apart <= 3600 )); then pass 'The newest backup is from the last 26 hours, and its two parts are from the same night'
else fail 'The newest backup is older than 26 hours, or its database and settings are from different nights'; fi

sizes=$(r2 size --json "$bucket" 2>"$dir/err" | sed -n 's/.*"bytes": *\([0-9]*\).*/\1/p') || { why "$dir/err"; stop 'R2 tells the size of the backup'; }
[[ $sizes =~ ^[0-9]+$ ]] || stop 'R2 tells the size of the backup'
# The bucket holds thirty nights and the pictures; twice that is more than one night unpacked.
room $((sizes / 512))

r2 copyto "$bucket/contabo/$dump" "$dir/dump.gpg" 2>"$dir/err" || { why "$dir/err"; stop 'The database backup downloads'; }
r2 copyto "$bucket/contabo/$settings" "$dir/settings.gpg" 2>"$dir/err" || { why "$dir/err"; stop 'The settings backup downloads'; }
pictures=0
for part in public private; do
  # Exit 3 is "no such folder": a bucket that never held a file.
  code=0
  r2 lsf -R --files-only "$bucket/media/$part" >"$dir/list" 2>"$dir/err" || code=$?
  if (( code != 0 && code != 3 )); then why "$dir/err"; stop "The $part pictures are listed"; fi
  count=$(wc -l <"$dir/list")
  if (( count > 0 )); then
    r2 copy "$bucket/media/$part" "$dir/media/$part" 2>"$dir/err" || { why "$dir/err"; stop "The $part pictures download"; }
  fi
  [[ $(find "$dir/media/$part" -type f | wc -l) == "$count" ]] || stop "Every $part picture downloads"
  note "$count $part files"
  pictures=$((pictures + count))
done
(( pictures > 0 )) || stop 'The backup holds pictures'
decrypt "$dir/settings.gpg" 2>"$dir/err" | tar -xzf - --no-same-owner --no-same-permissions -C "$dir/settings" 2>>"$dir/err" ||
  { why "$dir/err"; stop 'The settings backup opens with the passphrase'; }
pass "Downloaded from R2 and opened: database, settings, $pictures pictures"

# ── 2. The settings ───────────────────────────────────────────────────────────────────────────────────────────────
s=$dir/settings
missing=()
need() { [[ -s $s/$1 ]] || missing+=("$1"); }
service=$(cat "$s/opt/sf/service.id" 2>/dev/null || true)
[[ $service =~ ^[a-z0-9]{20,}$ ]] || service=unknown
for file in opt/sf/{api.env,db.env,gate.env,site.env,service.id,release.sh,check.py,coolify-deploy.php} \
  data/coolify/source/.env "data/coolify/services/$service/docker-compose.yml" data/coolify/proxy/dynamic/sf-review.yaml \
  etc/sf-backup/backup-r2.env usr/local/lib/sf-backup/{sf-backup.sh,sf-backup-watch.sh} coolify.dump \
  etc/systemd/system/sf-{release,backup,backup-watch}.{service,timer} etc/systemd/system/sf-ingress.service etc/sf-ingress.nft; do
  need "$file"
done
for folder in data/coolify/ssh data/coolify/applications; do
  [[ -n $(find "$s/$folder" -type f -size +0 -print -quit 2>/dev/null) ]] || missing+=("$folder/")
done
has() { # has <file> <name>...: each is set to something. Says which is not, never what it holds.
  local file=$1 name; shift
  for name in "$@"; do
    grep -qE "^(export +)?$name=[\"']?[^\"' ]" "$s/$file" 2>/dev/null || missing+=("$name in $file")
  done
}
has opt/sf/api.env DATABASE_URL JWT_SECRET SHOP_TICKET_SECRET CRON_SECRET R2_{ACCOUNT_ID,ACCESS_KEY_ID,SECRET_ACCESS_KEY,BUCKET,PUBLIC_URL} \
  R2_PRIVATE_{BUCKET,ACCESS_KEY_ID,SECRET_ACCESS_KEY}
has opt/sf/gate.env STORE_KEY STAFF_KEY
has opt/sf/site.env SHOP_TICKET_SECRET SHOP_SESSION_SECRET
has data/coolify/source/.env APP_KEY DB_PASSWORD
if (( ${#missing[@]} == 0 )); then pass 'The settings hold every file and key they are meant to'
else fail "The settings are missing ${#missing[@]}:"; printf '      %s\n' "${missing[@]}"; fi

# What the running containers mount from the server's disk, and what the saved system units read: is it saved too?
{
  for name in $(docker network inspect sf-review --format '{{range .Containers}}{{.Name}} {{end}}'); do
    [[ $name != sf-drill-* ]] || continue
    docker inspect "$name" --format '{{range .Mounts}}{{if eq .Type "bind"}}{{println .Source}}{{end}}{{end}}'
  done
  { grep -hoE '/(etc|opt|usr/local|data)/[A-Za-z0-9_./-]+' "$s"/etc/systemd/system/sf-*.service || true; }
} | sed '/^$/d' | LC_ALL=C sort -u >"$dir/used"
unsaved=0
while read -r path; do
  [[ ! -e $s$path && -f $path || ! -e $s$path && -d $path ]] || continue
  case $path in
    /opt/sf) ;; # a working folder: its files are named one by one above
    /opt/sf/preview|/opt/sf/health.mjs) note "$path is not in the backup; it comes from the public repository" ;;
    *) unsaved=$((unsaved + 1)); note "$path is used by the server and is in no backup" ;;
  esac
done <"$dir/used"
note 'By design not in the backup: backup.pass. Without a copy of it kept elsewhere, none of this opens.'
if (( unsaved == 0 )); then pass 'Every other file the running server uses is saved'; else fail "$unsaved file(s) the server uses are saved nowhere"; fi

# ── 3. The database, in a container of its own ────────────────────────────────────────────────────────────────────
# --internal: Docker gives this network no way out and nothing outside a way in. "isolated" (Docker 28) also takes
# away the server's own address on it; an older Docker does not know the word, and then the plain form is used.
if ! docker network create --internal --label "sf.drill=$run" -o com.docker.network.bridge.gateway_mode_ipv4=isolated "$net" >/dev/null 2>&1; then
  docker network create --internal --label "sf.drill=$run" "$net" >/dev/null
  note 'This Docker has no isolated gateway mode; the network is internal only'
fi
[[ $(docker network inspect "$net" --format '{{.Internal}}') == true ]] || stop 'The drill network is closed'
docker volume create --label "sf.drill=$run" "$data" >/dev/null
password=$(openssl rand -hex 32)
printf 'POSTGRES_USER=sf\nPOSTGRES_DB=sf\nPOSTGRES_PASSWORD=%s\n' "$password" >"$dir/db.env"
docker create --name "$db" --label "sf.drill=$run" --network "$net" --restart no --memory 1g --cpus 1 \
  --env-file "$dir/db.env" -v "$data:/var/lib/postgresql" "$db_image" >/dev/null
docker start "$db" >/dev/null
ready=0
for _ in {1..60}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U sf -d sf >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
(( ready )) || stop 'The empty database starts'
decrypt "$dir/dump.gpg" 2>"$dir/gpg.err" |
  docker exec -i "$db" pg_restore -U sf -d sf --exit-on-error --no-owner --no-privileges 2>"$dir/err" ||
  { why "$dir/gpg.err"; why "$dir/err"; stop 'The database restores without an error'; }
version='show server_version_num'
restored_major=$(($(drill_sql "$version") / 10000)) live_major=$(($(live_sql "$version") / 10000))
if (( restored_major == live_major )); then pass "The database restored without an error, on PostgreSQL $restored_major like the live one"
else fail "Restored on PostgreSQL $restored_major, the live one is $live_major"; fi

tables=$(drill_sql "select count(*) from pg_tables where schemaname='public'")
live_tables=$(live_sql "select count(*) from pg_tables where schemaname='public'" || echo '?')
# Names as in schema.prisma: sales orders are sale_orders, ledger entries financial_transactions, cycles import_cycles.
names=(customers sale_orders payments financial_transactions import_cycles file_assets)
counts=
for table in "${names[@]}"; do counts+="${counts:+ union all }select '$table', count(*) from $table"; done
drill_sql "$counts" >"$dir/restored"
live_sql "$counts" >"$dir/live" 2>/dev/null || { : >"$dir/live"; fail 'The live counts could be read for comparison'; }
of() { sed -n "s/^$2|//p" "$1"; }
empty=0
printf '      %-24s %9s %9s\n' "" restored 'live now' tables "$tables" "$live_tables"
for table in "${names[@]}"; do
  count=$(of "$dir/restored" "$table") now=$(of "$dir/live" "$table")
  [[ $count =~ ^[1-9][0-9]*$ ]] || empty=$((empty + 1))
  printf '      %-24s %9s %9s\n' "$table" "${count:-?}" "${now:-?}"
done
note "Small differences are what was entered since the backup, $age hours ago"
if (( empty == 0 && tables >= min_tables )); then pass "$tables tables, and none of the six main ones is empty"
else fail "$tables tables (at least $min_tables expected), $empty of the six main ones empty"; fi

# ── 4. The pictures ───────────────────────────────────────────────────────────────────────────────────────────────
# Which bucket a name belongs to is decided as in r2.ts and r2-private.ts. A name that fits neither was kept on the
# server's own disk, which no backup covers.
uuid='[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}'
compare() { # compare <what> <query giving "name|bytes">; bytes are empty when the database does not know them
  local key bytes file total=0 gone=0 wrong=0 disk=0
  drill_sql "$2" >"$dir/keys"
  while IFS='|' read -r key bytes; do
    total=$((total + 1))
    if [[ $key =~ ^products/[a-f0-9-]{36}/[a-f0-9-]{36}-(original|card|thumb)\.webp$ || $key =~ ^banners/[a-f0-9-]{36}\.webp$ ]]; then file=$dir/media/public/$key
    elif [[ $key =~ ^shop-proofs/$uuid/$uuid\.(jpg|png|webp|heic|pdf)$ || $key =~ ^product-requests/$uuid/$uuid-(original|card|thumb)\.webp$ ]]; then file=$dir/media/private/$key
    else disk=$((disk + 1)); continue; fi
    if [[ ! -s $file ]]; then gone=$((gone + 1))
    elif [[ -n $bytes && $(stat -c %s "$file") != "$bytes" ]]; then wrong=$((wrong + 1)); fi
  done <"$dir/keys"
  if (( gone + wrong + disk == 0 )); then pass "$1: all $total have their file in the backup, at the right size"
  else fail "$1: of $total, $gone have no file in the backup, $wrong have a file of another size, $disk were only on the server's disk"; fi
}
compare 'Picture records' "select object_key, size_bytes from file_assets"
compare 'Payment screenshots' "select object_key, size_bytes from shop_payment_proofs"
compare 'Home page banners' "select 'banners/' || (b->>'imageId') || '.webp', '' from site_settings,
  jsonb_array_elements(case when jsonb_typeof(shop_banners::jsonb) = 'array' then shop_banners::jsonb else '[]'::jsonb end) b"

# ── 5. Coolify's own records, which know how to build and start the three apps ────────────────────────────────────
if docker exec "$db" createdb -U sf panel 2>"$dir/err" &&
  docker exec -i "$db" pg_restore -U sf -d panel --exit-on-error --no-owner --no-privileges <"$s/coolify.dump" 2>"$dir/err" &&
  [[ $(drill_sql "select count(distinct name) from applications where name in ('sf-api','sf-shop','sf-office')" panel 2>/dev/null) == 3 ]]; then
  pass "Coolify's database restores and knows the API, the store and the office"
else why "$dir/err"; fail "Coolify's database restores and knows the API, the store and the office"; fi

# ── 6. The restored API ───────────────────────────────────────────────────────────────────────────────────────────
# Why it cannot touch the real world. Any one of these would do; all of them hold.
# - Network: only the internal drill network, shared with nothing but the throwaway database. No default route, so no
#   request leaves: no push, email, AI or R2 call can arrive. No published port, no Traefik label and no shared
#   network with Traefik or the gateway, so nobody reaches it either. Proved by the probe before it is given a secret.
# - Settings: a new file holds only the names in `keep` from the restored api.env. Every other line is left out, so a
#   setting added later is off here until someone lists it. What each missing one switches off:
#     R2_*, R2_PRIVATE_*      storage.ts falls back to the disk, which here is the restored pictures, read-only
#     VAPID_*                 push.service.ts sends no phone alert
#     SHOP_EMAIL_*            shop-email.service.ts sends no email
#     AI_*                    ai-provider.ts has no provider to call
#     CRON_SECRET             jobs.controller.ts refuses every /jobs call, the missed-backup alert included
#   WhatsApp needs nothing: the app only builds WhatsApp links for a person to press.
# - Scheduled jobs: the three @Cron sweeps (holds, shop orders, overdue payments) have no off switch in the app, so
#   no-jobs.cjs is loaded first and empties the scheduler. If it cannot, the API does not start.
cat >"$dir/no-jobs.cjs" <<'JS'
const { SchedulerOrchestrator } = require(process.cwd() + '/node_modules/@nestjs/schedule/dist/scheduler.orchestrator.js');
for (const mount of ['mountCron', 'mountIntervals', 'mountTimeouts']) {
  if (typeof SchedulerOrchestrator.prototype[mount] !== 'function') throw new Error('The scheduler changed: ' + mount);
  SchedulerOrchestrator.prototype[mount] = () => {};
}
console.log('sf-drill: scheduled jobs are off');
JS
keep='JWT_SECRET|JWT_EXPIRATION|SHOP_TICKET_SECRET|WEB_ORIGIN|STORE_ORIGIN|PUBLIC_BASE_URL|BUSINESS_TIMEZONE'
# A value over several lines would be cut in half by the filter: better to say so.
if grep -qvE '^[[:space:]]*(#.*)?$|^(export +)?[A-Za-z_][A-Za-z0-9_]*=' "$s/opt/sf/api.env"; then stop 'The restored api.env has one setting per line'; fi
{
  grep -E "^(export +)?($keep)=" "$s/opt/sf/api.env" || true
  printf 'NODE_ENV=production\nPORT=3001\nDATABASE_URL=postgresql://sf:%s@%s:5432/sf\n' "$password" "$db"
  printf '%s=\n' R2_{ACCOUNT_ID,ACCESS_KEY_ID,SECRET_ACCESS_KEY,BUCKET,PUBLIC_URL} R2_PRIVATE_{BUCKET,ACCESS_KEY_ID,SECRET_ACCESS_KEY} \
    VAPID_{PUBLIC_KEY,PRIVATE_KEY,SUBJECT} SHOP_EMAIL_{API_KEY,FROM} AI_{PROVIDER,API_KEY,MODEL,BASE_URL} CRON_SECRET
} >"$dir/api.env"
if grep -qE "$live_db|^(export +)?(R2_|VAPID_|SHOP_EMAIL_|AI_|CRON_)[A-Z_]*=." "$dir/api.env"; then stop 'The drill settings hold nothing that reaches the real world'; fi
chmod 400 "$dir/api.env" "$dir/no-jobs.cjs"
chown -R 1000:1000 "$dir/api.env" "$dir/no-jobs.cjs" "$dir/media/public" # the image's user; the folder above stays root's

# The same image on the same network, with no settings at all, tries to get out. It must reach the throwaway database
# (so the test means something) and nothing else.
if docker run --rm --name "$probe" --label "sf.drill=$run" --network "$net" --memory 256m --cap-drop ALL \
  --security-opt no-new-privileges --entrypoint node "$api_image" -e '
const net = require("net"), dns = require("dns").promises, fs = require("fs");
const reach = (host, port) => new Promise(done => {
  const s = net.connect({ host, port, timeout: 5000 });
  s.on("connect", () => { s.destroy(); done(true); }).on("timeout", () => { s.destroy(); done(false); }).on("error", () => done(false));
});
const within = p => Promise.race([p, new Promise(done => setTimeout(done, 8000, false))]);
const known = host => within(dns.lookup(host).then(() => true, () => false));
(async () => {
  const v4 = fs.readFileSync("/proc/net/route", "utf8").split("\n").slice(1).some(l => l.split(/\s+/)[1] === "00000000");
  let v6 = "";
  try { v6 = fs.readFileSync("/proc/net/ipv6_route", "utf8"); } catch {}
  const six = v6.split("\n").map(l => l.trim().split(/\s+/)).some(f => /^0{32}$/.test(f[0]) && f[1] === "00" && f[9] !== "lo");
  const wrong = [];
  if (!await reach(process.argv[1], 5432)) wrong.push("the drill database is out of reach");
  if (v4 || six) wrong.push("there is a route out");
  if (await within(reach("example.com", 443))) wrong.push("the internet answers");
  for (const host of ["sf-review-db", "sf-gate", "coolify-db"]) if (await known(host)) wrong.push(host + " is known here");
  console.log(wrong.join("; ") || "closed");
  process.exit(wrong.length ? 1 : 0);
})();' "$db" >"$dir/probe" 2>/dev/null; then
  pass 'The drill network is closed: no internet, no live database, no gateway'
else
  note "$(head -c 300 "$dir/probe")"
  stop 'The drill network is closed: no internet, no live database, no gateway'
fi

docker create --name "$api" --label "sf.drill=$run" --network "$net" --restart no --memory 1g --cpus 1 --no-healthcheck \
  --cap-drop ALL --security-opt no-new-privileges \
  -v "$dir/api.env:/run/keys:ro" -v "$dir/no-jobs.cjs:/run/no-jobs.cjs:ro" -v "$dir/media/public:/srv/apps/api/uploads:ro" \
  --entrypoint node "$api_image" --env-file=/run/keys -r /run/no-jobs.cjs dist/src/main.js >/dev/null
# Looked at once more before it runs.
[[ $(docker inspect "$api" --format '{{len .HostConfig.PortBindings}} {{.HostConfig.PublishAllPorts}} {{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}') == "0 false $net " ]] ||
  stop 'The restored API has no open port and one network'
others=$(docker inspect "$api" --format '{{range .Mounts}}{{println .Source}}{{end}}' | sed '/^$/d' | grep -cv "^$dir/" || true)
[[ $others == 0 ]] || stop 'The restored API sees only the restored files'
docker start "$api" >/dev/null

ask() { # ask <path>: prints the status and the size of the answer. Never the answer.
  docker exec "$api" node -e '
fetch("http://127.0.0.1:3001/api/v1" + process.argv[1], { headers: { "x-forwarded-proto": "https" }, redirect: "manual", signal: AbortSignal.timeout(10000) })
  .then(async r => console.log(r.status, (await r.arrayBuffer()).byteLength), () => console.log("0 0"))' "$1" 2>/dev/null || echo '0 0'
}
answer='0 0'
for _ in {1..60}; do
  answer=$(ask /public/shop/config) # the same address Coolify's own health check asks; it reads the database
  [[ $answer != 200\ * ]] || break
  [[ $(docker inspect "$api" --format '{{.State.Running}}') == true ]] || break
  sleep 2
done
docker logs "$api" >"$dir/api.log" 2>&1 || true
drill_sql 'select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null' | LC_ALL=C sort >"$dir/applied"
if docker exec "$api" ls -1 prisma/migrations 2>/dev/null | grep -v '\.toml$' | LC_ALL=C sort >"$dir/required"; then
  pending=$(LC_ALL=C comm -13 "$dir/applied" "$dir/required" | wc -l)
  if (( pending > 0 )); then note "$pending database change(s) were released after the backup: a real recovery runs 'prisma migrate deploy' first"; fi
fi
if [[ $answer == 200\ * ]]; then
  recovered=$SECONDS
  pass 'The restored API reports healthy, with the restored settings and database'
else
  note "Last answer: ${answer% *}. Kinds of error in its log:"
  { grep -oE '[A-Za-z]*Error\b|\bP[0-9]{4}\b|\bE[A-Z]{5,}\b' "$dir/api.log" || true; } | sort | uniq -c | sort -rn | head -5
  stop 'The restored API reports healthy, with the restored settings and database'
fi
if grep -q 'sf-drill: scheduled jobs are off' "$dir/api.log"; then pass 'Its scheduled jobs are off'; else stop 'Its scheduled jobs are off'; fi
connections=$(drill_sql "select count(*) from pg_stat_activity where datname='sf' and client_addr is not null and pid <> pg_backend_pid()")
if (( connections > 0 )); then pass 'It is connected to the throwaway database'; else fail 'It is connected to the throwaway database'; fi
if [[ $(ask /customers) == 401\ * ]]; then pass 'It still asks for a login before showing customers'; else fail 'It still asks for a login before showing customers'; fi
# One product picture all the way: the record from the restored database, the bytes from the restored pictures.
drill_sql "select object_key, size_bytes from file_assets where product_id is not null and variant = 'ORIGINAL' order by created_at limit 1" >"$dir/one"
key='' bytes=''
IFS='|' read -r key bytes <"$dir/one" || true
if [[ -n $key && $(ask "/portal/images/$key") == "200 $bytes" ]]; then pass 'It serves a product picture from the backup'
else fail 'It serves a product picture from the backup'; fi

finished=1
