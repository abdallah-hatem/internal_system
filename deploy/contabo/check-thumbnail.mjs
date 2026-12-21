// Run inside the storefront with its runtime environment. Pass a public product
// WebP URL so this also works while the review catalogue is unpublished.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const photo = new URL(process.argv[2]);
assert.equal(photo.origin, process.env.NEXT_PUBLIC_MEDIA_URL);
assert.equal(photo.protocol, 'https:');
assert.match(photo.pathname, /^\/products\/[a-f0-9-]{36}\/[a-f0-9-]{36}-(card|thumb)\.webp$/);
assert.equal(photo.search + photo.hash + photo.username + photo.password, '');

for (const width of [128, 640]) {
  const url = new URL('/_next/image', 'http://127.0.0.1:3000');
  url.search = new URLSearchParams({ url: photo.href, w: String(width), q: '75' });
  const response = await fetch(url, { headers: { Accept: 'image/webp' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.length > 0);
  if (process.argv.includes('--transparent')) {
    const sharp = createRequire(process.cwd() + '/package.json')('sharp');
    const stats = await sharp(bytes).stats();
    assert.equal(stats.isOpaque, false, 'Optimizer flattened the product background');
    assert.ok(stats.channels[3].max > 0, 'Product is entirely transparent');
  }
  console.log('Product image passed at width', width);
}
