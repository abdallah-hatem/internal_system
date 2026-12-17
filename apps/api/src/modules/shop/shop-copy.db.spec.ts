// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import {
  SHOP_COPY,
  seedShopSettings,
} from '../../../prisma/seeds/shop-settings';

/**
 * The shop's brand, tagline and hero speak to riders (§24, 2026-12-17). The
 * seed moves a field off the old B2B default and leaves anything the owner
 * typed alone — the same rule as migration 20261217220000_shop_b2c_copy.
 *
 * The settings row is a singleton: the six fields are read first and put back
 * after, whatever happens.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-copy.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

type Field = keyof typeof SHOP_COPY;
const FIELDS = Object.keys(SHOP_COPY) as Field[];

suite('the shop copy for riders (Postgres)', () => {
  let prisma: PrismaClient;
  let saved: Record<Field, string>;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    await seedShopSettings(prisma);
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    saved = Object.fromEntries(FIELDS.map((f) => [f, row[f]])) as Record<
      Field,
      string
    >;
  });
  afterAll(async () => {
    await prisma.siteSettings.update({
      where: { id: 'default' },
      data: saved,
    });
    await prisma.$disconnect();
  });

  const read = async () => {
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    return Object.fromEntries(FIELDS.map((f) => [f, row[f]]));
  };

  it('a new settings row starts with the rider copy, not the wholesale one', async () => {
    // The column defaults, read from the database itself.
    const rows = await prisma.$queryRaw<{ column_name: string; d: string }[]>`
      SELECT column_name, column_default AS d FROM information_schema.columns
       WHERE table_name = 'site_settings'
         AND column_name IN ('brand_name_en', 'brand_name_ar', 'tagline_en',
                             'tagline_ar', 'hero_title_en', 'hero_title_ar')`;
    expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(r.d).not.toMatch(/wholesale|b2b|جملة|لمحلك|shelves/i);
    }
    const heroEn = rows.find((r) => r.column_name === 'hero_title_en')!;
    expect(heroEn.d).toContain(SHOP_COPY.heroTitleEn.now);
  });

  it('moves every field still on the old default, and keeps what the owner typed', async () => {
    await prisma.siteSettings.update({
      where: { id: 'default' },
      data: {
        ...Object.fromEntries(FIELDS.map((f) => [f, SHOP_COPY[f].was])),
        brandNameEn: 'Abdallah Bikes',
        heroTitleAr: 'عنوان كتبه المالك',
        // The old default with a space added is the owner's text, not the default.
        taglineEn: `${SHOP_COPY.taglineEn.was} `,
      },
    });
    await seedShopSettings(prisma);
    expect(await read()).toEqual({
      brandNameEn: 'Abdallah Bikes',
      brandNameAr: SHOP_COPY.brandNameAr.now,
      taglineEn: `${SHOP_COPY.taglineEn.was} `,
      taglineAr: SHOP_COPY.taglineAr.now,
      heroTitleEn: SHOP_COPY.heroTitleEn.now,
      heroTitleAr: 'عنوان كتبه المالك',
    });
  });

  it('a second run changes nothing', async () => {
    const once = await read();
    await seedShopSettings(prisma);
    expect(await read()).toEqual(once);
  });
});
