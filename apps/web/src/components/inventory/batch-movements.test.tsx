import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { BatchMovementList, type BatchMovement } from './batch-movements';

/**
 * A batch's movements as a ledger with a running balance (owner 2026-12-17,
 * option B). Each row says who and at what price (owner 2026-11-06), and how
 * many units the batch held after it; the footer checks the last of those
 * against what the batch itself says is left.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const base = { occurredAt: '2026-11-01T10:00:00Z', referenceId: null };
const MOVEMENTS: BatchMovement[] = [
  {
    ...base, id: 'm-receive', movementType: 'RECEIVE', qtyDelta: '10', referenceType: 'PURCHASE_ORDER_ITEM',
    reference: { number: 'PO-2026-0003', purchaseOrderId: 'po-3' },
    customerName: null, walkIn: false, branchName: null, unitPrice: '412.50', priceKind: 'cost', currency: 'EGP',
  },
  {
    ...base, id: 'm-sale', movementType: 'SALE', qtyDelta: '-3', referenceType: 'SALE_ORDER',
    reference: { number: 'ORD-2026-0101', saleOrderId: 'so-1' },
    customerName: 'Koshary Motors', walkIn: false, branchName: 'Shubra', unitPrice: '966.67', priceKind: 'sale', currency: 'EGP',
  },
  {
    ...base, id: 'm-return', movementType: 'RETURN', qtyDelta: '1', referenceType: 'SALE_RETURN',
    reference: { number: 'RET-2026-0009', saleOrderId: 'so-1' },
    customerName: 'Koshary Motors', walkIn: false, branchName: 'Shubra', unitPrice: '20.50', priceKind: 'refund', currency: 'USD',
  },
  {
    ...base, id: 'm-samples', movementType: 'SAMPLE_OUT', qtyDelta: '-2', referenceType: 'SAMPLES_ORDER',
    reference: { number: 'ORD-2026-0103', saleOrderId: 'so-3' },
    customerName: 'Ali Shop', walkIn: false, branchName: null, unitPrice: null, priceKind: null, currency: null,
  },
  {
    ...base, id: 'm-walkin', movementType: 'SALE', qtyDelta: '-1', referenceType: 'SALE_ORDER',
    reference: { number: 'ORD-2026-0102', saleOrderId: 'so-2' },
    customerName: null, walkIn: true, branchName: null, unitPrice: '750.00', priceKind: 'sale', currency: 'EGP',
  },
  {
    ...base, id: 'm-adjust', movementType: 'ADJUSTMENT', qtyDelta: '-1', referenceType: null, reference: null,
    customerName: null, walkIn: false, branchName: null, unitPrice: null, priceKind: null, currency: null,
  },
];

afterEach(cleanup);

function renderList(
  movements: BatchMovement[] = MOVEMENTS,
  { locale = 'en', loading = false, remaining }: { locale?: 'en' | 'ar'; loading?: boolean; remaining?: number | string | null } = {},
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        <BatchMovementList movements={movements} loading={loading} remaining={remaining} />
      </div>
    </NextIntlClientProvider>,
  );
}

/** Same time on every fixture row, so the stable sort keeps them in the given order. */
const rowOf = (id: string) => screen.getAllByTestId('batch-movement')[MOVEMENTS.findIndex((m) => m.id === id)];
const leftAfter = () => screen.getAllByTestId('movement-left-after').map((el) => el.textContent);
const verdict = () => screen.queryByTestId('movements-check-result');

const mv = (id: string, qtyDelta: number | string, occurredAt: string, extra: Partial<BatchMovement> = {}): BatchMovement => ({
  id, qtyDelta, occurredAt, movementType: Number(qtyDelta) >= 0 ? 'RECEIVE' : 'SALE', referenceType: null, reference: null, ...extra,
});

