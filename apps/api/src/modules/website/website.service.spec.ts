import {
  WebsiteService,
  resolvePublicPrice,
  resolveStockBand,
} from './website.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';

describe('WebsiteService helpers', () => {
  it('resolves public price respecting global toggle and per-product override', () => {
    expect(resolvePublicPrice(450, true, 'INHERIT')).toBe('450.00');
    expect(resolvePublicPrice(450, false, 'INHERIT')).toBeNull();
    expect(resolvePublicPrice(450, false, 'SHOW')).toBe('450.00');
    expect(resolvePublicPrice(450, true, 'HIDE')).toBeNull();
    expect(resolvePublicPrice(null, true, 'SHOW')).toBeNull();
    expect(resolvePublicPrice(0, true, 'SHOW')).toBeNull();
    expect(resolvePublicPrice(-10, true, 'SHOW')).toBeNull();
  });

  it('computes stock band without exposing unit counts', () => {
    expect(resolveStockBand(0, 5)).toBe('OUT_OF_STOCK');
    expect(resolveStockBand(-2, 5)).toBe('OUT_OF_STOCK');
    expect(resolveStockBand(5, 5)).toBe('LOW_STOCK');
    expect(resolveStockBand(6, 5)).toBe('IN_STOCK');
    expect(resolveStockBand(3, null)).toBe('LOW_STOCK');
    expect(resolveStockBand(10, null)).toBe('IN_STOCK');
  });
});

