import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAddress } from '@/test/address';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { CustomerStatement, type Statement } from './customer-statement';

/**
 * The statement as a story (owner 2026-12-27): the newest first, its opening
 * balance last, what each movement did and the balance after it. Paper keeps
 * the table from the oldest down.
 *
 * Its profit (owner 2026-10-23): the server's figure per row, green made and
 * red lost, none for cash moving, the period's beside the closing balance —
 * and on screen only: a printed statement, its PDF and its
 * CSV may go to the shop, so none of them carry it.
 */

const answer = vi.hoisted(() => ({ statement: null as unknown, asked: null as unknown }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => window.location.pathname,
  useSearchParams: () => useAddress(),
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (_url: string, cfg: { params: object }) => {
      answer.asked = cfg.params;
      return Promise.resolve({ data: { data: answer.statement } });
    },
  },
}));
const csv = vi.hoisted(() => ({ columns: [] as { header: string }[] }));
vi.mock('@/lib/export-csv', () => ({
  datedFilename: (n: string) => n,
  downloadCsv: (_name: string, _rows: unknown[], columns: { header: string }[]) => {
    csv.columns = columns;
  },
}));

afterEach(() => {
  cleanup();
  csv.columns = [];
});

const row = (kind: string, effect: string, balance: string, profit: string | null, reference = 'SO-1') => ({
  kind, date: '2026-10-05', reference, orders: ['SO-1'], amount: effect.replace('-', ''), effect, balance, method: kind === 'PAYMENT' ? 'CASH' : null, profit,
});

const statement = (extra: Partial<Statement> = {}): Statement =>
  ({
    customer: { id: 'c1', displayName: 'Koshary', phone: null },
    from: null,
    to: null,
    openingBalance: '0.00',
    rows: [
      row('SALE', '12500.00', '12500.00', '3300.00'),
      row('PAYMENT', '-5000.00', '7500.00', null, 'PAY-1'),
      row('RETURN', '-2500.00', '5000.00', '-600.00', 'RET-1'),
      row('ADJUSTMENT', '-800.00', '4200.00', '-800.00'),
    ],
    debits: '12500.00',
    credits: '8300.00',
    closingBalance: '4200.00',
    profit: '1900.00',
    ...extra,
  }) as Statement;

