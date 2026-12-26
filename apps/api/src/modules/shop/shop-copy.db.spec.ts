// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PAGES_EARLIER,
  SHOP_COPY,
  SHOP_PAGES,
  seedShopSettings,
} from '../../../prisma/seeds/shop-settings';

/**
 * The shop's brand, tagline and hero speak to riders (§24, 2026-12-17), in
 * Modern Standard Arabic (owner 2026-12-18). The seed moves a field off any
 * earlier default and leaves anything the owner typed alone — the same rule as
 * migrations 20261217220000_shop_b2c_copy and 20261218100000_shop_msa_copy,
 * and the second of those is run here against a row too.
 *
 * The settings row is a singleton: the six fields and the pages are read first
 * and put back after, whatever happens.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-copy.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

type Field = keyof typeof SHOP_COPY;
const FIELDS = Object.keys(SHOP_COPY) as Field[];
type Page = keyof typeof SHOP_PAGES;

const MSA_MIGRATION = join(
  __dirname,
  '../../../prisma/migrations/20261218100000_shop_msa_copy/migration.sql',
);

/** The migration's statements, one at a time (Prisma runs one per call). */
function statements(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => !l.startsWith('--'))
    .join('\n')
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The Egyptian colloquial defaults the store had until 2026-12-18. */
const COLLOQUIAL = {
  taglineAr: 'إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر',
  heroTitleAr: 'جهّز موتوسيكلك للطريق.',
};

