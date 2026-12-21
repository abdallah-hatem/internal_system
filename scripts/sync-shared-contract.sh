#!/usr/bin/env bash
# Copy the shop contract from packages/shared into the API.
#
# The API cannot import `@sf/shared`: it is built and deployed on its own
# (apps/api is not an npm workspace member, and Vercel installs only its own
# dependencies), and a relative import from outside src/ would move dist/main.
# So the API carries a byte-for-byte copy, and `shared-contract.spec.ts` fails
# the moment the two differ. Edit packages/shared/src/shop.ts, then run this.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cp "$root/packages/shared/src/shop.ts" "$root/apps/api/src/shared-contract/shop.ts"
echo "apps/api/src/shared-contract/shop.ts updated"
cp "$root/packages/shared/src/shop.ts" "$root/apps/web/src/shared-contract/shop.ts"
echo "apps/web/src/shared-contract/shop.ts updated"