describe('WebsiteService validation & abuse cases', () => {
  const prisma = {
    importCycle: { findMany: () => Promise.resolve([]) },
    inventoryBatch: {
      groupBy: jest.fn().mockResolvedValue([]),
      findMany: jest.fn().mockResolvedValue([]),
    },
    productPrice: { findMany: jest.fn().mockResolvedValue([]) },
    inventoryReservation: { findMany: jest.fn().mockResolvedValue([]) },
    siteSettings: {
      findUnique: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
    },
    product: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    websiteInquiry: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'partner-1' }]) },
  };
  const audit = { log: jest.fn() };
  const notifications = {
    createForMultipleUsers: jest.fn().mockResolvedValue(undefined),
  };
  const svc = new WebsiteService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    notifications as unknown as NotificationsService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('returns the primary card image, original or empty state for CMS products', async () => {
    prisma.siteSettings.findUnique.mockResolvedValueOnce({
      showPricesGlobally: false,
    });
    prisma.product.findMany.mockResolvedValueOnce(
      [
        [{ objectKey: 'large', derivatives: [{ objectKey: 'small' }] }],
        [{ objectKey: 'original', derivatives: [] }],
        [],
      ].map((fileAssets) => ({ fileAssets, prices: [], inventoryBatches: [] })),
    );
    prisma.product.findMany.mockResolvedValueOnce([]); // the ones the shop lists
    prisma.product.findMany.mockResolvedValueOnce([]); // the ones kept for merchants
    const { data } = await svc.listProductsForCms();
    expect(data.map((p) => p.primaryImageKey)).toEqual([
      'small',
      'original',
      null,
    ]);
  });

  it.each([
    [{ featured: 'true' }, { websiteFeatured: true }],
    [{ featured: 'false' }, { websiteFeatured: false }],
    [
      { featured: 'true', published: 'false' },
      { websiteFeatured: true, publishedOnWebsite: false },
    ],
    [{ featured: 'maybe' }, {}],
    [{}, {}],
  ])('lists CMS products by star: %j', async (query, where) => {
    prisma.siteSettings.findUnique.mockResolvedValueOnce({
      showPricesGlobally: false,
    });
    prisma.product.findMany.mockResolvedValue([]);
    await svc.listProductsForCms(query);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'ACTIVE', ...where } }),
    );
  });

  it('refuses settings update with missing titles or short WhatsApp number', async () => {
    await expect(
      svc.updateSettings(
        {
          brandNameEn: '',
          brandNameAr: 'س',
          heroTitleEn: 'H',
          heroTitleAr: 'ع',
          whatsappNumber: '201012345678',
        },
        'u1',
      ),
    ).rejects.toThrow();

    await expect(
      svc.updateSettings(
        {
          brandNameEn: 'S&F',
          brandNameAr: 'س',
          heroTitleEn: 'H',
          heroTitleAr: 'ع',
          whatsappNumber: '123',
        },
        'u1',
      ),
    ).rejects.toThrow();
  });

  describe('the store email and its pages on social networks (§24, 2026-12-24)', () => {
    const base = {
      brandNameEn: 'S&F',
      brandNameAr: 'س',
      heroTitleEn: 'H',
      heroTitleAr: 'ع',
      whatsappNumber: '201012345678',
    };
    const code = (body: Record<string, unknown>) =>
      svc.updateSettings({ ...base, ...body }, 'u1').then(
        () => 'saved',
        (e: { getResponse(): { code?: string } }) => e.getResponse().code,
      );

    it.each([
      ['facebookUrl', 'https://evil.example/facebook.com'],
      ['facebookUrl', 'https://facebook.com.evil.example/shop'],
      ['facebookUrl', 'https://facebook.com@evil.example/shop'],
      ['facebookUrl', 'https://facebook.com'],
      ['facebookUrl', 'javascript:alert(1)//facebook.com/shop'],
      ['facebookUrl', 'our page'],
      ['instagramUrl', 'https://facebook.com/shop'],
      ['tiktokUrl', 'https://instagram.com/shop'],
      ['youtubeUrl', 'https://tiktok.com/@shop'],
    ])('refuses %s %s', async (field, value) => {
      expect(await code({ [field]: value })).toBe('SOCIAL_LINK_INVALID');
    });

    it.each(['shop', 'shop@', '@x.com', 'a b@x.com'])(
      'refuses the email %s',
      async (contactEmail) => {
        expect(await code({ contactEmail })).toBe('CONTACT_EMAIL_INVALID');
      },
    );
  });

  it('refuses invalid heroImageUrl protocol (javascript:)', async () => {
    await expect(
      svc.updateSettings(
        {
          brandNameEn: 'S&F',
          brandNameAr: 'س',
          heroTitleEn: 'H',
          heroTitleAr: 'ع',
          whatsappNumber: '201012345678',
          heroImageUrl: 'javascript:alert(1)',
        },
        'u1',
      ),
    ).rejects.toThrow();
  });

  it('refuses non-UUID productId and invalid price visibility on product update', async () => {
    await expect(
      svc.updateProductWebsite('not-a-uuid', {}, 'u1'),
    ).rejects.toThrow();

    const pid = '11111111-1111-4111-8111-111111111111';
    prisma.product.findUnique.mockResolvedValue({ id: pid, status: 'ACTIVE' });
    await expect(
      svc.updateProductWebsite(pid, { websitePriceVisibility: 'FREE' }, 'u1'),
    ).rejects.toThrow();
    await expect(
      svc.updateProductWebsite(
        pid,
        { websitePriceVisibility: 'INHERIT', websiteSortOrder: -1 },
        'u1',
      ),
    ).rejects.toThrow();
  });

  it('a product in the store keeps its address: only a hidden one can take another', async () => {
    const pid = '11111111-1111-4111-8111-111111111111';
    const row = (publishedOnWebsite: boolean, slug: string | null) =>
      prisma.product.findUnique.mockResolvedValue({
        id: pid,
        status: 'ACTIVE',
        publishedOnWebsite,
        slug,
      });
    prisma.product.findFirst.mockResolvedValue(null);
    prisma.product.update.mockResolvedValue({ id: pid });
    const save = (body: Record<string, unknown>) =>
      svc.updateProductWebsite(pid, body, 'u1');

    row(true, 'q58-max');
    await expect(
      save({ publishedOnWebsite: true, slug: 'q58' }),
    ).rejects.toMatchObject({ response: { code: 'SLUG_LOCKED' } });
    // Hiding it in the same request is no way round.
    await expect(
      save({ publishedOnWebsite: false, slug: 'q58' }),
    ).rejects.toMatchObject({ response: { code: 'SLUG_LOCKED' } });
    expect(prisma.product.update).not.toHaveBeenCalled();

    // Its own address sent back, or none, is not a change.
    await save({ publishedOnWebsite: true, slug: 'Q58-Max' });
    await save({ publishedOnWebsite: true });
    row(false, 'q58-max');
    await save({ publishedOnWebsite: true, slug: 'q58' });
    row(true, null);
    await save({ publishedOnWebsite: true, slug: 'q58' });
    expect(prisma.product.update).toHaveBeenCalledTimes(4);
  });

  it('refuses inquiry with missing fields or unpublished productId', async () => {
    await expect(
      svc.submitInquiry({
        shopName: 'A',
        contactName: 'B',
        phone: '123',
        message: 'hi',
      }),
    ).rejects.toThrow();

    const pid = '11111111-1111-4111-8111-111111111111';
    prisma.product.findFirst.mockResolvedValue(null);
    await expect(
      svc.submitInquiry({
        shopName: 'El Nasr Motors',
        contactName: 'Ahmed',
        phone: '01012345678',
        productId: pid,
        message: 'Need 50 units',
      }),
    ).rejects.toThrow();
  });

  it('saves valid inquiry and notifies partners', async () => {
    prisma.websiteInquiry.create.mockResolvedValue({
      id: 'inq-1',
      createdAt: new Date(),
    });
    const res = await svc.submitInquiry({
      shopName: 'El Nasr Motors',
      contactName: 'Ahmed',
      phone: '01012345678',
      message: 'Wholesale quote for Y20 MAX',
    });
    expect(res.data.id).toBe('inq-1');
    expect(notifications.createForMultipleUsers).toHaveBeenCalledTimes(1);
  });

  it('refuses invalid inquiry status update', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    prisma.websiteInquiry.findUnique.mockResolvedValue({
      id,
      status: 'NEW',
      note: null,
    });
    await expect(
      svc.updateInquiry(id, { status: 'DELETED' }, 'u1'),
    ).rejects.toThrow();
  });
});
