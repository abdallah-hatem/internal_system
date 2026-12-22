// Keep credentials server-side. Only the CDN origin is included in browser builds.
export function mediaConfig() {
  const {
    R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    R2_BUCKET,
    R2_PUBLIC_URL,
  } = process.env;
  return {
    R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    R2_BUCKET,
    R2_PUBLIC_URL,
  };
}

/** The private bucket: same Cloudflare account, its own bucket and its own key. */
export function privateMediaConfig() {
  const {
    R2_ACCOUNT_ID,
    R2_BUCKET,
    R2_PRIVATE_BUCKET,
    R2_PRIVATE_ACCESS_KEY_ID,
    R2_PRIVATE_SECRET_ACCESS_KEY,
  } = process.env;
  return {
    R2_ACCOUNT_ID,
    R2_BUCKET,
    R2_PRIVATE_BUCKET,
    R2_PRIVATE_ACCESS_KEY_ID,
    R2_PRIVATE_SECRET_ACCESS_KEY,
  };
}