describe('the running balance: units left after each movement', () => {
  // Given oldest first, as a caller might: the ledger still reads newest first,
  // and each figure is the sum of everything up to and including that row.
  const MIXED = [
    mv('a', 30, '2026-11-04T10:00:00Z'),
    mv('b', -5, '2026-11-08T11:00:00Z'),
    mv('c', -3, '2026-11-12T18:00:00Z'),
    mv('d', -2, '2026-11-20T13:00:00Z', { movementType: 'SAMPLE_OUT' }),
    mv('e', 1, '2026-11-28T16:00:00Z', { movementType: 'RETURN' }),
    mv('f', -1, '2026-12-02T09:00:00Z', { movementType: 'WRITE_OFF' }),
    mv('g', -8, '2026-12-14T14:00:00Z'),
  ];

  it('mixed in and out, shown newest first, each row the balance after it', () => {
    renderList(MIXED, { remaining: 12 });
    expect(screen.getAllByTestId('movement-qty').map((q) => q.textContent)).toEqual(['−8', '−1', '+1', '−2', '−3', '−5', '+30']);
    expect(leftAfter()).toEqual(['12', '20', '21', '20', '22', '25', '30']);
  });

  it('the order does not depend on how the movements arrived', () => {
    renderList([...MIXED].reverse(), { remaining: 12 });
    expect(leftAfter()).toEqual(['12', '20', '21', '20', '22', '25', '30']);
  });

  it('two movements at the same moment keep the API’s order (newest first) and still add up', () => {
    const t = '2026-12-01T10:00:00Z';
    renderList([mv('later', -1, t), mv('earlier', 1, t)], { remaining: 0 });
    expect(screen.getAllByTestId('movement-qty').map((q) => q.textContent)).toEqual(['−1', '+1']);
    expect(leftAfter()).toEqual(['0', '1']);
  });

  it('a single movement: its own quantity is what is left', () => {
    renderList([mv('only', 7, '2026-11-04T10:00:00Z')], { remaining: 7 });
    expect(leftAfter()).toEqual(['7']);
    expect(screen.getByTestId('movements-check-totals').textContent).toBe('+7 / −0');
    expect(screen.getByTestId('movements-check-final').textContent).toBe('7');
  });

  it('a running figure below zero is shown as it is, not hidden or clamped', () => {
    // A sale booked before its receipt: data the business could not produce.
    renderList([mv('sale', -3, '2026-11-01T10:00:00Z'), mv('rcv', 2, '2026-11-02T10:00:00Z')], { remaining: -1 });
    expect(leftAfter()).toEqual(['−1', '−3']);
    expect(screen.getAllByTestId('movement-left-after')[1].getAttribute('data-negative')).toBe('true');
    expect(screen.getByTestId('movements-check-final').textContent).toBe('−1');
  });

  it('decimal quantities add up exactly (0.1 + 0.2 is 0.3)', () => {
    renderList([mv('a', '0.1', '2026-11-01T10:00:00Z'), mv('b', '0.2', '2026-11-02T10:00:00Z')], { remaining: '0.3' });
    expect(verdict()!.getAttribute('data-matches')).toBe('true');
  });

  it('with more than 10, the first 10 still carry the balance over all of them', () => {
    const many = Array.from({ length: 12 }, (_, i) => mv(`r${i}`, i === 0 ? 20 : -1, `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00Z`));
    renderList(many, { remaining: 9 });
    expect(leftAfter()).toHaveLength(10);
    expect(leftAfter()[0]).toBe('9');
    expect(leftAfter()[9]).toBe('18');
    expect(verdict()!.getAttribute('data-matches')).toBe('true');
  });
});

describe('the check against the batch', () => {
  const MOVES = [mv('in', 10, '2026-11-01T10:00:00Z'), mv('out', -4, '2026-11-02T10:00:00Z')];

  it('matches: says how many are left, with a tick', () => {
    renderList(MOVES, { remaining: 6 });
    const result = verdict()!;
    expect(result.getAttribute('data-matches')).toBe('true');
    expect(result.textContent).toBe('Matches the batch: 6 left');
    expect(result.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('movements-check-totals').textContent).toBe('+10 / −4');
  });

  it('the batch says a string "6.000" from the API: still a match', () => {
    renderList(MOVES, { remaining: '6.000' });
    expect(verdict()!.getAttribute('data-matches')).toBe('true');
  });

  it('does not match: a warning naming both figures, announced', () => {
    renderList(MOVES, { remaining: 9 });
    const result = verdict()!;
    expect(result.getAttribute('data-matches')).toBe('false');
    expect(result.getAttribute('role')).toBe('alert');
    expect(result.textContent).toBe('Movements give 6, the batch says 9');
  });

  it('the batch at zero while the movements leave some: a mismatch, never a quiet ✓', () => {
    renderList(MOVES, { remaining: 0 });
    expect(verdict()!.textContent).toBe('Movements give 6, the batch says 0');
  });

  it('on a phone, where the footer scrolls off to the side, the verdict is said again under the table', () => {
    renderList(MOVES, { remaining: 9 });
    const phone = screen.getByTestId('movements-check-result-phone');
    expect(phone.textContent).toBe('Movements give 6, the batch says 9');
    const frame = screen.getByTestId('batch-movements-frame');
    expect(frame.contains(phone)).toBe(false);
    expect(phone.parentElement!.className).toContain('sm:hidden');
  });

  it('without the batch’s figure it claims nothing either way', () => {
    renderList(MOVES);
    expect(screen.getByTestId('movements-check')).toBeTruthy();
    expect(verdict()).toBeNull();
  });

  it('in Arabic, the figures stay left-to-right', () => {
    renderList(MOVES, { locale: 'ar', remaining: 9 });
    const result = verdict()!;
    expect(result.textContent).toContain('6');
    expect(result.textContent).toContain('9');
    for (const bdi of Array.from(result.querySelectorAll('bdi'))) expect(bdi.getAttribute('dir')).toBe('ltr');
    expect(screen.getByTestId('movements-check').textContent).toContain(ar.inventory.movementCheck);
  });
});

