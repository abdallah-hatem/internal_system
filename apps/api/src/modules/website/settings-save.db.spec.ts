import { randomUUID } from 'crypto';
import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { API_PREFIX, OUTSIDE_API_PREFIX } from '../../common/api-prefix';
import { AllExceptionsFilter } from '../../common/filters/http-exception.filter';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ShopSettingsService } from '../shop/shop-settings.service';
import { WebsiteController } from './website.controller';
import { WebsiteService } from './website.service';
import { SITE_SETTINGS_AUDIT_ID } from './site-settings-audit';

/**
 * Saving the office's Site settings and Shop settings over HTTP, against a real
 * Postgres and the real audit log (UI audit 2026-12-17, finding A).
 *
 * The Site settings save wrote the row, then passed the singleton's id
 * 'default' to the audit log's uuid column: Postgres refused, the request
 * answered 500, and the office said "unexpected error" about a save that had
 * happened. Every unit test mocked the audit log, so none of them could see it.
 *
 * The settings row is a singleton: it is read first and put back after.
 *
 *   eval "$(scripts/agent-env.sh <name>)"
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest settings-save.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

/** Who the request is from: set per test, read by the stand-in for the JWT guard. */
let caller: { id: string; role: string } | undefined;
class SignedIn implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    ctx.switchToHttp().getRequest<{ user?: unknown }>().user = caller;
    return true;
  }
}

