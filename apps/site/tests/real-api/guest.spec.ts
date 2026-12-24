import { advancePhone, openCart, openEmail } from '../checkout-steps';
import { expect, test, type Page } from '@playwright/test';
import { API, newPhone, office, PNG, SLUG } from './support';

const place = (page: Page) => page.locator('.checkout-action button:visible');

async function checkout(page: Page) {
  await page.goto('/en/p/' + SLUG.y30);
  await page.getByRole('button', { name: 'Buy now' }).click();
  await expect(page).toHaveURL(/\/en\/checkout$/);
  await expect(page.getByText(/^(Guest checkout|Ordering as a guest)$/).filter({ visible: true })).toBeVisible();
  await expect(place(page)).toBeEnabled();
}

async function fill(page: Page, phone: string) {
  await page.locator('#co-name').fill('Guest Rider');
  await page.locator('#co-phone').pressSequentially(phone);
  await page.locator('#co-governorate').click();
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
  await page.locator('#co-city').fill('Nasr City');
  await page.locator('#co-line').fill('12 Abbas El Akkad');
}

async function orderNumber(page: Page) {
  await expect(page).toHaveURL(/\/en\/order\/SF-\d{7}$/);
  await expect(page.getByTestId('cart-count')).toHaveCount(0);
  return new URL(page.url()).pathname.split('/').pop()!;
}

async function track(page: Page, number: string, phone: string) {
  await page.goto('/en/track');
  await page.locator('#lk-number').fill(number);
  await page.locator('#lk-phone').pressSequentially(phone);
  await page.getByRole('button', { name: 'Show my order' }).click();
  await expect(page).toHaveURL('/en/order/' + number);
  expect(page.url()).not.toContain(phone);
}

test('guest returns from sign-in with cart intact, fixes invalid details and tracks a cancelled COD order in a fresh tab', async ({ page, request, context }) => {
  const o = await office(request);
  const phone = newPhone();
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/public/shop/orders')) {
      posts.push(r.headers()['x-shop-ticket'] ?? 'guest');
    }
  });
  await checkout(page);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Continue with Apple' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await page.getByRole('link', { name: 'Continue as guest' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await place(page).click();
  await expect(page.locator('#co-name')).toHaveAttribute('aria-invalid', 'true');
  await fill(page, '0123');
  await openEmail(page);
  await page.locator('#co-email').fill('invalid');
  await place(page).click();
  await expect(page.locator('#co-phone')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#co-email')).toHaveAttribute('aria-invalid', 'true');
  expect(posts).toHaveLength(0);
  await page.locator('#co-email').clear();
  await page.locator('#co-phone').clear();
  await page.locator('#co-phone').pressSequentially(phone);
  await advancePhone(page, 0);
  await page.getByRole('radio', { name: /Cash on delivery/ }).check();
  await advancePhone(page, 1);
  await place(page).click();
  const number = await orderNumber(page);
  expect(posts).toEqual(['guest']);
  await o.act(number, 'cancel', { reason: 'Buyer changed their mind' });
  const other = await context.newPage();
  await track(other, number, phone);
  await expect(other.getByTestId('order-status')).toContainText('Cancelled');
  await expect(other.getByTestId('order-status')).toContainText('Buyer changed their mind');
  await expect(other.getByTestId('order-status')).toContainText('Nothing more is needed from you.');
  await expect(other.locator('#proof-file')).toHaveCount(0);
});

test('a lost response after the API commits can be retried without a second order', async ({ page, request }) => {
  const phone = newPhone();
  const o = await office(request);
  await checkout(page);
  await fill(page, phone);
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  const keys: string[] = [];
  await page.route(API + '/public/shop/orders', async (route) => {
    keys.push(route.request().postDataJSON().idempotencyKey);
    if (keys.length > 1) return route.continue();
    const result = await route.fetch();
    expect(result.status()).toBe(201);
    await route.abort('failed');
  });
  try {
    await place(page).click();
    await expect(page.locator('#co-api-error')).toBeVisible();
    await expect(page.locator('#co-name')).toHaveValue('Guest Rider');
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await place(page).click();
    const number = await orderNumber(page);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect((await o.ordersFor(phone)).map((x) => x.number)).toEqual([number]);
  } finally {
    for (const order of await o.ordersFor(phone)) await o.cancelOpen(order.number);
  }
});

