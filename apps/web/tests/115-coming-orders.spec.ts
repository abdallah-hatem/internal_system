/**
 * What is on the way, per product (BUSINESS_LOGIC §3, owner 2026-12-30): the
 * sentence on both cards, the order on the product's page, and that a change
 * on the shipment reaches them without a reload. Where pieces are, and every
 * attempt to break that, is in apps/api `coming-orders.spec.ts`.
 */
import { test, expect } from '@playwright/test';
import { apiCtx, API, daysAgo } from './support/fixtures';
import { login, messages, openNav } from './support/ui';

for (const locale of ['en', 'ar'] as const) {
  test(`TC-COM-01: the cards and the page say the same, and follow the shipment · ${locale}`, async ({ page, request }) => {
    const { headers, mk } = await apiCtx(request);
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const name = `Coming ${stamp} Part`;
    const product = await mk('products', { name, minStock: 0 });
    const supplier = await mk('suppliers', { name: `Coming ${stamp} Supplier`, country: 'AE' });
    const provider = await mk('providers', { name: `Coming ${stamp} Freight` });
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: daysAgo(25),
      items: [{ productId: product.id, orderedQty: 40, unitPrice: 100 }],
    });
    await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', providerId: provider.id,
      costBasis: 'FLAT', amount: 400, currency: 'EGP', fxRateToEgp: 1, departedOn: daysAgo(20),
    });

    const t = messages(locale);
    const toEgypt = (n: number) => t.products.coming.at.TO_EGYPT.replace('{n}', String(n));

    await login(page, locale);
    await openNav(page, t.nav.website);
    await page.getByPlaceholder(t.website.catalog.search).fill(name);
    const cms = page.getByTestId('cms-product-card').filter({ hasText: name });
    await expect(cms.getByTestId('coming')).toContainText(toEgypt(40));

    await openNav(page, t.nav.products);
    const search = page.getByPlaceholder(t.products.search);
    await search.fill(name);
    const card = page.getByTestId('product-card').filter({ hasText: name });
    await expect(card.getByTestId('coming')).toContainText(toEgypt(40));
    await card.getByRole('link', { name, exact: true }).click();
    await expect(page.getByTestId('coming-total')).toContainText('40');
    await expect(page.getByTestId('coming-order')).toHaveCount(1);

    // Its cycle's shipment, one press away; one piece marked missing there.
    await page.getByTestId('coming-order').getByRole('link').click();
    await page.getByTestId('mark-missing').click();
    const mark = page.getByRole('dialog');
    await mark.getByTestId('missing-qty').fill('1');
    await mark.getByRole('button', { name: t.missing.mark, exact: true }).click();
    await expect(page.getByTestId('missing-card')).toContainText(name);

    // Clicked back to, never reloaded: a stale list would still say 40.
    await openNav(page, t.nav.products);
    await search.fill(name);
    await expect(card.getByTestId('coming')).toContainText(toEgypt(39));

    // On sale in the store, which is told nothing of what is on the way.
    await mk(`products/${product.id}/prices`, { channel: 'B2C', currency: 'EGP', amount: 900 });
    const put = await request.put(`${API}/website/products/${product.id}`, { headers, data: { publishedOnWebsite: true } });
    const { slug } = (await put.json()).data as { slug: string };
    const shop = await request.get(`${API}/public/shop/products/${slug}`);
    expect(shop.ok()).toBeTruthy();
    const told = await shop.text();
    expect(told).toContain(name);
    // The field, not the word: this product's own address begins with "coming-".
    expect(told).not.toMatch(/"coming\w*":/i);
  });
}
