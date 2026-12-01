import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { chipsFor } from './goods-location-cards';
import type { ProductLocation } from './goods-location';

/**
 * S1.4 (remainder-scenarios.md): on the main part, the units kept open in its
 * remainder read "kept open in the remainder" on the product's line too — not
 * "to another cycle" (seen on CI run 46700246158's screenshot of TC-REM-01).
 */
const t = createTranslator({ locale: 'en', messages: en, namespace: 'goodsLocation' });
const fmt = (n: number) => String(n);
const pad = {
  productId: 'p-1',
  productName: 'Brake pad',
  ordered: 40,
  inChina: 0,
  toUae: 0,
  inUae: 0,
  toEgypt: 0,
  inEgypt: 0,
  notCheckedIn: 0,
  atShops: 0,
  sold: 10,
  lost: 0,
  damaged: 0,
  moved: 30,
} as unknown as ProductLocation;

describe('a product line’s chips when the leftovers were kept open', () => {
  it('kept open in the remainder: the chip says so', () => {
    const chips = chipsFor(pad, ['sold', 'moved'], t as never, fmt, false, true);
    expect(chips.find((c) => c.place === 'moved')?.label).toBe(
      en.goodsLocation.chip.keptOpen.replace('{count}', '30'),
    );
  });
  it('moved to another cycle: unchanged', () => {
    const chips = chipsFor(pad, ['sold', 'moved'], t as never, fmt, false);
    expect(chips.find((c) => c.place === 'moved')?.label).toBe(
      en.goodsLocation.chip.moved.replace('{count}', '30'),
    );
  });
});