test('a delivery fee that changes during checkout is shown and agreed to before anything is ordered', async ({ page, request }) => {
  const phone = newPhone();
  const o = await office(request);
  const settings = await o.settings();
  await checkout(page);
  await fill(page, phone);
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  // The phone's folded cart holds them too, unseen on a computer.
  const total = page.locator('.sum .tot .money').filter({ visible: true });
  await expect(total).toContainText('1,575.00');
  try {
    await o.putSettings({ ...settings, deliveryFees: settings.deliveryFees.map((f) => (f.governorate === 'CAI' ? { ...f, feeEgp: '145.00' } : f)) });
    await place(page).click();
    const notice = page.locator('#co-price-changed');
    await expect(notice).toContainText('Delivery: 75.00 EGP before, 145.00 EGP now.');
    await expect(notice).toContainText('Total: 1,575.00 EGP before, 1,645.00 EGP now.');
    await expect(notice).toBeInViewport();
    await expect(total).toContainText('1,645.00');
    await expect(page).toHaveURL(/\/en\/checkout$/);
    expect(await o.ordersFor(phone)).toHaveLength(0);
    await place(page).click();
    const number = await orderNumber(page);
    expect((await o.orderByNumber(number)).totalEgp).toBe('1645.00');
  } finally {
    await o.putSettings(settings);
    for (const row of await o.ordersFor(phone)) await o.cancelOpen(row.number);
  }
});

test('guest corrects a bad proof, resubmits after rejection and tracks InstaPay through delivery', async ({ page, request, context }) => {
  const phone = newPhone();
  const o = await office(request);
  await checkout(page);
  await fill(page, phone);
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  await place(page).click();
  const number = await orderNumber(page);
  const file = page.locator('#proof-file');
  await file.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') });
  await expect(page.locator('#proof-file-err')).toBeVisible();
  expect((await o.orderByNumber(number)).proofs).toHaveLength(0);
  const send = async () => {
    await file.setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: PNG });
    await page.getByRole('button', { name: /send proof/i }).click();
    await expect(page.getByTestId('order-status')).toContainText('Checking the transfer');
  };
  await send();
  await o.act(number, 'payment-not-found', { reason: 'Incorrect reference' });
  await page.reload();
  await expect(page.getByText('Incorrect reference', { exact: false }).first()).toBeVisible();
  await send();
  expect((await o.orderByNumber(number)).proofs).toHaveLength(2);
  await o.act(number, 'payment-received');
  await o.act(number, 'ship');
  const other = await context.newPage();
  await track(other, number, phone);
  await expect(other.getByTestId('order-status')).toContainText('Shipped');
  await o.act(number, 'deliver');
  await other.reload();
  await expect(other.getByTestId('order-status')).toContainText('Delivered');
  await expect(other.locator('#proof-file')).toHaveCount(0);
});

test('two products persist across reload, free shipping and the COD limit apply at the exact threshold', async ({ page, request }) => {
  const o = await office(request);
  const settings = await o.settings();
  const phone = newPhone();
  try {
    await o.putSettings({ ...settings, freeDeliveryFromEgp: '2150.00', codMaxTotalEgp: '2150.00' });
    await page.goto('/en/p/' + SLUG.screws);
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await checkout(page);
    await page.reload();
    await expect(page.getByTestId('cart-count')).toHaveText('2');
    await fill(page, phone);
    await advancePhone(page, 0);
    const cod = page.getByRole('radio', { name: /Cash on delivery/ });
    const screws = page.getByTestId('cart-line').filter({ visible: true, hasText: /screws/i });
    await openCart(page);
    const total = page.locator('.sum .tot .money').filter({ visible: true });
    await expect(total).toContainText('2,150.00');
    await expect(page.locator('.sum .free').filter({ visible: true })).toBeVisible();
    await cod.check();
    await screws.getByRole('button', { name: 'One more' }).click();
    await expect(total).toContainText('2,800.00');
    await expect(cod).toBeDisabled();
    await expect(page.getByRole('radio', { name: /InstaPay/ })).toBeChecked();
    await screws.getByRole('button', { name: 'One less' }).click();
    await expect(cod).toBeEnabled();
    await cod.check();
    await advancePhone(page, 1);
    await place(page).click();
    const number = await orderNumber(page);
    const order = await o.orderByNumber(number);
    expect(order.paymentMethod).toBe('COD');
    expect(order.lines).toHaveLength(2);
    expect(order.totalEgp).toBe('2150.00');
    expect(order.deliveryFeeEgp).toBe('0.00');
  } finally {
    await o.putSettings(settings);
    for (const row of await o.ordersFor(phone)) await o.cancelOpen(row.number);
  }
});

test('closed checkout retains the cart, reopening allows removal and an empty cart cannot submit', async ({ page, request }) => {
  const o = await office(request);
  const settings = await o.settings();
  await checkout(page);
  try {
    await o.putSettings({ ...settings, ordersOpen: false });
    await page.reload();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await expect(page.locator('#main').getByRole('alert')).toContainText('We are not taking orders right now');
    await expect(page.getByTestId('cart-line')).toHaveCount(1);
    await expect(place(page)).toHaveCount(0);
  } finally {
    await o.putSettings(settings);
  }
  await page.reload();
  await expect(place(page)).toBeEnabled();
  await openCart(page);
  await page.getByRole('button', { name: /Remove Y30/ }).click();
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await expect(place(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('cart-count')).toHaveCount(0);
  await expect(place(page)).toHaveCount(0);
});
