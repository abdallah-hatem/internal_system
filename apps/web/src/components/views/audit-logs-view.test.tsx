import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import { openFilters } from '@/components/ui/list-filters.testing';
import en from '@/i18n/locales/en.json';
import AuditLogsView from './audit-logs-view';

/**
 * The audit log's "Who" filter (owner 2026-10-18: "In audit logs I need to
 * filter by the 3 users, me, Fares & Shady"). People are listed and shown by
 * their partner name, never their email; the choice lives in the address; it
 * narrows together with the record type and the search.
 */

// ── The address bar: replace() writes it, useSearchParams() re-reads it ──
const nav = vi.hoisted(() => {
  let query = '';
  const subs = new Set<() => void>();
  return {
    get query() {
      return query;
    },
    set(q: string) {
      query = q;
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
    replace: vi.fn(),
  };
});
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore(nav.subscribe, () => nav.query, () => nav.query)),
  usePathname: () => '/en/settings',
  useRouter: () => ({
    push: vi.fn(),
    replace: (href: string) => {
      nav.replace(href);
      nav.set(href.split('?')[1] ?? '');
    },
  }),
}));

// ── People and rows ──────────────────────────────────────────────────────
const OWNER = '11111111-1111-4111-8111-111111111111';
const FARES = '22222222-2222-4222-8222-222222222222';
const SHADY = '33333333-3333-4333-8333-333333333333';
const SUPPORT = '44444444-4444-4444-8444-444444444444';
const SHOP = '55555555-5555-4555-8555-555555555555';
const INVESTOR = '66666666-6666-4666-8666-666666666666';
const GHOST = '99999999-9999-4999-8999-999999999999';

const USERS = [
  { id: OWNER, email: 'ahkortam@x.test', role: 'CORE_PARTNER', partner: { displayName: 'Abdallah' } },
  { id: FARES, email: 'f.elsayed@x.test', role: 'CORE_PARTNER', partner: { displayName: 'Fares' } },
  { id: SHADY, email: 's.k@x.test', role: 'CORE_PARTNER', partner: { displayName: 'Shady' } },
  { id: SUPPORT, email: 'support@x.test', role: 'ADMIN_SUPPORT', partner: null },
  { id: SHOP, email: 'nile-motors@x.test', role: 'SHOP_OWNER_PORTAL', partner: null },
  { id: INVESTOR, email: 'ivo@x.test', role: 'TEMP_INVESTOR', partner: { displayName: 'Investor Ivo' } },
];

const row = (id: string, actorUserId: string | null, entityType: string, entityLabel: string | null, over: Record<string, unknown> = {}) => {
  const u = USERS.find((x) => x.id === actorUserId);
  return {
    id,
    actorUserId,
    // What the API sends: the partner's name beside the email (audit.controller).
    actor: u ? { email: u.email, displayName: u.partner?.displayName ?? null } : null,
    action: 'CREATE',
    entityType,
    entityId: id,
    entityLabel,
    occurredAt: '2026-10-18T09:00:00Z',
    ...over,
  };
};

let ROWS = [
  row('r1', OWNER, 'SaleOrder', 'ORD-2026-00001'),
  row('r2', FARES, 'Payment', 'PAY-FARES'),
  row('r3', SHADY, 'SaleOrder', 'ORD-2026-00003'),
  row('r4', FARES, 'SaleOrder', 'ORD-2026-00004'),
  row('r5', null, 'SaleOrder', 'ORD-SYSTEM'),
  // Someone the users list no longer has, and the API could not name.
  row('r6', GHOST, 'SaleOrder', 'ORD-GHOST'),
];

const SEEDED = ROWS;

