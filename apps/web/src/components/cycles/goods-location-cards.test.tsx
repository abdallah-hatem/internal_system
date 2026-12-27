import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import CycleDetailsPage from '@/app/[locale]/cycles/[cycleId]/details/page';

/**
 * I3 item 3 — the where-the-goods-are cards at the top of cycle details, as
 * the page renders them from the shipment and the cycle's batches. The
 * arithmetic is pinned in goods-location.test.ts; this pins what shows.
 */

const state = vi.hoisted(() => ({
  originType: 'CHINA' as string,
  shipment: null as unknown,
  batches: [] as unknown[],
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'TEMP_INVESTOR' }, isLoading: false }),
}));
vi.mock('next/navigation', async () => {
  const { useAddress } = await import('@/test/address');
  return {
  useParams: () => ({ cycleId: 'c-1', locale: 'en' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/en/cycles/c-1/details',
  useSearchParams: () => useAddress(),
  };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/c-1/shipment') return Promise.resolve({ data: { data: state.shipment } });
      if (url === '/cycles/c-1') {
        return Promise.resolve({
          data: {
            data: {
              id: 'c-1', code: 'CYC-1', status: 'SELLING', originType: state.originType, currency: 'USD',
              participants: [], purchaseOrders: [], shippingLegs: [], inventoryBatches: state.batches,
            },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    },
    post: () => new Promise(() => {}),
    put: () => new Promise(() => {}),
    delete: () => new Promise(() => {}),
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => cleanup());

const legLine = (poi: string, o: Partial<Record<'entered' | 'delivered' | 'lost' | 'onTheWay', number>> & { received?: number | null; waiting?: number | null }) => ({
  purchaseOrderItemId: poi, entered: 0, delivered: 0, lost: 0, onTheWay: 0, received: null, waiting: null, ...o,
});
const leg = (sequence: number, isLast: boolean, departedOn: string | null, lines: unknown[]) => ({
  legId: `leg-${sequence}`, sequence, isLast, status: departedOn ? 'IN_TRANSIT' : 'PENDING', arrivedOn: null,
  entered: 0, delivered: 0, lost: 0, onTheWay: 0, received: null, waiting: null, departedOn, lines, deliveries: [],
});
const lines = [
  { purchaseOrderItemId: 'poi-pad', productId: 'p-pad', productName: 'Brake pad', ordered: 40, received: 0, lost: 0, onTheWay: 0, waiting: 0, accounted: false },
  { purchaseOrderItemId: 'poi-chain', productId: 'p-chain', productName: 'Chain kit', ordered: 10, received: 0, lost: 0, onTheWay: 0, waiting: 0, accounted: false },
];
const totals = { ordered: 50, received: 0, lost: 0, onTheWay: 0, waiting: 0 };

/**
 * China: pads — 10 still on the way to the UAE, 30 reached Dubai and left;
 * 20 of those reached Egypt, 15 checked in (6 sold), 5 waiting. Chains — leg 1
 * left with all 10, none arrived yet: 10 on the way to the UAE.
 */
const chinaShipment = (lost = 0) => ({
  cycleId: 'c-1', code: 'CYC-1', status: 'SELLING', accounted: false, totals, lines,
  legs: [
    leg(1, false, '2026-09-01', [
      legLine('poi-pad', { entered: 40, delivered: 30, onTheWay: 10 - lost, lost }),
      legLine('poi-chain', { entered: 10, onTheWay: 10 }),
    ]),
    leg(2, true, '2026-09-10', [
      legLine('poi-pad', { entered: 30, delivered: 20, onTheWay: 10, received: 15, waiting: 5 }),
      legLine('poi-chain', { received: 0, waiting: 0 }),
    ]),
  ],
});

beforeEach(() => {
  state.originType = 'CHINA';
  state.shipment = chinaShipment();
  state.batches = [{ id: 'b-1', productId: 'p-pad', receivedQty: '15', remainingQty: '9', product: { name: 'Brake pad' } }];
});

function wrap(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <CycleDetailsPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** A product's line in the section. */
const row = (product: string) =>
  within(screen.getByTestId('goods-location')).getAllByTestId('location-row').find((r) => r.dataset.product === product)!;

/** A product's chips, stage → what the chip says. */
const chipsOf = (product: string) =>
  Object.fromEntries(within(row(product)).getAllByTestId('location-chip').map((c) => [c.dataset.place, c.textContent]));

const cards = async () => {
  const section = await screen.findByTestId('goods-location');
  return Object.fromEntries(
    within(section)
      .getAllByTestId('location-card')
      .map((c) => [c.dataset.place, within(c).getByTestId('location-value').textContent]),
  );
};

describe('where the goods are, at the top of cycle details', () => {
  it('a China cycle names each stage that holds units, in travel order, with the cycle totals — an empty one is left out', async () => {
    wrap();
    expect(await cards()).toEqual({
      toUae: '20', toEgypt: '10', inEgypt: '14', sold: '6',
    });
    const section = screen.getByTestId('goods-location');
    expect(within(section).getAllByTestId('location-card').map((c) => c.dataset.place)).toEqual([
      'toUae', 'toEgypt', 'inEgypt', 'sold',
    ]);
    // The goods waiting to be checked in are named under In Egypt.
    expect(within(section).getByTestId('location-not-checked-in').textContent).toBe('5 not checked in yet');
    // It sits above the page's other figures.
    const profit = screen.getByTestId('cycle-profit-card');
    expect(section.compareDocumentPosition(profit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('one bar: a part per stage that holds units, each as wide as its units, the figures left to the words under it (owner 2026-12-27)', async () => {
    wrap();
    const section = await screen.findByTestId('goods-location');
    const [bar, ...productBars] = within(section).getAllByTestId('stage-bar');
    const parts = (el: Element) => [...el.querySelectorAll<HTMLElement>('[data-testid="stage-bar-part"]')].map((p) => [p.dataset.place, p.style.flexGrow]);
    expect(parts(bar)).toEqual([['toUae', '20'], ['toEgypt', '10'], ['inEgypt', '14'], ['sold', '6']]);
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    expect(bar.textContent).toContain('In Egypt 14');
    // One for each product, its own units.
    expect(productBars.map(parts)).toEqual([[['toUae', '10'], ['toEgypt', '10'], ['inEgypt', '14'], ['sold', '6']], [['toUae', '10']]]);
    expect(within(section).getByTestId('location-ordered').textContent).toBe('50 ordered');
  });

  it('a Lost tile counts what was lost', async () => {
    state.shipment = chinaShipment(4);
    wrap();
    const c = await cards();
    expect(c.lost).toBe('4');
    expect(c.toUae).toBe('16');
  });

  it('a UAE-direct cycle shows no China and no To-UAE cards', async () => {
    state.originType = 'UAE_DIRECT';
    state.shipment = {
      cycleId: 'c-1', code: 'CYC-1', status: 'IN_TRANSIT', accounted: false, totals, lines,
      legs: [leg(1, true, null, [
        legLine('poi-pad', { entered: 40, onTheWay: 40, received: 0, waiting: 0 }),
        legLine('poi-chain', { entered: 10, onTheWay: 10, received: 0, waiting: 0 }),
      ])],
    };
    state.batches = [];
    wrap();
    expect(await cards()).toEqual({ inUae: '50' });
  });

  it('a line per product: its name, how many of those ordered are sold, and a chip only for each stage it has units in', async () => {
    wrap();
    const section = await screen.findByTestId('goods-location');
    expect(within(section).queryByRole('table')).toBeNull();
    expect(chipsOf('Brake pad')).toEqual({ toUae: '10 to UAE', toEgypt: '10 to Egypt', inEgypt: '14 in Egypt · 5 not checked in yet', sold: '6 sold' });
    expect(chipsOf('Chain kit')).toEqual({ toUae: '10 to UAE' });
    expect(row('Brake pad').querySelector('[data-place="ordered"]')!.textContent).toBe('6 of 40 sold');
    // Each chip carries its stage's colour dot — the same token as the stage's label.
    const sold = within(row('Brake pad')).getAllByTestId('location-chip').find((c) => c.dataset.place === 'sold')!;
    expect(sold.querySelector('[aria-hidden="true"]')!.className).toContain('bg-stage-sold');
    const soldTile = within(section).getAllByTestId('location-card').find((c) => c.dataset.place === 'sold')!;
    expect(soldTile.querySelector('[aria-hidden="true"]')!.className).toContain('bg-stage-sold');
  });

  it('samples out at shops leave Sold and show as their own stage (owner 2026-12-01)', async () => {
    // 6 of the pads left the shelf; 2 of them are at shops on an open samples order.
    state.batches = [{ id: 'b-1', productId: 'p-pad', receivedQty: '15', remainingQty: '9', atShopsQty: '2', product: { name: 'Brake pad' } }];
    wrap();
    const c = await cards();
    expect(c).toMatchObject({ inEgypt: '14', atShops: '2', sold: '4' });
    expect(chipsOf('Brake pad')).toMatchObject({ atShops: '2 at shops', sold: '4 sold' });
    const tile = within(screen.getByTestId('goods-location')).getAllByTestId('location-card').find((t) => t.dataset.place === 'atShops')!;
    expect(tile.textContent).toContain(en.goodsLocation.atShops);
  });

  it('every unit off the shelf is at shops: Sold is left out, with no chip', async () => {
    state.batches = [{ id: 'b-1', productId: 'p-pad', receivedQty: '15', remainingQty: '9', atShopsQty: '6', product: { name: 'Brake pad' } }];
    wrap();
    const c = await cards();
    expect(c.atShops).toBe('6');
    expect(c.sold).toBeUndefined();
    expect(chipsOf('Brake pad').sold).toBeUndefined();
  });

  it('lost keeps its reason on its chip, one line each: on the way, and damaged in storage', async () => {
    state.shipment = chinaShipment(3);
    state.batches = [{ id: 'b-1', productId: 'p-pad', receivedQty: '15', remainingQty: '9', damagedQty: '1', product: { name: 'Brake pad' } }];
    wrap();
    expect((await cards()).lost).toBe('4');
    const lost = within(row('Brake pad')).getAllByTestId('location-chip').filter((c) => c.dataset.place === 'lost');
    expect(lost.map((c) => [c.dataset.reason, c.textContent])).toEqual([
      ['onTheWay', '3 lost · on the way'],
      ['damaged', '1 lost · damaged in storage'],
    ]);
    for (const c of lost) expect(c.className).toContain('whitespace-nowrap');
    expect(screen.getByTestId('location-damaged').textContent).toBe('1 damaged in storage');
  });

  it('a cycle with everything in the UAE (cycle 2): one stage, the whole bar; each product one chip', async () => {
    state.batches = [];
    state.shipment = {
      cycleId: 'c-1', code: 'CYC-1', status: 'IN_TRANSIT', accounted: false, totals, lines,
      legs: [
        leg(1, false, '2026-09-01', [
          legLine('poi-pad', { entered: 40, delivered: 40 }),
          legLine('poi-chain', { entered: 10, delivered: 10 }),
        ]),
        leg(2, true, null, [
          { ...legLine('poi-pad', { received: 0, waiting: 0 }), atOrigin: 40 },
          { ...legLine('poi-chain', { received: 0, waiting: 0 }), atOrigin: 10 },
        ]),
      ],
    };
    wrap();
    expect(await cards()).toEqual({ inUae: '50' });
    expect(chipsOf('Brake pad')).toEqual({ inUae: '40 in UAE' });
    expect(chipsOf('Chain kit')).toEqual({ inUae: '10 in UAE' });
  });

  it('a phone lists the first three products, then "See more" shows the rest and "See less" folds them (owner 2026-10-23)', async () => {
    const names = ['Brake pad', 'Chain kit', 'Clutch plate', 'Helmet', 'Mirror'];
    const many = names.map((productName, i) => ({
      purchaseOrderItemId: `poi-${i}`, productId: `p-${i}`, productName, ordered: 10,
      received: 0, lost: 0, onTheWay: 0, waiting: 0, accounted: false,
    }));
    state.batches = [];
    state.shipment = {
      cycleId: 'c-1', code: 'CYC-1', status: 'IN_TRANSIT', accounted: false,
      totals: { ordered: 50, received: 0, lost: 0, onTheWay: 0, waiting: 0 }, lines: many,
      legs: [
        leg(1, false, '2026-09-01', many.map((l) => legLine(l.purchaseOrderItemId, { entered: 10, onTheWay: 10 }))),
        leg(2, true, null, many.map((l) => legLine(l.purchaseOrderItemId, { received: 0, waiting: 0 }))),
      ],
    };
    wrap();
    const section = await screen.findByTestId('goods-location');
    // Every line is there for a wider screen; a phone hides those past the third until See more.
    const shown = () => within(section).getAllByTestId('location-row').filter((r) => !r.className.split(' ').includes('hidden')).map((c) => c.dataset.product);
    expect(shown()).toEqual(names.slice(0, 3));
    const toggle = within(section).getByTestId('location-products-toggle');
    expect(toggle.textContent).toContain(en.goodsLocation.seeMore.replace('{count}', '2'));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.className).toContain('sm:hidden');
    fireEvent.click(toggle);
    expect(shown()).toEqual(names);
    expect(toggle.textContent).toContain(en.goodsLocation.seeLess);
    fireEvent.click(toggle);
    expect(shown()).toEqual(names.slice(0, 3));
    // A wider screen always lists every product.
    expect(within(section).getAllByTestId('location-row')).toHaveLength(5);
    for (const r of within(section).getAllByTestId('location-row').slice(3)) expect(r.className).toContain('sm:block');
  });

  it('three products or fewer: every card shows and there is no toggle', async () => {
    wrap();
    const section = await screen.findByTestId('goods-location');
    expect(within(section).getAllByTestId('location-row')).toHaveLength(2);
    expect(within(section).queryByTestId('location-products-toggle')).toBeNull();
  });

  it('nothing ordered: no cards at all', async () => {
    state.shipment = { cycleId: 'c-1', code: 'CYC-1', status: 'PLANNING', accounted: true, totals, lines: [], legs: [] };
    wrap();
    await screen.findByTestId('cycle-status');
    fireEvent.click(screen.getByTestId('tab-shipment'));
    await screen.findByTestId('shipment-panel');
    expect(screen.queryByTestId('goods-location')).toBeNull();
  });

  // ─── Leg 2 in handovers (owner 2026-11-20: "fix wording") ─────────────────

  /**
   * CYC-2026-0002's shape: everything reached Ajman; leg 2 is in handovers,
   * so per product the position still reads every piece as waiting in the
   * UAE (a handover names no products). `handedOver` is the server's count
   * of what is with the forwarder.
   */
  const handoverShipment = (handedOver: { withForwarder: number; withForwarderUnknown: number; notLeft: number }) => ({
    cycleId: 'c-1', code: 'CYC-1', status: 'IN_TRANSIT_TO_EGYPT', accounted: false,
    totals: { ordered: 50, received: 0, lost: 0, atOrigin: 50, onTheWay: 0, waiting: 0 }, lines,
    handedOver: { ...handedOver, legs: [] },
    legs: [
      leg(1, false, '2026-09-01', [
        legLine('poi-pad', { entered: 40, delivered: 40 }),
        legLine('poi-chain', { entered: 10, delivered: 10 }),
      ]),
      {
        ...leg(2, true, '2026-11-20', [
          { ...legLine('poi-pad', { entered: 40, received: 0, waiting: 0 }), atOrigin: 40 },
          { ...legLine('poi-chain', { entered: 10, received: 0, waiting: 0 }), atOrigin: 10 },
        ]),
        atOrigin: 50,
        usesHandovers: true,
        // The leg card's own summary — the figures the totals and cards must agree with.
        handovers: {
          legId: 'leg-2', handovers: [], freightEgp: '59200.00', freightByCurrency: [{ currency: 'AED', amount: '4000.00' }],
          covered: 50, pieces: 50, legCostEgp: '59200.00', perPieceEgp: '1184.00', perPiece: null, final: false,
          stillInUae: handedOver.notLeft, withForwarder: handedOver.withForwarder,
          withForwarderUnknown: handedOver.withForwarderUnknown, arrived: 0,
        },
      },
    ],
  });

  /** The handover leg's product table, in the Shipment card. */
  const legHeaders = () => {
    const leg2 = screen.getAllByTestId('shipment-leg').find((l) => l.dataset.legSequence === '2')!;
    // Folded: its handovers' cards come first.
    fireEvent.click(within(leg2).getByTestId('leg-toggle'));
    return within(leg2).getAllByRole('columnheader').map((h) => h.textContent);
  };

  const totalsLine = async () => {
    fireEvent.click(screen.getByTestId('tab-shipment'));
    const totals = await screen.findByTestId('shipment-totals');
    return Object.fromEntries(
      Array.from(totals.children).map((el) => [
        (el as HTMLElement).dataset.testid!.replace('tile-', ''),
        `${el.querySelector('dt')!.textContent}: ${within(el as HTMLElement).getByTestId('tile-units').textContent}`,
      ]),
    );
  };

  it('everything handed over with a count: the cards put it on the way to Egypt, not in the UAE, and the totals line says "with the forwarder", not "not left yet"', async () => {
    state.batches = [];
    state.shipment = handoverShipment({ withForwarder: 50, withForwarderUnknown: 0, notLeft: 0 });
    wrap();
    expect(await cards()).toEqual({ toEgypt: '50' });
    // Per product nobody knows which are with the forwarder: the chip says so, and a note explains (Overview tab).
    const section = screen.getByTestId('goods-location');
    expect(chipsOf('Brake pad')).toEqual({ inUae: en.goodsLocation.chip.inUaeOrForwarder.replace('{count}', '40') });
    expect(within(section).getByTestId('location-forwarder-note').textContent).toBe(
      en.goodsLocation.forwarderNote.replace('{count}', '50'),
    );
    expect(within(section).queryByTestId('location-forwarder-unknown')).toBeNull();
    // Shipment tab totals and leg table
    const line = await totalsLine();
    expect(line).toMatchObject({ toEgypt: 'With the forwarder: 50', inUae: 'Still in the UAE: 0' });
    expect(screen.getByTestId('handovers-footer').textContent).toContain(`${en.handovers.withForwarder} 50`);
    const headers = legHeaders();
    expect(headers).toContain(en.shipment.atOriginOrForwarderCol);
    expect(headers).not.toContain(en.shipment.atOriginCol);
  });

  it('a handover with no count: nothing moves to Egypt, the card and the totals line say "not known", the rest is still not left', async () => {
    state.batches = [];
    state.shipment = handoverShipment({ withForwarder: 0, withForwarderUnknown: 1, notLeft: 50 });
    wrap();
    expect(await cards()).toMatchObject({ inUae: '50', toEgypt: '0' });
    const section = screen.getByTestId('goods-location');
    expect(within(section).getByTestId('location-forwarder-unknown').textContent).toBe(en.goodsLocation.toEgyptPlusUnknown);
    expect(within(section).getByTestId('location-forwarder-note').textContent).toBe(en.goodsLocation.forwarderNoteUnknown);
    const line = await totalsLine();
    expect(line).toMatchObject({ inUae: 'Still in the UAE: 50', toEgypt: 'With the forwarder: —' });
    expect(screen.getByTestId('tile-toEgypt').textContent).toContain(en.shipment.tileSub.uncounted);
  });

  it('part handed over: 20 with the forwarder, 30 not left — the cards and the totals line agree', async () => {
    state.batches = [];
    state.shipment = handoverShipment({ withForwarder: 20, withForwarderUnknown: 0, notLeft: 30 });
    wrap();
    expect(await cards()).toMatchObject({ inUae: '30', toEgypt: '20' });
    const line = await totalsLine();
    expect(line).toMatchObject({ inUae: 'Still in the UAE: 30', toEgypt: 'With the forwarder: 20' });
  });

  it('no handover leg: the chips and the totals line are as they were', async () => {
    state.shipment = {
      ...chinaShipment(),
      legs: [
        leg(1, false, '2026-09-01', [legLine('poi-pad', { entered: 40, delivered: 40 }), legLine('poi-chain', { entered: 10, onTheWay: 10 })]),
        leg(2, true, null, [{ ...legLine('poi-pad', { received: 0, waiting: 0 }), atOrigin: 40 }, legLine('poi-chain', { received: 0, waiting: 0 })]),
      ],
    };
    state.batches = [];
    wrap();
    const section = await screen.findByTestId('goods-location');
    expect(chipsOf('Brake pad')).toEqual({ inUae: '40 in UAE' });
    expect(within(section).queryByTestId('location-forwarder-note')).toBeNull();
    expect(screen.queryByTestId('totals-with-forwarder')).toBeNull();
  });

  it('in Arabic: «مع الشاحن» on the totals line and the chip, the note in Arabic', async () => {
    state.batches = [];
    state.shipment = handoverShipment({ withForwarder: 50, withForwarderUnknown: 0, notLeft: 0 });
    wrap('ar');
    expect(await cards()).toEqual({ toEgypt: '50' });
    const section = screen.getByTestId('goods-location');
    expect(chipsOf('Brake pad').inUae).toContain('مع الشاحن');
    expect(within(section).getByTestId('location-forwarder-note').textContent).toContain('مع الشاحن');
    const line = await totalsLine();
    expect(line.toEgypt).toContain('مع الشاحن');
    expect(line).not.toContain('لم تغادر بعد');
    expect(legHeaders()).toContain(ar.shipment.atOriginOrForwarderCol);
  });

  it('in Arabic: the stage labels, chips and samples stage are the Arabic ones', async () => {
    state.batches = [{ id: 'b-1', productId: 'p-pad', receivedQty: '15', remainingQty: '9', atShopsQty: '2', product: { name: 'Brake pad' } }];
    wrap('ar');
    await cards();
    const section = screen.getByTestId('goods-location');
    const tile = within(section).getAllByTestId('location-card').find((t) => t.dataset.place === 'atShops')!;
    expect(tile.textContent).toContain(ar.goodsLocation.atShops);
    const chips = within(row('Brake pad')).getAllByTestId('location-chip').map((c) => c.textContent ?? '');
    expect(chips.some((c) => c.includes('عند المحلات'))).toBe(true);
    expect(chips.join(' ')).not.toMatch(/[A-Za-z]/);
  });
});