describe('no movements', () => {
  it('the empty state, no table', () => {
    renderList([], { remaining: 0 });
    expect(screen.getByText(en.inventory.noMovementsTitle)).toBeTruthy();
    expect(screen.queryByTestId('batch-movements')).toBeNull();
    expect(verdict()).toBeNull();
  });

  it('no movements yet stock on the batch: says nothing explains it', () => {
    renderList([], { remaining: 5 });
    expect(screen.getByText(en.inventory.noMovementsTitle)).toBeTruthy();
    expect(verdict()!.textContent).toBe('Movements give 0, the batch says 5');
  });
});

describe('each row', () => {
  it('a sale names the customer, then its branch, and the price charged', () => {
    renderList();
    const row = rowOf('m-sale');
    expect(within(row).getByTestId('movement-customer').textContent).toBe('Koshary Motors · Shubra');
    expect(within(row).getByTestId('movement-branch').textContent).toBe('Shubra');
    const price = within(row).getByTestId('movement-price');
    expect(price.getAttribute('data-kind')).toBe('sale');
    expect(price.textContent).toBe('966.67 EGP');
    expect(within(row).queryByTestId('movement-cost-label')).toBeNull();
    expect(within(row).getByTestId('movement-label').textContent).toBe(en.inventory.movementShort.SALE);
    expect(within(row).getByTestId('movement-kind').getAttribute('data-tone')).toBe('out');
  });

  it('a return names the order’s customer and the refund, in the order’s currency', () => {
    renderList();
    const row = rowOf('m-return');
    expect(within(row).getByTestId('movement-customer').textContent).toContain('Koshary Motors');
    expect(within(row).getByTestId('movement-price').textContent).toBe('20.50 USD');
    expect(within(row).getByTestId('movement-kind').getAttribute('data-tone')).toBe('in');
  });

  it('a receipt’s figure is marked as cost, never read as a selling price; nobody is "—"', () => {
    renderList();
    const row = rowOf('m-receive');
    const price = within(row).getByTestId('movement-price');
    expect(price.getAttribute('data-kind')).toBe('cost');
    expect(within(price).getByTestId('movement-cost-label').textContent).toBe(en.inventory.movementCost);
    expect(price.textContent).toBe('412.50 EGP cost');
    expect(within(row).queryByTestId('movement-customer')).toBeNull();
    expect(within(row).getAllByRole('cell')[3].textContent).toBe('—');
  });

  it('samples have no price, and their own colour', () => {
    renderList();
    expect(within(rowOf('m-samples')).getByTestId('movement-price').textContent).toBe('—');
    expect(within(rowOf('m-samples')).getByTestId('movement-kind').getAttribute('data-tone')).toBe('sample');
    expect(within(rowOf('m-adjust')).getByTestId('movement-kind').getAttribute('data-tone')).toBe('damage');
  });

  it('a walk-in sale says Walk-in, never a stored name', () => {
    renderList();
    expect(within(rowOf('m-walkin')).getByTestId('movement-customer').textContent).toBe(en.inventory.movementWalkIn);
  });

  it('the record: a link to what opens it, its number whole', () => {
    renderList();
    const links = screen.getAllByTestId('movement-reference');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['PO-2026-0003', '/cycles?open=po-3&view=purchases'],
      ['ORD-2026-0101', '/sales?order=so-1'],
      ['RET-2026-0009', '/sales?order=so-1'],
      ['ORD-2026-0103', '/sales?order=so-3'],
      ['ORD-2026-0102', '/sales?order=so-2'],
    ]);
  });

  it('the record: no link to give, the plain words; nothing at all, "—"', () => {
    renderList([
      mv('moved', 1, '2026-11-01T10:00:00Z', { movementType: 'TRANSFER_IN', referenceType: 'STOCK_TRANSFER' }),
      mv('num', -1, '2026-11-02T10:00:00Z', { referenceType: 'SALE_ORDER', reference: { number: 'ORD-9' } }),
      mv('none', -1, '2026-11-03T10:00:00Z', { movementType: 'ADJUSTMENT' }),
    ]);
    expect(screen.queryAllByTestId('movement-reference')).toHaveLength(0);
    const [none, num, moved] = screen.getAllByTestId('batch-movement');
    expect(within(moved).getByTestId('movement-record').textContent).toBe(en.codes.referenceType.STOCK_TRANSFER);
    expect(within(num).getByTestId('movement-record').textContent).toBe('ORD-9');
    expect(within(none).getAllByRole('cell')[5].textContent).toBe('—');
  });

  it('a damage in storage says so, not "Adjustment"', () => {
    renderList([mv('dmg', -1, '2026-11-01T10:00:00Z', { movementType: 'ADJUSTMENT', referenceType: 'STOCK_DAMAGE' })]);
    expect(screen.getByTestId('movement-label').textContent).toBe(en.damages.movementMarked);
  });

  it('the date is one line, day and time together', () => {
    renderList();
    expect(within(rowOf('m-sale')).getByTestId('movement-date').textContent).toMatch(/^Nov 1, 2026, \d{1,2}:\d{2} (AM|PM)$/);
  });
});

