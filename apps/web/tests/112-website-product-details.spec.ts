/**
 * Website CMS → Products is for reading; a product's details are where its
 * place in the online store changes (BUSINESS_LOGIC §24, owner 2026-12-29).
 * Reached as a partner reaches it: the menu, the search, the card, Save.
 */
import { test, expect } from '@playwright/test';
import { API, apiCtx, stockedProduct } from './support/fixtures';
import { closeFilters, login, messages, openFilters, openNav } from './support/ui';

for (const locale of ['en', 'ar'] as const) {
  test(`a card opens the details, and what is saved there is on the card and in the store · ${locale}`, async ({ page, request }) => {
    const { headers, mk } = await apiCtx(request);
    const { product } = await stockedProduct(request, headers, mk, `Card ${locale} ${Date.now()}`, 10);
    await mk(`products/${product.id}/prices`, { channel: 'B2C', currency: 'EGP', amount: 900 });
    const t = messages(locale);
    const s = t.productEditor.store;

    await login(page, locale);
    await openNav(page, t.nav.website);
    const card = page.getByTestId('cms-product-card').filter({ hasText: product.name });
    await page.getByPlaceholder(t.website.catalog.search).fill(product.name);
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId('cms-price')).toHaveText('900 EGP');
    await expect(card.getByTestId('cms-place')).toHaveText(t.website.catalog.hidden);
    await expect(card.getByTestId('average-cost')).toContainText(t.products.cost.SHELF);
    await expect(card.locator('button, input')).toHaveCount(0);

    // First visit: a refused offer sends nothing, a right one is saved with the rest.
    await card.click();
    const store = page.getByTestId('online-store');
    await store.getByLabel(s.price, { exact: true }).fill('750');
    await expect(store.getByTestId('profit-per-piece')).toContainText('EGP');
    await store.getByLabel(s.old, { exact: true }).fill('700');
    await store.getByLabel(s.kept, { exact: true }).fill('4');
    await store.getByRole('switch', { name: s.show }).click();
    const save = page.locator('footer').getByRole('button', { name: t.common.save, exact: true });
    await save.click();
    await expect(store.getByText(s.notLower)).toBeVisible();
    await expect(page).toHaveURL(/\/edit/);
    await store.getByLabel(s.old, { exact: true }).fill('900');
    await save.click();
    await expect(page).toHaveURL(/\/website/);
    await page.getByPlaceholder(t.website.catalog.search).fill(product.name);
    await expect(card.getByTestId('cms-price')).toContainText('750');
    await expect(card.getByTestId('cms-price')).toContainText('900');
    await expect(card.getByTestId('cms-kept')).toContainText('6');
    await expect(card.getByTestId('cms-place')).toHaveText(t.website.catalog.inStore);

    // Second visit: it opens with what was saved, and its address is locked now.
    await card.click();
    await expect(store.getByLabel(s.price, { exact: true })).toHaveValue('750');
    await expect(store.getByLabel(s.kept, { exact: true })).toHaveValue('4');
    await expect(store.getByLabel(s.address, { exact: true })).toHaveJSProperty('readOnly', true);
    const slug = await store.getByLabel(s.address, { exact: true }).inputValue();
    const shop = await request.get(`${API}/public/shop/products/${slug}`);
    expect((await shop.json()).data).toMatchObject({ priceEgp: '750.00', oldPriceEgp: '900.00' });
  });

  // Owner 2026-12-30: "why in website cms filters and sort not in url like rest of the admin".
  test(`the list keeps its filters on a refresh and on the way back from a product · ${locale}`, async ({ page, request }) => {
    const { headers, mk } = await apiCtx(request);
    const tag = `Kept ${locale} ${Date.now()}`;
    const { product } = await stockedProduct(request, headers, mk, tag, 10);
    const t = messages(locale);
    const c = t.website.catalog;

    await login(page, locale);
    await openNav(page, t.nav.website);
    const cards = page.getByTestId('cms-product-card');
    await page.getByPlaceholder(c.search).fill(tag);
    await expect(cards).toHaveCount(1);
    await openFilters(page);
    await page.getByTestId('cms-stock-filter').getByRole('button', { name: c.inAndLowStock, exact: true }).click();
    await page.getByTestId('cms-published-filter').getByRole('button', { name: c.hidden, exact: true }).click();
    await closeFilters(page);
    const kept = async () => {
      const at = new URL(page.url());
      expect(at.pathname).toBe(`/${locale}/website`);
      expect(Object.fromEntries(at.searchParams)).toEqual({ q: tag, stock: 'in-low', published: 'false' });
      await expect(page.getByPlaceholder(c.search)).toHaveValue(tag);
      await expect(cards).toHaveCount(1);
    };
    await kept();
    await page.reload();
    await kept();

    // Left without saving, then saved: the same narrowed list both times.
    await cards.click();
    await expect(page).toHaveURL(new RegExp(`/products/${product.id}/edit`));
    await page.getByTestId('back-link').click();
    await expect(page).toHaveURL(/\/website\?/);
    await kept();
    await cards.click();
    await page.locator('footer').getByRole('button', { name: t.common.save, exact: true }).click();
    await expect(page).toHaveURL(/\/website\?/);
    await kept();

    // Another tab and back; Clear all empties the address of them.
    await page.getByRole('tab', { name: t.website.tabs.shop }).click();
    await expect(page).toHaveURL(/tab=shop/);
    await page.getByRole('tab', { name: t.website.tabs.catalog }).click();
    await kept();
    await page.getByRole('button', { name: t.common.clearAll }).first().click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/website$`));
  });
}
