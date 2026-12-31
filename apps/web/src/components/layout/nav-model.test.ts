import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { NAV_GROUPS, navForRole, phoneBarItems } from './nav-model';

const keysOf = (role: string | undefined) => navForRole(role).map((g) => [g.key, g.items.map((i) => i.key)] as const);

describe('The office menu', () => {
  it('keeps everything about the online shop under one title (owner 2026-12-29)', () => {
    const menu = Object.fromEntries(keysOf('CORE_PARTNER'));
    expect(menu.store).toEqual(['onlineOrders', 'storeCustomers', 'website', 'storeStats']);
    expect(menu.catalogue).toEqual(['products', 'inventory']);
    expect(menu.selling).toEqual(['sales', 'customers']);
  });

  it('a role that may open none of them sees no bare title', () => {
    for (const role of ['ADMIN_SUPPORT', 'TEMP_INVESTOR', undefined]) expect(keysOf(role).map(([k]) => k)).not.toContain('store');
  });

  it('lists each page once, and every title is written in both languages', () => {
    const hrefs = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const { key } of NAV_GROUPS)
      for (const words of [en, ar]) expect((words.nav.groups as Record<string, string>)[key], key).toBeTruthy();
  });

  it('leaves the phone bar as it was', () => {
    expect(phoneBarItems('CORE_PARTNER').map((i) => i.key)).toEqual(['dashboard', 'sales', 'customers', 'inventory', 'cycles']);
  });
});
