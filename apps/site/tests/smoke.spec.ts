import { advancePhone } from './checkout-steps';
import { expect, test, type Page } from '@playwright/test';

/**
 * Home → product → add to cart → checkout → order page, in Arabic, the way a
 * rider does it: by tapping, never by jumping to URLs past the home page.
 * SHOTS=<dir> saves a screenshot of each step.
 */
const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;

async function shot(page: Page, name: string, project: string) {
  if (!process.env.SHOTS) return;
  await page.screenshot({ path: `${process.env.SHOTS}/flow-${project}-${name}.png`, fullPage: true });
}

async function noOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'the page scrolls sideways').toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__mock/reset`);
});

test('a rider buys a Y30 headset with InstaPay, in Arabic', async ({ page }, info) => {
  const p = info.project.name;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/ar');
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('جهّز دراجتك النارية');
  await noOverflow(page);
  await shot(page, '1-home', p);

  // Best sellers → the Y30 card's link.
  await page.getByRole('link', { name: 'سماعة Y30', exact: true }).first().click();
  await expect(page).toHaveURL(/\/ar\/p\/y30-headset$/);
  await expect(page.getByRole('heading', { level: 1, name: 'سماعة Y30' })).toBeVisible();
  await expect(page.locator('.p-price .money')).toContainText('1,500.00');
  await noOverflow(page);

  const product = page.url();
  // Two of them; the stepper cannot go past 10.
  await page.getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(page.locator('.p-buy output')).toHaveText('2');
  await shot(page, '2-product', p);
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('2');

  await page.getByTestId('cart-link').click();
  await expect(page).toHaveURL(/\/ar\/cart$/);
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await expect(page.locator('.co-side .sum .money').first()).toContainText('3,000.00');
  await noOverflow(page);
  await shot(page, '3-cart', p);
  await page.getByRole('link', { name: 'متابعة الطلب' }).click();

  await expect(page).toHaveURL(/\/ar\/checkout$/);
  await page.getByLabel('الاسم بالكامل').fill('أحمد مصطفى');
  // English digits only (owner 2026-12-24): Arabic ones are not taken, and the field says why.
  const digitsNote = page.getByText('اكتب الرقم بالأرقام الإنجليزية (من 0 إلى 9).');
  await page.getByLabel('رقم الهاتف المحمول').fill('٠١٠١٢٣٤٥٦٧٨');
  await expect(page.getByLabel('رقم الهاتف المحمول')).toHaveValue('');
  await expect(digitsNote).toBeVisible();
  await page.getByLabel('رقم الهاتف المحمول').fill('+20 101 234 5678');
  await expect(digitsNote).toHaveCount(0);
  await expect(page.getByLabel('رقم الهاتف المحمول')).toHaveValue('01012345678');
  await page.getByRole('combobox', { name: 'المحافظة' }).click();
  await page.getByRole('option', { name: 'القاهرة', exact: true }).click();
  await page.getByLabel('المدينة / المنطقة').fill('مدينة نصر');
  await page.getByLabel('العنوان بالتفصيل').fill('12 شارع عباس العقاد، عمارة 4، الدور 3');
  // 3,000 of goods reaches the free-delivery threshold: total is the goods alone.
  await expect(page.locator('.sum .tot .money').filter({ visible: true })).toContainText('3,000.00');
  await advancePhone(page, 0);
  await expect(page.getByRole('radio', { name: /إنستاباي/ })).toBeChecked();
  await noOverflow(page);
  await shot(page, '4-checkout', p);
  await advancePhone(page, 1);
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();

  await expect(page).toHaveURL(/\/ar\/order\/SF-\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('حوّل عبر إنستاباي');
  await expect(page.locator('.amt .money')).toContainText('3,000.00');
  await expect(page.getByText('sf.moto@instapay')).toBeVisible();
  // Twenty minutes to pay, counted down in mm:ss (owner 2026-12-17).
  await expect(page.getByRole('timer').first()).toHaveText(/^(19|20):\d\d$/);
  await noOverflow(page);
  await shot(page, '5-pay', p);

  // The cart emptied once the order existed.
  await expect(page.getByTestId('cart-count')).toHaveCount(0);

  // The order's address opens it on another phone, once it has the mobile and not before.
  const number = new URL(page.url()).pathname.split('/').pop()!;
  const link = `${new URL(page.url()).origin}/ar/order/${number}`;
  const otherPhone = await page.context().browser()!.newContext();
  const there = await otherPhone.newPage();
  await there.goto(link);
  await expect(there.getByRole('heading', { level: 1 })).toHaveText('افتح طلبك');
  await expect(there.locator('.amt')).toHaveCount(0);
  await there.getByLabel('رقم الهاتف المحمول').fill('01012345678');
  await there.getByRole('button', { name: 'عرض الطلب' }).click();
  await expect(there.locator('.amt .money')).toContainText('3,000.00');
  await otherPhone.close();

  // The rider leaves for the bank app and this page is closed: a new one still offers the order, and opens it at once.
  const later = await page.context().newPage();
  await later.goto('/ar/track');
  await expect(later.getByTestId('recent-orders').getByRole('link')).toContainText(number);
  await later.goto('/ar/cart');
  await later.getByTestId('recent-orders').getByRole('link').click();
  await expect(later).toHaveURL(new RegExp(`/ar/order/${number}$`));
  await expect(later.getByText('sf.moto@instapay')).toBeVisible();
  // … and the next order finds the details filled in, until they are forgotten: then opening it asks for the phone again.
  await later.goto(product);
  await later.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(later.getByTestId('cart-count')).toHaveText('1');
  await later.goto('/ar/checkout');
  await expect(later.locator('#co-phone')).toHaveValue('01012345678');
  await later.getByRole('button', { name: 'امسح البيانات' }).click();
  await expect(later.locator('#co-phone')).toHaveValue('');
  await later.reload();
  await expect(later.locator('#co-name')).toHaveValue('');
  await expect(later.getByTestId('saved-details')).toHaveCount(0);
  await later.evaluate(() => sessionStorage.clear());
  await later.goto(`/ar/order/${number}`);
  await expect(later.getByText('sf.moto@instapay')).toHaveCount(0);
  await expect(later.getByLabel('رقم الهاتف المحمول')).toBeVisible();
  await later.close();

  // Send proof → the page turns into the status view.
  await page.locator('#proof-file').setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
  await page.getByRole('button', { name: 'أرسل إثبات الدفع' }).click();
  await expect(page.getByTestId('order-status')).toContainText('قيد مراجعة التحويل');
  await noOverflow(page);
  await shot(page, '6-status', p);
});
