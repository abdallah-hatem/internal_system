/** The store whose product page the editor may show in a frame. The store trusts no other office. */
export function pairedStore(): string | null {
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return `http://${host}:3002`;
  return host === 'admin.sfmotostore.com' ? 'https://sfmotostore.com' : null;
}

/** The address of the store this office belongs to, the practice one included; null when it is not known. */
export function storeAddress(): string | null {
  return pairedStore() ?? (window.location.hostname === 'practice-admin.sfmotostore.com' ? 'https://practice.sfmotostore.com' : null);
}
