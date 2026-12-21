# Contabo PostgreSQL recovery

## What runs

On 21 December 2026 the S&F VPS started an independent systemd job for PostgreSQL 18 in `sf-review-db`, database `sf`. This is the review copy. The live office remains on Neon. Its GitHub Actions schedule, credentials, retention and objects are separate and unchanged. Review the container, volume guard, recovery test and destination if the database changes at cutover.

- `sf-backup.timer` runs at 03:15 Africa/Cairo each day. A missed trigger runs on the next timer activation. The VPS may display the time in CET. `sf-backup.service` is a one-shot unit with a 45-minute limit and no restart of the application or database.
- The script checks for the expected `sf-review-postgres` volume and at least 76 public tables. It streams a PostgreSQL custom dump into GnuPG symmetric AES256 encryption. No plaintext dump is written by the script. The archive covers the database including product image references. Image bytes, payment proof files, server configuration, roles and secrets require separate recovery plans.
- Private Cloudflare bucket `sfmoto-contabo-backups`, prefix `contabo/`, object names `sf-YYYYMMDDTHHMMSSZ.dump.gpg` in UTC. Public access is disabled. The R2 token has object read/write access to this bucket only. Never connect it to the public media domain.
- Each run downloads the uploaded object, compares it byte for byte, decrypts the downloaded copy, and restores it with fail-fast pg_restore into an isolated container using the source image. It has no network, published ports or source volume. The public table count must match and users, products, financial transactions and migration history must be nonempty. These checks detect incomplete restores but do not reconcile every record.
- Only after verification, rclone prunes matching files older than 30 days directly under this prefix. Age-based cleanup is separate from the Neon job. A failed run can leave an unverified object. Use the success log and marker. The first run had no expired objects to remove.
- The VPS account can delete these backups. This is not immutable storage. Encryption protects stored archives but a compromised VPS also holds the decryption passphrase. Keep an independent secure recovery copy of the passphrase. Losing every copy makes recovery impossible.

## Operations on the S&F VPS

Run as root. A successful one-shot returns to inactive. Check the timer, latest verified object and journal together. Investigate a marker older than 26 hours or a failed service. No external alert destination is configured.

```sh
systemctl list-timers sf-backup.timer
systemctl show sf-backup.service -p Result -p ExecMainStatus
cat /var/lib/sf-backup/latest-verified
journalctl -u sf-backup.service --since '2 days ago' --no-pager
# Run an extra backup and restore check
systemctl start sf-backup.service
```

Check disk space, Docker health, bucket permissions, the source volume and the rollback plan before changing checks. In case of interruption inspect containers with label `sf.restore=nightly` and temporary directories under `/var/lib/sf-backup/run.*`. Confirm the job has stopped before removing orphaned test resources. To pause future backups use `systemctl disable --now sf-backup.timer`. Resume with `systemctl enable --now sf-backup.timer`.

## Recovery drill

Use a trusted isolated recovery host with the backup files provisioned, the pinned rclone binary and PostgreSQL 18 tools. Pick a verified filename from the journal. Use a fresh empty database named `verify` in a disposable PostgreSQL container. Replace the two placeholder values. Never point these commands at the running office. Keep shell tracing disabled.

```bash
set -euo pipefail
umask 077
file='REPLACE_WITH_VERIFIED_FILENAME'
target='REPLACE_WITH_DISPOSABLE_CONTAINER'
[[ $file =~ ^sf-[0-9]{8}T[0-9]{6}Z\.dump\.gpg$ ]]
[[ $target != sf-review-db ]]
[[ $(docker inspect -f '{{.HostConfig.NetworkMode}}' "$target") == none ]]
(
  set -a
  source /etc/sf-backup/backup-r2.env
  export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare
  export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true RCLONE_CONFIG_R2_REGION=auto
  /usr/local/lib/sf-backup/rclone --config /dev/null cat "r2:sfmoto-contabo-backups/contabo/$file"
) | gpg --batch --no-symkey-cache --pinentry-mode loopback \
  --passphrase-file /etc/sf-backup/backup.pass --decrypt |
  docker exec -i "$target" pg_restore --exit-on-error --no-owner --no-privileges -U postgres -d verify
docker exec "$target" psql -XAt -U postgres -d verify -c "select count(*) from pg_tables where schemaname='public'"
```

Check tables against that run's journal. Validate application migrations, recent transactions, orders and inventory. Keep payment processing, emails and checkout off. Recreate role grants separately. A switch to restored data requires owner approval, a current snapshot and a rollback plan. Destroy the disposable container and its anonymous volume after the drill.

## Installation and rotation

Deploy the three `deploy/contabo/sf-backup.*` files separately from the application release. Install the executable as root mode 0700 under `/usr/local/lib/sf-backup/` alongside rclone v1.68.2 from `rclone/rclone@sha256:74c51b8817e5431bd6d7ed27cb2a50d8ee78d77f6807b72a41ef6f898845942b` at `/usr/local/bin/rclone` inside that image. Install the two units under `/etc/systemd/system/` mode 0644. Requires Bash, Docker, flock, OpenSSL and GnuPG. Root owns `/etc/sf-backup/` mode 0700. Place a high-entropy single-line encryption passphrase in `backup.pass` and the R2 endpoint, access key ID and secret in `backup-r2.env` as shell assignments prefixed with `RCLONE_CONFIG_R2_`. Both files must be mode 0600. Keep values outside Git and logs.

Run `systemctl daemon-reload`, verify both units with systemd-analyze, run a manual backup and confirm cleanup before enabling the timer. To rotate the R2 key, issue a replacement for the same bucket, replace the private environment file, run a full backup and restore, then revoke the old key. Keep prior encryption passphrases until all corresponding archives expire.

## First verified run

On 21 December 2026 the 354,446-byte encrypted archive round-tripped through R2 and restored 76 public tables. All four core checks passed. The temporary database and working directory were removed. The next scheduled start was 22 December at 03:15 Cairo. This was a manual start of the installed service. The first scheduled run still needs confirmation.
