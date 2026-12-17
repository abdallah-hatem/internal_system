/**
 * The navigation model: what the phone bar offers, and that it never offers a
 * page the role's own menu hides. Run with `npm run test:unit` (Node's own
 * runner — the module imports nothing, so it loads without a bundler).
 *
 * The restricted cases near the top build their own menu to prove the bar
 * follows a restriction. The real menu's restrictions are checked per role in
 * `nav-roles.test.mjs`, against the API controllers they mirror.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NAV_GROUPS,
  SYSTEM_ITEMS,
  PHONE_BAR_KEYS,
  navForRole,
  phoneBarItems,
  systemForRole,
  isActiveHref,
  isMoreActive,
} from '../src/components/layout/nav-model.ts';

const keys = (items) => items.map((i) => i.key);
const allKeys = (groups) => groups.flatMap((g) => keys(g.items));

test('the phone bar is Dashboard, Sales, Customers, Inventory, Cycles, in that order', () => {
  assert.deepEqual(keys(phoneBarItems('CORE_PARTNER')), [
    'dashboard', 'sales', 'customers', 'inventory', 'cycles',
  ]);
  assert.equal(phoneBarItems('CORE_PARTNER').find((i) => i.key === 'cycles').href, '/cycles');
});

test('every phone-bar key is a real menu entry — a renamed key cannot vanish silently', () => {
  for (const k of PHONE_BAR_KEYS) assert.ok(allKeys(NAV_GROUPS).includes(k), k);
});

test('"More" holds the whole menu, grouped as the sidebar is, bar entries included', () => {
  const groups = navForRole('CORE_PARTNER', NAV_GROUPS, ['requests']);
  assert.deepEqual(groups.map((g) => g.key), NAV_GROUPS.map((g) => g.key));
  // 15 with Website and Online orders (§24, 2026-12-17).
  assert.equal(allKeys(groups).length, 15 - SYSTEM_ITEMS.length);
  assert.equal(allKeys(groups).length + systemForRole('CORE_PARTNER').length, 15);
});

const restricted = [
  { key: 'overview', items: [{ key: 'dashboard', href: '/dashboard' }] },
  {
    key: 'selling',
    items: [
      { key: 'sales', href: '/sales', roles: ['CORE_PARTNER'] },
      { key: 'customers', href: '/customers', roles: ['CORE_PARTNER'] },
    ],
  },
  { key: 'catalogue', items: [{ key: 'inventory', href: '/inventory' }] },
  { key: 'importing', items: [{ key: 'cycles', href: '/cycles', roles: ['CORE_PARTNER', 'TEMP_INVESTOR'] }] },
];

test('an investor is not offered a bar entry their menu hides', () => {
  assert.deepEqual(keys(phoneBarItems('TEMP_INVESTOR', restricted)), ['dashboard', 'inventory', 'cycles']);
});

test('the bar is always a subset of the menu, for every role', () => {
  for (const role of ['CORE_PARTNER', 'TEMP_INVESTOR', 'SHOP', undefined]) {
    const menu = allKeys(navForRole(role, restricted));
    for (const k of keys(phoneBarItems(role, restricted))) assert.ok(menu.includes(k), `${role}: ${k}`);
  }
});

test('a group emptied by the role disappears rather than showing a bare heading', () => {
  assert.deepEqual(navForRole('TEMP_INVESTOR', restricted).map((g) => g.key), ['overview', 'catalogue', 'importing']);
});

test('no role yet (still loading) sees nothing restricted', () => {
  assert.deepEqual(keys(phoneBarItems(undefined, restricted)), ['dashboard', 'inventory']);
});

test('a role the menu does not know sees only unrestricted entries', () => {
  assert.deepEqual(keys(phoneBarItems('SOMETHING_NEW', restricted)), ['dashboard', 'inventory']);
});

test('active state matches whole path segments: /sales/x lights Sales, /salesman does not', () => {
  assert.ok(isActiveHref('/sales/abc', '/sales'));
  assert.ok(!isActiveHref('/salesman', '/sales'));
});

test('"More" is lit only on a page the bar does not reach', () => {
  const bar = phoneBarItems('CORE_PARTNER');
  assert.ok(!isMoreActive('/customers/123', bar));
  assert.ok(isMoreActive('/payments', bar));
  assert.ok(isMoreActive('/settings', bar));
});

// Instalment plans are the second tab of Payments (owner, 2026-10-16), not an
// entry of their own: no role's menu lists them, and no entry links to the old page.
test('no menu lists Payment Plans; Payments is still there for the roles that read the books', () => {
  const everything = [...allKeys(NAV_GROUPS), ...keys(SYSTEM_ITEMS)];
  assert.ok(!everything.includes('paymentPlans'));
  const hrefs = [...NAV_GROUPS.flatMap((g) => g.items), ...SYSTEM_ITEMS].map((i) => i.href);
  assert.ok(!hrefs.some((h) => h.startsWith('/payment-plans')), hrefs.join(' '));
  for (const role of ['CORE_PARTNER', 'ADMIN_SUPPORT', 'TEMP_INVESTOR']) {
    assert.ok(!allKeys(navForRole(role)).includes('paymentPlans'), role);
  }
  assert.ok(allKeys(navForRole('CORE_PARTNER')).includes('payments'));
});

// v2 has no Requests entry in the menu (owner, v2 redesign, 2026-12): the
// page is still there at /requests behind its switch (lib/features.ts), but
// nothing in the menu leads to it, whichever way the switch is set.
const REQUEST_HREFS = ['/requests', '/order-requests', '/import-requests'];

test('v2 offers no Requests entry to any role, with the switch on or off', () => {
  for (const features of [[], ['requests']]) {
    for (const role of ['CORE_PARTNER', 'ADMIN_SUPPORT', 'TEMP_INVESTOR', undefined]) {
      const items = navForRole(role, NAV_GROUPS, features).flatMap((g) => g.items);
      assert.deepEqual(items.filter((i) => /requests/i.test(i.key)), [], `${role} ${features}`);
      assert.ok(!items.some((i) => REQUEST_HREFS.some((h) => isActiveHref(i.href, h))), `${role} ${features}`);
    }
  }
});

test('switching Requests on or off leaves the menu and the phone bar alone', () => {
  for (const role of ['CORE_PARTNER', 'ADMIN_SUPPORT', 'TEMP_INVESTOR']) {
    assert.deepEqual(navForRole(role, NAV_GROUPS, ['requests']), navForRole(role, NAV_GROUPS, []), role);
    assert.deepEqual(keys(phoneBarItems(role, NAV_GROUPS, ['requests'])), keys(phoneBarItems(role)), role);
  }
});

test('a switchable entry shows only when its feature is passed — a caller that forgets gets it hidden', () => {
  // The mechanism stays for the next switchable page; no v2 entry uses it.
  const groups = [{ key: 'g', items: [{ key: 'a', href: '/a' }, { key: 'b', href: '/b', feature: 'requests' }] }];
  assert.deepEqual(allKeys(navForRole('CORE_PARTNER', groups)), ['a']);
  assert.deepEqual(allKeys(navForRole('CORE_PARTNER', groups, [])), ['a']);
  assert.deepEqual(allKeys(navForRole('CORE_PARTNER', groups, ['requests'])), ['a', 'b']);
});
