import type { ConfigService } from '@nestjs/config';
import { shopOrderStatusSchema } from '../../shared-contract/shop';
import { orderHtml, type Receipt } from './order-html';
import { ShopEmailService } from './shop-email.service';

const receipt: Receipt = {
  number: 'SF-123',
  locale: 'en',
  status: 'SHIPPED',
  paymentMethod: 'COD',
  reason: null,
  deliveryFeeEgp: '0.00',
  totalEgp: '3000.50',
  lines: [
    {
      productId: 'id',
      slug: 'y',
      name: 'Y30 <img>',
      nameAr: 'سماعة',
      image: 'https://media.example.com/product.webp',
      qty: 2,
      unitPriceEgp: '1500.25',
      lineTotalEgp: '3000.50',
    },
  ],
};
describe('Night Ride buyer email', () => {
  it.each(shopOrderStatusSchema.options)(
    'renders %s in both directions without exposing private fields',
    (status) => {
      const en = orderHtml(
        { ...receipt, status },
        'Hi <script> & friends',
        'https://shop.example.com',
      );
      expect(en).toContain('dir="ltr"');
      expect(en).toContain('https://shop.example.com/en/order/SF-123"');
      expect(en).toContain('Y30 &lt;img&gt; × 2');
      expect(en).toContain('3,000.50 EGP');
      expect(en).toContain('Hi &lt;script&gt; &amp; friends');
      const ar = orderHtml({ ...receipt, status, locale: 'ar' }, 'مرحبا');
      expect(ar).toContain('dir="rtl"');
      expect(ar).toContain('سماعة × 2');
      expect(en + ar).not.toMatch(/<img|product\.webp|wa\.me/i);
      expect(ar).not.toContain('href=');
    },
  );
  it('handles rejected payments, missing translations and invalid origins', () => {
    const html = orderHtml(
      {
        ...receipt,
        status: 'AWAITING_PAYMENT',
        paymentMethod: 'INSTAPAY',
        reason: 'retry',
        locale: 'ar',
        lines: [{ ...receipt.lines[0], nameAr: null }],
      },
      'retry',
      'javascript:alert(1)',
    );
    expect(html).toContain('راجع التحويل');
    expect(html).toContain('Y30 &lt;img&gt;');
    expect(html).not.toContain('href=');
  });
  it('sends HTML alongside an itemized plain-text receipt through the configured transport', async () => {
    const env: Record<string, string> = {
      SHOP_EMAIL_API_KEY: 'test',
      SHOP_EMAIL_FROM: 'a@example.invalid',
      STORE_ORIGIN: 'https://shop.example.com',
    };
    const sender = new ShopEmailService({
      get: (k: string) => env[k],
    } as unknown as ConfigService);
    const send = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}'));
    try {
      expect(
        await sender.send('b@example.invalid', 'Order', 'Hello', receipt),
      ).toBe(true);
      const payload = JSON.parse(send.mock.calls[0][1]?.body as string) as {
        text: string;
        html: string;
      };
      expect(payload.text).toContain('Hello');
      expect(payload.text).toContain('Order total — 3000.50 EGP');
      expect(payload.text).toContain(
        'https://shop.example.com/en/order/SF-123',
      );
      expect(payload.text).not.toContain('product.webp');
      expect(payload.html).toContain(
        'https://shop.example.com/en/order/SF-123',
      );
    } finally {
      send.mockRestore();
    }
  });
});