describe('the table', () => {
  it('a real table: the seven column headers, then the Check row header, in both languages', () => {
    for (const [locale, msgs] of [['en', en], ['ar', ar]] as const) {
      renderList(MOVEMENTS, { locale, remaining: 3 });
      const i = msgs.inventory;
      expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
        i.movementColumn, i.movementQty, i.movementLeftAfter, i.movementWho, i.movementUnitPrice, i.movementRecord, i.movementDate,
      ]);
      expect(screen.getByRole('rowheader').textContent).toBe(i.movementCheck);
      expect(screen.getByRole('table')).toBe(screen.getByTestId('batch-movements'));
      cleanup();
    }
  });

  it('every row has a cell under every header', () => {
    renderList();
    for (const row of screen.getAllByTestId('batch-movement')) expect(within(row).getAllByRole('cell')).toHaveLength(7);
  });

  it('it scrolls sideways in its own frame rather than wrapping', () => {
    renderList();
    const frame = screen.getByTestId('batch-movements-frame');
    expect(frame.contains(screen.getByTestId('batch-movements'))).toBe(true);
    expect(frame.className).toContain('overflow-x-auto');
    for (const cell of within(rowOf('m-sale')).getAllByRole('cell')) expect(cell.className).toContain('whitespace-nowrap');
  });

  it('loading: skeleton rows under the real header, no movements and no check', () => {
    renderList([], { loading: true, remaining: 4 });
    const rows = screen.getAllByTestId('skeleton-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelectorAll('td')).toHaveLength(7);
    expect(screen.getAllByRole('columnheader', { hidden: true })).toHaveLength(7);
    expect(screen.queryByTestId('batch-movement')).toBeNull();
    expect(screen.queryByTestId('movements-check')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(en.common.loading);
  });
});

