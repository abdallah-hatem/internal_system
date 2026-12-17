# Removed in v2

The customer storefront was removed on `v2` (BUSINESS_LOGIC §12, 2026-12-17). This folder holds only
`vercel.json`, because the `internal-system-store` Vercel project still points its root directory here: without it,
every push to `v2` made that project try a preview build of a folder that no longer existed, fail, and email the owner.
`"ignoreCommand": "exit 0"` tells Vercel to skip every build from this branch. The owner uses Vercel for production
only (2026-12-17: "i dont need preview from vercel we only use prod on vercel for now").

Delete this folder when the store project is removed from Vercel.
