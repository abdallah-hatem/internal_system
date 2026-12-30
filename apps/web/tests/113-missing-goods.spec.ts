/**
 * Missing, not sure yet (BUSINESS_LOGIC §1, owner 2026-12-30), through the
 * cycle page as a partner uses it. The rules themselves, and every attempt to
 * break them, are in apps/api `missing.db.spec.ts`.
 */
import { test, expect } from '@playwright/test';
import { apiCtx, API, daysAgo, refusedCallers } from './support/fixtures';
import { login } from './support/ui';

type Ctx = Awaited<ReturnType<typeof apiCtx>>;

/** 40 of one product at 100 with 400 of freight, all on the way: 110 a unit. */
async function onTheWay({ headers, mk }: Ctx, request: Parameters<typeof apiCtx>[0]) {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const name = `Miss ${stamp} Part`;
  const product = await mk('products', { name, minStock: 0 });
  const supplier = await mk('suppliers', { name: `Miss ${stamp} Supplier`, country: 'AE' });
  const provider = await mk('providers', { name: `Miss ${stamp} Freight` });
  const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
  await mk(`cycles/${cycle.id}/purchases`, {
    supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: daysAgo(25),
    items: [{ productId: product.id, orderedQty: 40, unitPrice: 100 }],
  });
  const leg = await mk(`cycles/${cycle.id}/shipping-legs`, {
    sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', providerId: provider.id,
    costBasis: 'FLAT', amount: 400, currency: 'EGP', fxRateToEgp: 1, departedOn: daysAgo(20),
  });
  const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
  const item = (full.data ?? full).purchaseOrders[0].items[0] as { id: string };
  return { cycle, leg, item, name };
}

test('TC-MIS-01: mark one missing, be paid a part, wait for the rest — the card says it, and a reload keeps it', async ({ page, request }) => {
  const { cycle, name } = await onTheWay(await apiCtx(request), request);
  await login(page);
  await page.goto(`/en/cycles/${cycle.id}/details?tab=shipment`);
  await page.getByTestId('mark-missing').click();
  const mark = page.getByRole('dialog');
  await mark.getByTestId('missing-qty').fill('1');
  await mark.getByRole('button', { name: 'Mark missing' }).click();

  const card = page.getByTestId('missing-card');
  await expect(card).toContainText(name);
  await expect(page.getByTestId('missing-risk')).toContainText('110');

  await page.getByTestId('missing-what').click();
  const what = page.getByRole('dialog');
  await what.getByText('They paid us back', { exact: true }).click();
  await what.getByRole('button', { name: 'Continue' }).click();
  await what.locator('#missing-amount').fill('40');
  await expect(page.getByTestId('missing-effect')).toContainText('70');
  await what.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByTestId('missing-left')).toContainText('70');
  await page.reload();
  await expect(page.getByTestId('missing-left')).toContainText('70');
  await expect(page.getByTestId('missing-count')).toHaveCount(0);
});

test('TC-MIS-02: only a core partner may mark goods missing, and never more than could be', async ({ request }) => {
  const ctx = await apiCtx(request);
  const { leg, item } = await onTheWay(ctx, request);
  const data = { holder: 'SUPPLIER', lines: [{ purchaseOrderItemId: item.id, qty: 41 }] };
  const over = await request.post(`${API}/shipping/legs/${leg.id}/missing`, { headers: ctx.headers, data });
  expect(over.status()).toBe(400);
  expect((await over.json()).error.code).toBe('MISSING_EXCEEDS');
  for (const { who, headers, code } of await refusedCallers(request, 'missing-goods')) {
    const res = await request.post(`${API}/shipping/legs/${leg.id}/missing`, { headers, data });
    expect(res.status(), who).toBe(403);
    expect((await res.json()).error.code, who).toBe(code);
  }
});