describe('in Arabic (RTL)', () => {
  it('the words translate; quantities, balances, money and record numbers stay left-to-right', () => {
    renderList(MOVEMENTS, { locale: 'ar', remaining: 4 });
    expect(within(rowOf('m-walkin')).getByTestId('movement-customer').textContent).toBe(ar.inventory.movementWalkIn);
    expect(within(rowOf('m-sale')).getByTestId('movement-label').textContent).toBe(ar.inventory.movementShort.SALE);
    const qty = within(rowOf('m-sale')).getByTestId('movement-qty');
    expect(qty.getAttribute('dir')).toBe('ltr');
    expect(qty.textContent).toBe('−3');
    expect(within(rowOf('m-sale')).getByTestId('movement-left-after').querySelector('bdi')!.getAttribute('dir')).toBe('ltr');
    const cost = within(rowOf('m-receive')).getByTestId('movement-price');
    expect(within(cost).getByTestId('movement-cost-label').textContent).toBe(ar.inventory.movementCost);
    const money = cost.querySelector('[data-slot="money"]')!;
    expect(money.getAttribute('dir')).toBe('ltr');
    expect(money.textContent).toBe('412.50 EGP');
    const link = within(rowOf('m-sale')).getByTestId('movement-reference');
    expect(link.querySelector('bdi')!.getAttribute('dir')).toBe('ltr');
    // Columns sit on the start side, so they mirror with the page.
    for (const th of screen.getAllByRole('columnheader')) expect(th.className).toMatch(/text-(start|end)/);
    expect(screen.getAllByRole('columnheader')[0].className).not.toMatch(/\b(text-left|text-right)\b/);
  });

  it('an Arabic customer name on /en is its own direction box', () => {
    const name = 'مؤسسة الدلتا الكبرى لإكسسوارات الدراجات النارية';
    renderList([mv('ar', -1, '2026-11-01T10:00:00Z', { customerName: name })]);
    const el = screen.getByTestId('movement-customer-name');
    expect(el.textContent).toBe(name);
    expect(el.closest('[data-slot="latin-text"]')!.getAttribute('dir')).toBe('auto');
  });
});

describe('P7: a long list shows the first 10, with All / Fewer under it', () => {
  const many = (n: number): BatchMovement[] =>
    Array.from({ length: n }, (_, i) => ({
      ...MOVEMENTS[1],
      id: `m-${i}`,
      reference: { number: `ORD-2026-${String(i).padStart(5, '0')}`, saleOrderId: `so-${i}` },
    }));

  const below = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it('20 show 10; All opens the rest; Fewer folds them back; again', () => {
    renderList(many(20));
    let rows = screen.getAllByTestId('batch-movement');
    expect(rows).toHaveLength(10);
    const button = screen.getByTestId('movements-show-all');
    expect(below(rows[rows.length - 1], button)).toBe(true);
    expect(button.textContent).toBe('All 20 movements');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    rows = screen.getAllByTestId('batch-movement');
    expect(rows).toHaveLength(20);
    expect(button.textContent).toBe(en.inventory.movementsShowFewer);
    fireEvent.click(button);
    expect(screen.getAllByTestId('batch-movement')).toHaveLength(10);
    fireEvent.click(button);
    expect(screen.getAllByTestId('batch-movement')).toHaveLength(20);
  });

  it('exactly 10 shows them all with no button; 11 has one', () => {
    renderList(many(10));
    expect(screen.getAllByTestId('batch-movement')).toHaveLength(10);
    expect(screen.queryByTestId('movements-show-all')).toBeNull();
    cleanup();
    renderList(many(11));
    expect(screen.getAllByTestId('batch-movement')).toHaveLength(10);
    expect(screen.getByTestId('movements-show-all').textContent).toBe('All 11 movements');
  });

  it('no button while loading', () => {
    renderList([], { loading: true });
    expect(screen.queryByTestId('movements-show-all')).toBeNull();
  });

  it('in Arabic', () => {
    renderList(many(12), { locale: 'ar' });
    const button = screen.getByTestId('movements-show-all');
    expect(button.textContent).toBe(ar.inventory.movementsShowAll.replace('{count}', '12'));
    fireEvent.click(button);
    expect(button.textContent).toBe(ar.inventory.movementsShowFewer);
  });
});

it('every label is in both languages, and the Arabic is not the English', () => {
  const keys = [
    'movementColumn', 'movementQty', 'movementLeftAfter', 'movementLeftAfterHint', 'movementWho', 'movementUnitPrice',
    'movementRecord', 'movementDate', 'movementWalkIn', 'movementCost', 'movementCostHint', 'movementPriceHint',
    'movementCheck', 'movementCheckTotalsHint', 'movementCheckMatch', 'movementCheckMismatch', 'movementsShowAll', 'movementsShowFewer',
  ] as const;
  for (const key of keys) {
    expect(en.inventory[key]).toBeTruthy();
    expect(ar.inventory[key]).toBeTruthy();
    expect(ar.inventory[key]).not.toBe(en.inventory[key]);
  }
  expect(Object.keys(ar.inventory.movementShort).sort()).toEqual(Object.keys(en.inventory.movementShort).sort());
  // Every movement type the app knows has a short name.
  expect(Object.keys(en.inventory.movementShort).sort()).toEqual(Object.keys(en.codes.movementType).sort());
  for (const [k, v] of Object.entries(ar.inventory.movementShort)) expect(v, k).toMatch(/[؀-ۿ]/);
});