const gets: { url: string; params: Record<string, unknown> }[] = [];
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, unknown> }) => {
      const params = opts?.params ?? {};
      gets.push({ url, params });
      if (url === '/users') return Promise.resolve({ data: { data: USERS, meta: { nextCursor: null } } });
      if (url === '/audit-logs') {
        // The server's own filtering and search (audit.controller findAll):
        // who, by name or email, and the record.
        const term = String(params.search ?? '').toLowerCase();
        const data = ROWS.filter(
          (r) =>
            (!params.entityType || r.entityType === params.entityType) &&
            (!params.action || r.action === params.action) &&
            (!params.actorUserId || r.actorUserId === params.actorUserId) &&
            (!term ||
              [r.actor?.email, r.actor?.displayName, r.entityLabel].some((v) => v?.toLowerCase().includes(term))),
        );
        return Promise.resolve({
          data: { data, meta: { nextCursor: null, total: data.length, totalPages: Math.ceil(data.length / 10) } },
        });
      }
      if (url.startsWith('/audit-logs/')) {
        return Promise.resolve({ data: { data: ROWS.find((r) => url.endsWith(r.id)) } });
      }
      return Promise.reject(new Error(`unexpected GET ${url}`));
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

function renderIn(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <AuditLogsView />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** Who each sentence names, top to bottom. */
const actors = () => screen.queryAllByTestId('audit-actor').map((c) => c.textContent);
/** The records the feed shows, by the label they read as. */
const records = () =>
  [...document.querySelectorAll('[data-testid="audit-actor"]')].map(
    (c) => c.closest('[data-testid="audit-sentence"]')!.textContent!.match(/ORD-[\w-]+|PAY-\w+/)![0],
  );
const whoTrigger = () => {
  openFilters();
  return within(screen.getByTestId('audit-actor-filter')).getByRole('combobox');
};
const typeTrigger = () => {
  openFilters();
  return within(screen.getByTestId('audit-type-filter')).getByRole('combobox');
};
const actionTrigger = () => {
  openFilters();
  return within(screen.getByTestId('audit-action-filter')).getByRole('combobox');
};

async function pickWho(name: string) {
  fireEvent.click(whoTrigger());
  const option = (await screen.findAllByRole('option')).find((o) => o.textContent === name);
  if (!option) throw new Error(`no option ${name}`);
  fireEvent.click(option);
}

async function pickType(label: string) {
  fireEvent.click(typeTrigger());
  const option = (await screen.findAllByRole('option')).find((o) => o.textContent === label);
  fireEvent.click(option!);
}

async function pickAction(label: string) {
  fireEvent.click(actionTrigger());
  const option = (await screen.findAllByRole('option')).find((o) => o.textContent === label);
  fireEvent.click(option!);
}

const allLoaded = () => waitFor(() => expect(records()).toHaveLength(ROWS.length));

beforeEach(() => {
  vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, url) => {
    nav.replace(String(url));
    nav.set(String(url).split('?')[1] ?? '');
  });
  nav.set('view=audit-logs');
  nav.replace.mockReset();
  gets.length = 0;
  ROWS = SEEDED;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the audit log’s Who filter', () => {
  it('lists Everyone, then the office’s people by name — never by email, and not shops or investors', async () => {
    renderIn();
    await allLoaded();
    expect(whoTrigger().textContent).toContain('Everyone');
    fireEvent.click(whoTrigger());
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(['Everyone', 'Abdallah', 'Fares', 'Shady', 'support@x.test']);
  });

  it('the rows name each person the way the filter does; the system and a gone account get words, not blanks or ids', async () => {
    renderIn();
    await allLoaded();
    expect(actors()).toEqual(['Abdallah', 'Fares', 'Shady', 'Fares', 'System', 'Former user']);
    expect(document.body.textContent).not.toContain('f.elsayed@x.test');
    expect(document.body.textContent).not.toContain(GHOST);
  });

  it('in Arabic, the same people and the Arabic words for the rest', async () => {
    renderIn('ar');
    await waitFor(() => expect(actors()).toHaveLength(ROWS.length));
    expect(actors()).toEqual(['Abdallah', 'Fares', 'Shady', 'Fares', ar.auditLogs.systemActor, ar.auditLogs.formerUser]);
    expect(whoTrigger().textContent).toContain(ar.auditLogs.everyone);
  });

  it('choosing Fares shows only Fares’s rows, asks the API for him, and writes him into the address beside the view', async () => {
    renderIn();
    await allLoaded();
    await pickWho('Fares');
    await waitFor(() => expect(records()).toEqual(['PAY-FARES', 'ORD-2026-00004']));
    expect(new Set(actors())).toEqual(new Set(['Fares']));
    expect(gets.some((g) => g.url === '/audit-logs' && g.params.actorUserId === FARES)).toBe(true);
    expect(nav.replace).toHaveBeenLastCalledWith(`/en/settings?view=audit-logs&actor=${FARES}`);
    expect(whoTrigger().textContent).toContain('Fares');
  });

  it('with the record type too: Fares’s sale orders only', async () => {
    renderIn();
    await allLoaded();
    await pickWho('Fares');
    await pickType(en.codes.entityType.SaleOrder);
    await waitFor(() => expect(records()).toEqual(['ORD-2026-00004']));
  });

  it('with the search too: a search inside Fares’s rows, and one that only someone else matches finds nothing', async () => {
    renderIn();
    await allLoaded();
    await pickWho('Fares');
    await waitFor(() => expect(records()).toHaveLength(2));
    const search = screen.getByPlaceholderText(en.auditLogs.search);
    // The search is sent to the server once typing rests (2026-10-25).
    fireEvent.change(search, { target: { value: '00004' } });
    await waitFor(() => expect(records()).toEqual(['ORD-2026-00004']));
    expect(gets.at(-1)?.params).toMatchObject({ search: '00004', actorUserId: FARES });
    fireEvent.change(search, { target: { value: 'Shady' } });
    await waitFor(() => expect(records()).toEqual([]));
  });

  it('the search finds a person by name, not only by email', async () => {
    renderIn();
    await allLoaded();
    fireEvent.change(screen.getByPlaceholderText(en.auditLogs.search), { target: { value: 'shady' } });
    await waitFor(() => expect(records()).toEqual(['ORD-2026-00003']));
  });

  it('Everyone restores every row and takes the person out of the address, the view kept', async () => {
    renderIn();
    await allLoaded();
    await pickWho('Shady');
    await waitFor(() => expect(records()).toEqual(['ORD-2026-00003']));
    await pickWho('Everyone');
    await allLoaded();
    expect(nav.replace).toHaveBeenLastCalledWith('/en/settings?view=audit-logs');
    expect(whoTrigger().textContent).toContain('Everyone');
  });

  it('a second visit: the person is read back from the address, and only their rows are asked for', async () => {
    nav.set(`view=audit-logs&actor=${SHADY}`);
    renderIn();
    await waitFor(() => expect(records()).toEqual(['ORD-2026-00003']));
    expect(whoTrigger().textContent).toContain('Shady');
    // Never an unfiltered fetch first: the address names a person, so the list waits for the people.
    expect(gets.filter((g) => g.url === '/audit-logs').every((g) => g.params.actorUserId === SHADY)).toBe(true);
  });

  it('a stale link to someone who is not on the list falls back to everyone, and never asks the API for them', async () => {
    nav.set(`view=audit-logs&actor=${GHOST}`);
    renderIn();
    await allLoaded();
    expect(whoTrigger().textContent).toContain('Everyone');
    expect(gets.some((g) => g.params.actorUserId === GHOST)).toBe(false);
  });

  it('an address with something that is not an id is ignored, not sent', async () => {
    nav.set('view=audit-logs&actor=fares');
    renderIn();
    await allLoaded();
    expect(whoTrigger().textContent).toContain('Everyone');
    expect(gets.some((g) => 'actorUserId' in g.params)).toBe(false);
  });

  it('the clear button on an empty result clears the person too', async () => {
    renderIn();
    await allLoaded();
    await pickWho('Shady');
    await waitFor(() => expect(records()).toHaveLength(1));
    fireEvent.change(screen.getByPlaceholderText(en.auditLogs.search), { target: { value: 'nothing-like-this' } });
    const clear = (await screen.findAllByRole('button', { name: en.common.clearSearchAndFilters }))[0];
    fireEvent.click(clear);
    await allLoaded();
    expect(nav.replace).toHaveBeenLastCalledWith('/en/settings?view=audit-logs');
  });

  it('the detail dialog names the person, and says System for an action with no one behind it', async () => {
    renderIn();
    await allLoaded();
    const viewButtons = () => screen.getAllByTitle(en.common.view);
    fireEvent.click(viewButtons()[1]);
    expect((await screen.findByTestId('audit-detail-actor')).textContent).toBe('Fares');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('audit-detail-actor')).toBeNull());
    fireEvent.click(viewButtons()[4]);
    expect((await screen.findByTestId('audit-detail-actor')).textContent).toBe('System');
  });
});