function show(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
        <CustomerStatement customerId="c1" customerName="Koshary" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('the statement as a story', () => {
  it('the newest first, the opening balance last, each with what it did and the balance after it', async () => {
    answer.statement = statement();
    show();
    const story = await screen.findByTestId('statement-cards');
    const rows = within(story).getAllByTestId('statement-row');
    expect(rows.map((r) => r.dataset.kind)).toEqual(['ADJUSTMENT', 'RETURN', 'PAYMENT', 'SALE']);
    expect(rows[3].textContent).toContain('+12,500.00 EGP');
    expect(rows[3].textContent).toContain('Owes 12,500.00 EGP');
    expect(rows[2].textContent).toContain('-5,000.00 EGP');
    expect(story.querySelector('ol')!.lastElementChild!.getAttribute('data-testid')).toBe('statement-opening');
    expect(within(story).getByTestId('statement-closing-balance').textContent).toBe('4,200.00 EGP');
  });

  it('a customer in credit is said to be owed, never "Owes -500"; a refund in cash changes nothing', async () => {
    answer.statement = statement({
      rows: [row('PAYMENT', '-500.00', '-500.00', null, 'PAY-9'), row('RETURN', '0.00', '-500.00', '-10.00')] as Statement['rows'],
      closingBalance: '-500.00',
    });
    show();
    const [cashReturn, paid] = await screen.findAllByTestId('statement-row');
    expect(paid.textContent).toContain('We owe them 500.00 EGP');
    expect(paid.textContent).not.toContain('Owes');
    expect(cashReturn.textContent).toContain('—');
    expect(screen.getByTestId('statement-closing-balance').textContent).toBe('-500.00 EGP');
  });

  it('nothing in these dates: it says so, and still opens and closes', async () => {
    answer.statement = statement({ rows: [], openingBalance: '300.00', closingBalance: '300.00', debits: '0.00', credits: '0.00' });
    show();
    const story = await screen.findByTestId('statement-cards');
    expect(story.textContent).toContain(en.customers.statement.empty);
    expect(within(story).getByTestId('statement-opening').textContent).toContain('300.00');
    expect(within(story).getByTestId('statement-closing-balance').textContent).toContain('300.00');
  });

  it('paper keeps the table, the oldest first, and only paper; the story never prints', async () => {
    answer.statement = statement();
    show();
    const table = await screen.findByTestId('statement-table');
    expect(within(table).getAllByTestId('statement-paper-row').map((r) => r.dataset.kind)).toEqual(['SALE', 'PAYMENT', 'RETURN', 'ADJUSTMENT']);
    expect(table.closest('.print\\:block')!.className).toContain('hidden');
    expect(within(table).getByTestId('statement-paper-closing-balance').textContent).toBe('4,200.00 EGP');
    expect(screen.getByTestId('statement-cards').className).toContain('print:hidden');
  });
});

describe('a shop with branches', () => {
  it('each row names its branch, on screen and on paper, with no paper column of its own', async () => {
    const rows = statement().rows.map((r, i) => ({ ...r, branches: i === 0 ? ['Mokattam', 'LS2'] : [] })) as Statement['rows'];
    answer.statement = statement({ rows });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
          <CustomerStatement customerId="c1" customerName="Koshary" showBranches />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    const branches = await screen.findAllByTestId('statement-branch');
    expect(branches[3].textContent).toContain('Mokattam, LS2');
    expect(branches[0].textContent).toContain(en.branches.noBranch);
    expect(screen.getAllByTestId('statement-paper-branch')[0].textContent).toContain('Mokattam, LS2');
    expect(within(screen.getByTestId('statement-table')).getAllByRole('columnheader')).toHaveLength(5);
  });
});

describe('its profit', () => {
  it('the server’s figure on each sale, return and cut, green made, red lost; none on a payment; the period’s beside the closing balance', async () => {
    answer.statement = statement();
    show();
    const [cut, returned, paid, sale] = await screen.findAllByTestId('statement-row');
    expect(within(sale).getByTestId('statement-profit').textContent).toBe('3,300.00 EGP');
    expect(sale.querySelector('[data-testid="statement-profit"] .text-success')).toBeTruthy();
    expect(within(returned).getByTestId('statement-profit').querySelector('.text-destructive')).toBeTruthy();
    expect(within(cut).getByTestId('statement-profit').textContent).toBe('-800.00 EGP');
    expect(within(paid).queryByTestId('statement-profit')).toBeNull();
    const closing = screen.getByTestId('statement-closing-profit');
    expect(closing.textContent).toBe('1,900.00 EGP');
    expect(closing.querySelector('.text-success')).toBeTruthy();
  });

  it('a period at a loss closes red', async () => {
    answer.statement = statement({ profit: '-200.00' });
    show();
    const closing = await screen.findByTestId('statement-closing-profit');
    expect(closing.querySelector('.text-destructive')).toBeTruthy();
  });

  it('never on paper: the table has no Profit column and none of its figures', async () => {
    answer.statement = statement();
    show();
    const table = await screen.findByTestId('statement-table');
    expect(within(table).queryByRole('columnheader', { name: en.customers.statement.profit })).toBeNull();
    for (const figure of ['3,300.00', '1,900.00', '-600.00']) expect(table.textContent).not.toContain(figure);
  });

  it('the CSV the office exports carries no profit', async () => {
    answer.statement = statement();
    show();
    await screen.findByTestId('statement-table');
    fireEvent.click(screen.getByRole('button', { name: /csv|export/i }));
    expect(csv.columns.length).toBeGreaterThan(0);
    expect(csv.columns.map((c) => c.header)).not.toContain(en.customers.statement.profit);
  });

  it('an older API that sends no profit: no word of it, the statement as before', async () => {
    const old = statement();
    delete (old as Partial<Statement>).profit;
    old.rows = old.rows.map(({ profit: _p, ...r }) => r) as Statement['rows'];
    answer.statement = old;
    show();
    const story = await screen.findByTestId('statement-cards');
    expect(within(story).getAllByTestId('statement-row')).toHaveLength(4);
    expect(story.textContent).not.toContain(en.customers.statement.profit);
  });

  it('in Arabic: the word translated, Latin digits', async () => {
    answer.statement = statement();
    show('ar');
    const story = await screen.findByTestId('statement-cards');
    expect(within(story).getAllByTestId('statement-row')[3].textContent).toContain(ar.customers.statement.profit);
    expect(within(story).getByTestId('statement-closing-profit').textContent).toMatch(/1,900\.00/);
    expect(story.textContent).not.toMatch(/[٠-٩]/);
  });
});

describe('his money with us (§7c, owner 2026-12-30)', () => {
  /** 100,000 before anything was agreed, then an order of 60,000 paid from it, then 10,000 given back. */
  const WITH_US = (): Partial<Statement> => ({
    rows: [
      { ...row('PAYMENT', '0.00', '0.00', null, 'TRF-1'), orders: [], amount: '100000.00', unapplied: '100000.00', withUs: '100000.00', note: 'for about 400 headsets' },
      { ...row('SALE', '60000.00', '60000.00', null), withUs: '100000.00' },
      { ...row('BALANCE_USED', '-60000.00', '0.00', null), withUs: '40000.00' },
      { ...row('GIVEN_BACK', '0.00', '0.00', null), reference: null, orders: [], amount: '10000.00', method: 'CASH', withUs: '30000.00' },
    ] as unknown as Statement['rows'],
    debits: '60000.00',
    credits: '60000.00',
    closingBalance: '0.00',
    closingWithUs: '30000.00',
  });

  it('each movement says what it was, and what of his is with us after it', async () => {
    answer.statement = statement(WITH_US());
    show();
    const [given, used, , paid] = await screen.findAllByTestId('statement-row');
    expect(paid.textContent).toContain('100,000.00 kept as his balance');
    expect(paid.textContent!.replace(/[\u2066-\u2069]/g, '')).toContain('“for about 400 headsets”');
    expect(used.textContent).toContain(en.customers.statement.kind.BALANCE_USED);
    expect(used.textContent).toContain('-60,000.00');
    // Its order is said once, not as a reference and again as what it paid.
    expect(used.textContent!.split('SO-1')).toHaveLength(2);
    // Nothing he owes moved, so the amount is in the words.
    expect(given.textContent).toContain('10,000.00');
    expect(given.textContent).toContain('—');
    for (const [el, left] of [[paid, '100,000.00'], [used, '40,000.00'], [given, '30,000.00']] as const) {
      expect(el.textContent).toContain(en.customers.statement.withUs.replace('{amount}', left));
    }
  });

  it('the end says it beside what he owes, on screen and on paper, never mixed into it', async () => {
    answer.statement = statement(WITH_US());
    show();
    expect((await screen.findByTestId('statement-closing-with-us')).textContent).toContain('30,000.00');
    expect(screen.getByTestId('statement-closing-balance').textContent).toBe('0.00 EGP');
    const paper = screen.getByTestId('statement-paper-with-us');
    expect(paper.textContent).toContain(en.customers.statement.closingWithUs);
    expect(paper.textContent).toContain('30,000.00');
    expect(screen.getByTestId('statement-paper-closing-balance').textContent).toBe('0.00 EGP');
  });

  it('all used up in these dates still says 0.00; nobody who never had any is told so', async () => {
    answer.statement = statement({ ...WITH_US(), closingWithUs: '0.00' });
    show();
    expect((await screen.findByTestId('statement-closing-with-us')).textContent).toContain('0.00');
    cleanup();
    answer.statement = statement({ closingWithUs: '0.00' });
    show();
    await screen.findByTestId('statement-cards');
    expect(screen.queryByTestId('statement-closing-with-us')).toBeNull();
    expect(screen.queryByTestId('statement-paper-with-us')).toBeNull();
  });

  it('a branch’s statement does not state it: his balance is the customer’s', async () => {
    answer.statement = statement({ closingWithUs: null });
    show();
    await screen.findByTestId('statement-cards');
    expect(screen.queryByTestId('statement-closing-with-us')).toBeNull();
  });

  it('in Arabic, every new word is Arabic', async () => {
    answer.statement = statement(WITH_US());
    show('ar');
    const [given, used] = await screen.findAllByTestId('statement-row');
    expect(used.textContent).toContain(ar.customers.statement.kind.BALANCE_USED);
    expect(given.textContent).toContain(ar.customers.statement.kind.GIVEN_BACK.split('{')[0].trim());
    expect(screen.getByTestId('statement-cards').textContent).not.toMatch(/balance|Given back/i);
  });
});

describe('its dates are in the address (owner 2026-12-30)', () => {
  afterEach(() => window.history.replaceState(null, '', '/en/customers/c1'));

  it('opens on them, and clearing them takes them off and keeps the open tab', async () => {
    window.history.replaceState(null, '', '/en/customers/c1?tab=statement&from=2026-10-01&to=2026-10-31');
    answer.statement = statement();
    show();
    await screen.findAllByText('SO-1', { exact: false });
    expect(answer.asked).toEqual({ from: '2026-10-01', to: '2026-10-31', branch: undefined });
    fireEvent.click(screen.getByTestId('statement-dates-clear'));
    await waitFor(() => expect(answer.asked).toEqual({ from: undefined, to: undefined, branch: undefined }));
    expect(window.location.search).toBe('?tab=statement');
  });

  it.each(['soon', '2026-13-40', '10/01/2026'])('a day there is not (%s) is no day, never asked for', async (from) => {
    window.history.replaceState(null, '', '/en/customers/c1?from=' + encodeURIComponent(from));
    answer.statement = statement();
    show();
    await screen.findAllByText('SO-1', { exact: false });
    expect(answer.asked).toEqual({ from: undefined, to: undefined, branch: undefined });
  });
});
