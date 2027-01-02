import { SHOP_STAT_GUIDES } from '@sf/shared/shop-stats';
import { expect, it } from 'vitest';
import { GUIDES } from './guides';

it('Store stats calls every guide by its own title (packages/shared/src/shop-stats.ts)', () => {
  expect(SHOP_STAT_GUIDES).toEqual(GUIDES.map((g) => ({ slug: g.slug, name: g.title.en, nameAr: g.title.ar })));
});