suite('the shop copy for riders (Postgres)', () => {
  let prisma: PrismaClient;
  let saved: Record<Field, string>;
  let savedPages: unknown;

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
    savedPages = row.shopPages;
  });
  afterAll(async () => {
    await prisma.siteSettings.update({
      where: { id: 'default' },
      data: { ...saved, shopPages: savedPages as object },
    });
    await prisma.$disconnect();
  });

  const read = async () => {
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    return Object.fromEntries(FIELDS.map((f) => [f, row[f]]));
  };
  const pages = async () =>
    (
      await prisma.siteSettings.findUniqueOrThrow({
        where: { id: 'default' },
      })
    ).shopPages as Record<Page, string>;

  it('a new settings row starts with the rider copy, not the wholesale one, and in Modern Standard Arabic', async () => {
    // The column defaults, read from the database itself.
    const rows = await prisma.$queryRaw<{ column_name: string; d: string }[]>`
      SELECT column_name, column_default AS d FROM information_schema.columns
       WHERE table_name = 'site_settings'
         AND column_name IN ('brand_name_en', 'brand_name_ar', 'tagline_en',
                             'tagline_ar', 'hero_title_en', 'hero_title_ar')`;
    expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(r.d).not.toMatch(/wholesale|b2b|جملة|لمحلك|shelves|موتوسيكل/i);
    }
    const col = (c: string) => rows.find((r) => r.column_name === c)!.d;
    expect(col('hero_title_en')).toContain(SHOP_COPY.heroTitleEn.now);
    expect(col('hero_title_ar')).toContain('جهّز دراجتك النارية للطريق.');
    expect(col('tagline_ar')).toContain(SHOP_COPY.taglineAr.now);
  });

  it('moves every field still on an old default — B2B or colloquial — and keeps what the owner typed', async () => {
    for (const age of [0, 1]) {
      await prisma.siteSettings.update({
        where: { id: 'default' },
        data: {
          ...Object.fromEntries(
            FIELDS.map((f) => [
              f,
              SHOP_COPY[f].was[Math.min(age, SHOP_COPY[f].was.length - 1)],
            ]),
          ),
          brandNameEn: 'Abdallah Bikes',
          heroTitleAr: 'عنوان كتبه المالك',
          // An old default with a space added is the owner's text, not the default.
          taglineEn: `${SHOP_COPY.taglineEn.was[0]} `,
        },
      });
      await seedShopSettings(prisma);
      expect(await read()).toEqual({
        brandNameEn: 'Abdallah Bikes',
        brandNameAr: SHOP_COPY.brandNameAr.now,
        taglineEn: `${SHOP_COPY.taglineEn.was[0]} `,
        taglineAr: SHOP_COPY.taglineAr.now,
        heroTitleEn: SHOP_COPY.heroTitleEn.now,
        heroTitleAr: 'عنوان كتبه المالك',
      });
    }
  });

  it('moves a static page still on an earlier seeded text, and keeps a page the owner edited', async () => {
    const earlier = PAGES_EARLIER as Record<Page, readonly string[]>;
    await prisma.siteSettings.update({
      where: { id: 'default' },
      data: {
        shopPages: {
          ...SHOP_PAGES,
          aboutAr: earlier.aboutAr[0],
          deliveryReturnsAr: `${earlier.deliveryReturnsAr[0]} مع تعديل المالك`,
          termsAr: earlier.termsAr.at(-2)!,
          termsEn: earlier.termsEn[0],
        },
      },
    });
    await seedShopSettings(prisma);
    const now = await pages();
    expect(now.aboutAr).toBe(SHOP_PAGES.aboutAr);
    expect(now.termsAr).toBe(SHOP_PAGES.termsAr);
    expect(now.termsEn).toBe(SHOP_PAGES.termsEn);
    expect(now.deliveryReturnsAr).toBe(
      `${earlier.deliveryReturnsAr[0]} مع تعديل المالك`,
    );
    expect(now.privacyAr).toBe(SHOP_PAGES.privacyAr);
  });

  it('the MSA migration moves the colloquial defaults and seeded pages, and nothing the owner typed', async () => {
    const earlier = PAGES_EARLIER as Record<Page, readonly string[]>;
    const typed = 'سماعات وحقائب، كتبها المالك بنفسه';
    // What it wrote then: the last wording before the full pages of 2026-12-24, when each was one paragraph.
    const then = (page: Page) =>
      earlier[page].findLast((text) => !text.includes('\n'))!;
    const written = {
      ...SHOP_PAGES,
      aboutAr: then('aboutAr'),
      deliveryReturnsAr: then('deliveryReturnsAr'),
      termsAr: then('termsAr'),
      privacyAr: typed,
    };
    await prisma.siteSettings.update({
      where: { id: 'default' },
      data: {
        ...COLLOQUIAL,
        shopPages: {
          ...SHOP_PAGES,
          aboutAr: earlier.aboutAr[0],
          deliveryReturnsAr: earlier.deliveryReturnsAr[0],
          termsAr: then('termsAr'),
          privacyAr: typed,
        },
      },
    });
    const run = async () => {
      for (const sql of statements(MSA_MIGRATION))
        // eslint-disable-next-line no-restricted-properties -- runs a checked-in migration file as written; no value comes from outside
        await prisma.$executeRawUnsafe(sql);
    };
    await run();
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(row.taglineAr).toBe(SHOP_COPY.taglineAr.now);
    expect(row.heroTitleAr).toBe(SHOP_COPY.heroTitleAr.now);
    expect(await pages()).toEqual(written);

    // The owner's own hero survives, and a second run changes nothing.
    await prisma.siteSettings.update({
      where: { id: 'default' },
      data: { heroTitleAr: typed, taglineAr: `${COLLOQUIAL.taglineAr}!` },
    });
    await run();
    await run();
    const after = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(after.heroTitleAr).toBe(typed);
    expect(after.taglineAr).toBe(`${COLLOQUIAL.taglineAr}!`);
    expect(await pages()).toEqual(written);
  });

  it('a second run changes nothing', async () => {
    await seedShopSettings(prisma);
    const once = await read();
    const oncePages = await pages();
    await seedShopSettings(prisma);
    expect(await read()).toEqual(once);
    expect(await pages()).toEqual(oncePages);
  });
});