describe('the audit log read as sentences', () => {
  const sentences = () => screen.getAllByTestId('audit-sentence').map((p) => p.textContent);
  const seed = (...rows: ReturnType<typeof row>[]) => {
    ROWS = rows;
  };
  const loaded = () => waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(ROWS.length));

  it('says who did what to which record, in each language', async () => {
    seed(
      row('r1', FARES, 'SaleOrder', 'ORD-1', { action: 'CONFIRM' }),
      row('r2', null, 'ImportCycle', 'CYC-1', { action: 'TRANSITION' }),
      row('r3', SHADY, 'CurrencyRate', 'CNY', { action: 'UPDATE' }),
    );
    renderIn();
    await loaded();
    expect(sentences()).toEqual(['Fares confirmed a sale order ORD-1', 'System moved a cycle CYC-1', 'Shady updated an exchange rate CNY']);
    cleanup();
    renderIn('ar');
    await loaded();
    expect(sentences()[0]).toBe('تأكيد طلب بيع ORD-1 بواسطة Fares');
  });

  it('a record that is gone is named by its type once, not twice; an action nobody has worded still reads', async () => {
    seed(row('r1', FARES, 'Category', null, { action: 'DELETE' }), row('r2', FARES, 'Payment', 'PAY-1', { action: 'SOMETHING_NEW' }));
    renderIn();
    await loaded();
    expect(sentences()[0]!.trim()).toBe('Fares deleted a category');
    expect(sentences()[1]).toBe('Fares: SOMETHING_NEW, a payment PAY-1');
  });

  it('shows the status when it moved, over any other field, and counts the rest', async () => {
    seed(
      row('r1', FARES, 'SaleOrder', 'ORD-1', {
        action: 'UPDATE',
        beforeJson: { discount: '0', status: 'DRAFT', total: '100' },
        afterJson: { discount: '5', status: 'CONFIRMED', total: '95' },
      }),
      // Nothing changed, and a pointer to another record: no line to read.
      row('r2', FARES, 'Product', 'P-1', { action: 'UPDATE', beforeJson: { name: 'A' }, afterJson: { name: 'A' } }),
      row('r3', FARES, 'Product', 'P-2', { action: 'UPDATE', beforeJson: { categoryId: OWNER }, afterJson: { categoryId: SHADY } }),
      // A field only one side recorded is not "gone": it is left to the detail.
      row('r4', FARES, 'Payment', 'PAY-1', { action: 'REVERSE', beforeJson: { amount: '10' }, afterJson: { reason: 'typo' } }),
    );
    renderIn();
    await loaded();
    const leads = screen.getAllByTestId('audit-lead');
    expect(leads).toHaveLength(1);
    expect(leads[0].textContent).toBe('Status:DraftConfirmed+2 more changes');
  });

  it('groups by the day in Cairo, not in UTC: 11 PM UTC is already tomorrow', async () => {
    seed(
      row('r1', FARES, 'SaleOrder', 'ORD-1', { occurredAt: '2026-10-17T23:30:00Z' }),
      row('r2', FARES, 'SaleOrder', 'ORD-2', { occurredAt: '2026-10-17T09:00:00Z' }),
      row('r3', FARES, 'SaleOrder', 'ORD-3', { occurredAt: '2026-10-17T08:00:00Z' }),
    );
    renderIn();
    await loaded();
    const days = screen.getAllByTestId('audit-day');
    expect(days.map((d) => [d.dataset.day, within(d).getAllByTestId('audit-row').length])).toEqual([['2026-10-18', 1], ['2026-10-17', 2]]);
    expect(within(days[0]).getByRole('heading').textContent).toBe('Sunday 18 October 2026');
  });

  it('the action is a dropdown: it narrows with the person, writes the address, and Clear takes both out', async () => {
    seed(
      row('r1', FARES, 'SaleOrder', 'ORD-1', { action: 'CONFIRM' }),
      row('r2', FARES, 'SaleOrder', 'ORD-2', { action: 'CANCEL' }),
      row('r3', SHADY, 'SaleOrder', 'ORD-3', { action: 'CONFIRM' }),
    );
    renderIn();
    await loaded();
    await pickAction(en.codes.auditAction.CONFIRM);
    await waitFor(() => expect(records()).toEqual(['ORD-1', 'ORD-3']));
    await pickWho('Shady');
    await waitFor(() => expect(records()).toEqual(['ORD-3']));
    expect(gets.at(-1)?.params).toMatchObject({ action: 'CONFIRM', actorUserId: SHADY });
    expect(nav.query).toContain('action=CONFIRM');
    await pickType(en.codes.entityType.Payment);
    fireEvent.click((await screen.findAllByRole('button', { name: en.common.clearSearchAndFilters }))[0]);
    await loaded();
    expect(nav.query).toBe('view=audit-logs');
  });

  it('a click on the row opens the detail; a click on the record’s link does not', async () => {
    seed(row('r1', FARES, 'SaleOrder', 'ORD-1', { entityHref: '/sales?order=1' }));
    renderIn();
    await loaded();
    const link = within(screen.getByTestId('audit-row')).getByRole('link');
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByTestId('audit-detail-actor')).toBeNull();
    fireEvent.click(screen.getByTestId('audit-row'));
    expect((await screen.findByTestId('audit-detail-actor')).textContent).toBe('Fares');
  });
});