suite('saving the website settings (Postgres, HTTP)', () => {
  let prisma: PrismaClient;
  let app: INestApplication;
  let base: string;
  let partner: string;
  let investor: string;
  let saved: Awaited<ReturnType<PrismaClient['siteSettings']['findUnique']>>;

  const put = (path: string, body: unknown) =>
    fetch(`${base}/${API_PREFIX}/website/${path}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const auditRows = (entityType: string, actorUserId: string) =>
    prisma.auditLog.findMany({
      where: { entityType, actorUserId },
      orderBy: { occurredAt: 'asc' },
    });

  const site = (brandNameEn: string) => ({
    brandNameEn,
    brandNameAr: 'إس آند إف',
    taglineEn: 'Tagline',
    taglineAr: 'شعار',
    heroTitleEn: 'Ride further',
    heroTitleAr: 'اركب أبعد',
    heroSubtitleEn: '',
    heroSubtitleAr: '',
    heroImageUrl: '',
    whatsappNumber: '+201012345678',
    phoneNumber: '',
    addressEn: '',
    addressAr: '',
    showPricesGlobally: true,
    maintenanceMode: false,
  });

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    saved = await prisma.siteSettings.findUnique({ where: { id: 'default' } });

    const tag = randomUUID().slice(0, 8);
    const user = (role: 'CORE_PARTNER' | 'TEMP_INVESTOR') =>
      prisma.user.create({
        data: {
          email: `site-save-${role}-${tag}@example.com`,
          passwordHash: 'x',
          role,
        },
      });
    partner = (await user('CORE_PARTNER')).id;
    investor = (await user('TEMP_INVESTOR')).id;

    const moduleRef = await Test.createTestingModule({
      controllers: [WebsiteController],
      providers: [
        WebsiteService,
        ShopSettingsService,
        AuditService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: NotificationsService,
          useValue: { createForMultipleUsers: () => Promise.resolve() },
        },
      ],
    })
      .overrideGuard(AuthGuard('jwt'))
      .useClass(SignedIn)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix(API_PREFIX, { exclude: OUTSIDE_API_PREFIX });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app?.close();
    if (saved) {
      const { id: _id, updatedAt: _u, ...rest } = saved;
      await prisma.siteSettings.update({
        where: { id: 'default' },
        data: rest as never,
      });
    }
    await prisma.auditLog.deleteMany({
      where: { actorUserId: { in: [partner, investor] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [partner, investor] } },
    });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    caller = { id: partner, role: 'CORE_PARTNER' };
  });

  it('Site settings: the save answers 200 and files one audit row under the settings id', async () => {
    const res = await put('settings', site('Saved once'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { brandNameEn: string } };
    expect(body.data.brandNameEn).toBe('Saved once');

    const rows = await auditRows('SiteSettings', partner);
    expect(rows).toHaveLength(1);
    expect(rows[0].entityId).toBe(SITE_SETTINGS_AUDIT_ID);
    expect(rows[0].action).toBe('UPDATE');
    expect((rows[0].afterJson as { brandNameEn: string }).brandNameEn).toBe(
      'Saved once',
    );
  });

  it('the second save works too, and adds a second row to the same history', async () => {
    const res = await put('settings', site('Saved twice'));
    expect(res.status).toBe(200);
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(row.brandNameEn).toBe('Saved twice');

    const rows = await auditRows('SiteSettings', partner);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.entityId))).toEqual(
      new Set([SITE_SETTINGS_AUDIT_ID]),
    );
  });

  it('contact details and page links are saved as they will be opened, and reach the store', async () => {
    const res = await put('settings', {
      ...site('Saved twice'),
      phoneNumber: '01000000000',
      contactEmail: ' shop@example.com ',
      facebookUrl: 'facebook.com/shop',
      instagramUrl: 'http://www.instagram.com/shop/',
      tiktokUrl: '',
      youtubeUrl: 'https://m.youtube.com/@shop',
    });
    expect(res.status).toBe(200);
    const config = await new ShopSettingsService(
      prisma as never,
      {} as never,
    ).publicConfig();
    expect(config.phoneNumber).toBe('01000000000');
    expect(config.contactEmail).toBe('shop@example.com');
    // In the order they are shown, and none for the one that is not set.
    expect(config.social).toEqual([
      { network: 'facebook', url: 'https://facebook.com/shop' },
      { network: 'instagram', url: 'https://www.instagram.com/shop/' },
      { network: 'youtube', url: 'https://m.youtube.com/@shop' },
    ]);
  });

  it('a save from an office page opened before these fields existed keeps them', async () => {
    expect((await put('settings', site('Saved twice'))).status).toBe(200);
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(row.contactEmail).toBe('shop@example.com');
    expect(row.facebookUrl).toBe('https://facebook.com/shop');
  });

  it('an emptied field is cleared, and one wrong link saves nothing at all', async () => {
    const wrong = await put('settings', {
      ...site('Never'),
      facebookUrl: '',
      tiktokUrl: 'https://instagram.com/shop',
    });
    expect(wrong.status).toBe(400);
    let row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(row.facebookUrl).toBe('https://facebook.com/shop');
    await put('settings', { ...site('Saved twice'), facebookUrl: '' });
    row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(row.facebookUrl).toBe('');
    await prisma.auditLog.deleteMany({
      where: {
        entityType: 'SiteSettings',
        actorUserId: partner,
        occurredAt: {
          gt: (await auditRows('SiteSettings', partner))[1].occurredAt,
        },
      },
    });
  });

  it('a refused save writes nothing: no row change, no audit row', async () => {
    const res = await put('settings', {
      ...site('Never'),
      whatsappNumber: '12',
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'VALIDATION_FAILED',
    );
    const row = await prisma.siteSettings.findUniqueOrThrow({
      where: { id: 'default' },
    });
    expect(row.brandNameEn).toBe('Saved twice');
    expect(await auditRows('SiteSettings', partner)).toHaveLength(2);
  });

  it('a temporary investor is refused with a code, and nothing is written', async () => {
    caller = { id: investor, role: 'TEMP_INVESTOR' };
    const res = await put('settings', site('Investor'));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'ROLE_NOT_ALLOWED',
    );
    expect(await auditRows('SiteSettings', investor)).toHaveLength(0);
  });

  it('Shop settings: the save answers 200 and files its audit row under the same settings id', async () => {
    const current = await new ShopSettingsService(
      prisma as unknown as PrismaService,
      {} as AuditService,
    ).read();
    const res = await put('shop-settings', current);
    expect(res.status).toBe(200);
    const rows = await auditRows('ShopSettings', partner);
    expect(rows).toHaveLength(1);
    expect(rows[0].entityId).toBe(SITE_SETTINGS_AUDIT_ID);
  });
});
