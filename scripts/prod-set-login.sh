#!/usr/bin/env bash
# Give an existing core partner a real sign-in on production: email + password.
#
#   scripts/prod-set-login.sh "<display name>" "<email>"
#
# Asks for the password twice on the terminal (never on the command line, never
# echoed). The rule: at least 8 characters, a letter and a digit (§20). Signs
# him out of every device. Run it yourself, in a terminal.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
API_DIR="$ROOT/apps/api"

[[ $# -eq 2 ]] || { sed -n 2,8p "$0"; exit 1; }
[[ -t 0 ]] || { echo "Run this in a terminal: it asks for the password."; exit 1; }

read -r -s -p "Password for $1: " pw1; echo
read -r -s -p "Again: " pw2; echo
[[ "$pw1" == "$pw2" ]] || { echo "  The two passwords don't match. Nothing changed."; exit 1; }

env_file=$(mktemp)
trap 'rm -f "$env_file"' EXIT
vercel env pull "$env_file" --environment=production --yes --cwd "$API_DIR" >/dev/null 2>&1
url=$(grep -E '^DATABASE_URL_UNPOOLED=' "$env_file" | cut -d= -f2- | tr -d '"')
[[ "$url" == postgresql://* ]] || { echo "  No production database URL came back."; exit 1; }

cd "$API_DIR"
printf '%s' "$pw1" | DATABASE_URL="$url" npx ts-node --transpile-only \
  --compiler-options '{"module":"commonjs"}' \
  prisma/one-off/set-login.ts "$1" "$2" --production
