import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import ProductDetailPage from '@/app/[locale]/products/[id]/page';

/**
 * The product page after the 2026-10-22 audit (owner: "fix them").
 *
 * - The batches: a table through the shared DataTable from md up, a card per
 *   batch below it — rows used to be 532px of "Label: value" inside a 299px card.
 * - Opening a batch shows its movements under it, naming each record by its
 *   number as a link (ORD-…, RET-…, PO-…), never a database id; the separate
 *   Movement History card that repeated them is gone.
 * - "Received" is the quantity, "Checked in" the date.
 * - Current prices come before photos and batches in the markup (first on a
 *   phone); the price field's placeholder is never the default figure.
 */

const state = vi.hoisted(() => ({ locale: 'en' as 'en' | 'ar', asked: [] as string[] }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'prod-1', locale: state.locale }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/en/products/prod-1',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const product = {
  id: 'prod-1', sku: 'BRK-1', name: 'Brake pad', nameAr: 'تيل فرامل', status: 'ACTIVE', minStock: 2,
  createdAt: '2026-10-19T14:06:00Z',
  category: { id: 'cat-1', name: 'Brakes' },
  prices: [],
  listPrices: {
    B2B: { amount: '1221.00', currency: 'EGP', source: 'DEFAULT', markupPct: 20 },
    B2C: { amount: '1221.00', currency: 'EGP', source: 'DEFAULT', markupPct: 20 },
  },
};
const batch = (id: string, cycle: string, received: number, remaining: number, cost: number) => ({
  id, cycleId: `c-${cycle}`, cycle: { code: cycle }, receivedQty: received, remainingQty: remaining,
  landedUnitCostEgp: cost, arrivedOn: '2026-10-18', receivedAt: '2026-10-19T14:06:00Z',
});
const stock = {
  productId: 'prod-1', productName: 'Brake pad', totalStock: 12, reservedStock: 0, availableStock: 12, stockValueEgp: 2034.4,
  batches: [
    batch('b-1', 'CYC-2026-0001', 10, 2, 1017.2),
    batch('b-2', 'CYC-2026-0001', 5, 5, 900),
    batch('b-3', 'CYC-2026-0002', 5, 5, 950),
  ],
};
const movements = [
  {
    id: 'm-1', batchId: 'b-1', movementType: 'RECEIVE', qtyDelta: '10', occurredAt: '2026-10-19T14:06:00Z',
    referenceType: 'PURCHASE_ORDER_ITEM', referenceId: 'b8c9999e-0000-4000-8000-000000000001',
    reference: { number: 'PO-2026-0003', purchaseOrderId: 'po-3' },
  },
  {
    id: 'm-2', batchId: 'b-1', movementType: 'SALE', qtyDelta: '-8', occurredAt: '2026-10-20T10:00:00Z',
    referenceType: 'SALE_ORDER', referenceId: '4d2d3158-0000-4000-8000-000000000002',
    reference: { number: 'ORD-2026-0007', saleOrderId: 'so-7' },
  },
  {
    id: 'm-3', batchId: 'b-1', movementType: 'RETURN', qtyDelta: '1', occurredAt: '2026-10-21T10:00:00Z',
    referenceType: 'SALE_RETURN', referenceId: 'eb47dd78-0000-4000-8000-000000000003',
    reference: { number: 'RET-2026-0002', saleOrderId: 'so-7' },
  },
];

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      state.asked.push(url);
      if (url === '/products/prod-1') return Promise.resolve({ data: { data: product } });
      if (url === '/inventory') return Promise.resolve({ data: { data: [stock] } });
      if (url === '/inventory/batches/b-1/movements') return Promise.resolve({ data: { data: movements } });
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
  Element.prototype.scrollIntoView ??= () => {};
  URL.createObjectURL ??= () => 'blob:x';
  URL.revokeObjectURL ??= () => {};
});
afterEach(() => {
  cleanup();
  state.locale = 'en';
  state.asked = [];
});

function renderPage(locale: 'en' | 'ar' = 'en') {
  state.locale = locale;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ProductDetailPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** `a` comes before `b` in the document. */
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the batches: expandable strip cards', () => {
  it('renders strip cards with cycle code, stock rail, remaining/received, landed cost, and toggle', async () => {
    renderPage();
    const list = await screen.findByTestId('batch-cards');
    const cards = within(list).getAllByTestId('batch-card');
    expect(cards).toHaveLength(3);
    expect(cards[0].className).toContain('border-s-success');
    expect(cards[0].textContent).toContain('CYC-2026-0001');
    expect(cards[0].textContent).toContain('2 / 10');
    expect(cards[0].textContent).toContain('1,017.20');
    for (const label of [
      en.products.remainingQty,
      en.products.landedCost,
      en.inventory.arrived,
      en.products.checkedIn,
    ]) {
      expect(cards[0].textContent).toContain(label);
    }
    for (const card of cards) {
      expect(within(card).getByTestId('batch-toggle').getAttribute('aria-expanded')).toBe('false');
    }
    // No raw batch hash anywhere.
    expect(list.textContent).not.toMatch(/#b-1|#[0-9a-f]{8}/);
  });

  it('quantity received and the day checked in never share a label', () => {
    expect(en.products.checkedIn).toBe('Checked in');
    expect(ar.products.checkedIn).toBeTruthy();
    expect(en.products.receivedQty).not.toBe(en.products.checkedIn);
    expect(ar.products.receivedQty).not.toBe(ar.products.checkedIn);
  });
});

describe('opening a batch shows its movements, by record number', () => {
  it('in the card drawer: opening a batch shows its movements linking to ORD-, RET- and PO-, no ids', async () => {
    renderPage();
    const list = await screen.findByTestId('batch-cards');
    const cards = within(list).getAllByTestId('batch-card');
    fireEvent.click(within(cards[0]).getByTestId('batch-toggle'));
    const drawer = await within(cards[0]).findByTestId('batch-card-movements');
    const table = within(drawer).getByTestId('batch-movements');
    await within(table).findAllByTestId('batch-movement');
    const links = within(table).getAllByTestId('movement-reference');
    // Newest first, as a ledger (owner 2026-12-17, option B).
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      // A return opens the order it was made on.
      ['RET-2026-0002', '/sales?order=so-7'],
      ['ORD-2026-0007', '/sales?order=so-7'],
      ['PO-2026-0003', '/cycles?open=po-3&view=purchases'],
    ]);
    expect(drawer.textContent).not.toMatch(/4d2d3158|eb47dd78|b8c9999e/);
    expect(state.asked).toContain('/inventory/batches/b-1/movements');
  });

  it('the ledger is checked against the batch it sits in: +10 −8 +1 gives 3, this batch says 2', async () => {
    renderPage();
    const list = await screen.findByTestId('batch-cards');
    const cards = within(list).getAllByTestId('batch-card');
    fireEvent.click(within(cards[0]).getByTestId('batch-toggle'));
    const drawer = await within(cards[0]).findByTestId('batch-card-movements');
    await within(drawer).findAllByTestId('batch-movement');
    expect(within(drawer).getAllByTestId('movement-left-after').map((el) => el.textContent)).toEqual(['3', '2', '10']);
    const result = within(drawer).getByTestId('movements-check-result');
    expect(result.getAttribute('data-matches')).toBe('false');
    expect(result.textContent).toBe('Movements give 3, the batch says 2');
  });

  it('opening it again closes it; a second batch replaces the first', async () => {
    renderPage();
    const list = await screen.findByTestId('batch-cards');
    const toggles = within(list).getAllByTestId('batch-toggle');
    fireEvent.click(toggles[0]);
    await within(list).findByTestId('batch-card-movements');
    fireEvent.click(toggles[0]);
    expect(within(list).queryByTestId('batch-card-movements')).toBeNull();
    fireEvent.click(toggles[0]);
    fireEvent.click(toggles[1]);
    expect(within(list).getAllByTestId('batch-card-movements')).toHaveLength(1);
    expect(toggles[1].getAttribute('aria-expanded')).toBe('true');
    expect(toggles[0].getAttribute('aria-expanded')).toBe('false');
  });

  it('there is no separate Movement History card', async () => {
    renderPage();
    await screen.findByTestId('batch-cards');
    expect(screen.queryByText('Movement History')).toBeNull();
    expect(screen.queryByText('Open a batch to see its movements')).toBeNull();
    expect((en.products as Record<string, unknown>).movementHistory).toBeUndefined();
    expect((ar.products as Record<string, unknown>).movementHistory).toBeUndefined();
  });
});

describe('prices', () => {
  it('come before photos and batches in the page, so first on a phone', async () => {
    renderPage();
    const prices = await screen.findByTestId('current-prices');
    const batches = screen.getByTestId('product-batches');
    const photos = screen.getByText(en.products.photos);
    expect(before(prices, photos)).toBe(true);
    expect(before(prices, batches)).toBe(true);
    // ...and on a wide screen they sit in the third column, beside photos.
    expect(prices.parentElement!.className).toContain('xl:col-start-3');
    // The batches are outside the two-column grid: the whole width.
    expect(batches.closest('.xl\\:grid-cols-3')).toBeNull();
  });

  it('the empty field shows no figure; the default is the hint line under it', async () => {
    renderPage();
    const prices = await screen.findByTestId('current-prices');
    const inputs = prices.querySelectorAll('input:not([type=hidden])');
    expect(inputs).toHaveLength(2);
    for (const input of Array.from(inputs) as HTMLInputElement[]) {
      expect(input.value).toBe('');
      expect(input.placeholder).not.toMatch(/1,?221/);
    }
    const hints = within(prices).getAllByTestId('default-price');
    expect(hints[0].textContent).toMatch(/1,221\.00/);
    expect(hints[0].textContent).toContain('Default (landed + 20%)');
  });

  it('Save is a 44px target on a phone, the field’s height from sm', async () => {
    renderPage();
    const [save] = await screen.findAllByTestId('set-price-action');
    expect(save.className).toContain('h-11');
    expect(save.className).toContain('sm:h-[34px]');
  });
});

describe('the header and the small wraps', () => {
  it('the SKU is under the name; the status action comes after both', async () => {
    renderPage();
    const title = await screen.findByTestId('product-title');
    const sku = screen.getByTestId('product-sku');
    expect(screen.getByRole('link', { name: en.products.edit }).getAttribute('href')).toBe('/products/prod-1/edit?from=details');
    const action = screen.getByRole('button', { name: en.products.deactivate });
    expect(before(title, sku)).toBe(true);
    expect(before(sku, action)).toBe(true);
  });

  it('the stock value is one line', async () => {
    renderPage();
    const value = await screen.findByTestId('product-stock-value');
    expect(value.textContent).toContain('2,034.40');
    expect(value.parentElement!.className).toContain('whitespace-nowrap');
  });

  it('Created takes the whole row on a phone', async () => {
    renderPage();
    const label = await screen.findByText(en.products.createdAt);
    expect(label.parentElement!.className).toContain('col-span-2');
    expect(label.parentElement!.className).toContain('md:col-span-1');
  });
});

describe('in Arabic', () => {
  it('the batch labels and the movement records are Arabic, the numbers isolated', async () => {
    renderPage('ar');
    const list = await screen.findByTestId('batch-cards');
    const cards = within(list).getAllByTestId('batch-card');
    for (const label of [ar.products.remainingQty, ar.products.checkedIn, ar.inventory.arrived]) {
      expect(cards[0].textContent).toContain(label);
    }
    fireEvent.click(within(cards[0]).getByTestId('batch-toggle'));
    const drawer = await within(cards[0]).findByTestId('batch-card-movements');
    const table = within(drawer).getByTestId('batch-movements');
    await within(table).findAllByTestId('batch-movement');
    expect(table.textContent).toContain(ar.codes.movementShort.SALE);
    const link = within(table).getAllByTestId('movement-reference')[1];
    expect(link.textContent).toBe('ORD-2026-0007');
    expect(link.querySelector('bdi')!.getAttribute('dir')).toBe('ltr');
  });
});

describe('UI re-check 2026-11-06', () => {
  it('P8: the Arabic name on /en is its own right-to-left block, as wide as its text, aligned as Arabic', async () => {
    renderPage();
    const value = await screen.findByText(product.nameAr);
    expect(value.tagName).toBe('BDI');
    expect(value.getAttribute('dir')).toBe('rtl');
    // A block, so a wrapped name aligns its lines by its own direction (right);
    // w-fit, so one line still sits on the cell's start edge like its neighbours.
    for (const c of ['block', 'w-fit', 'max-w-full', 'text-start']) expect(value.className.split(' ')).toContain(c);
  });

  it('P4: the movement table under an opened batch is padded in from its own border', async () => {
    renderPage();
    const list = await screen.findByTestId('batch-cards');
    fireEvent.click(within(list).getAllByTestId('batch-toggle')[0]);
    const drawer = await within(list).findByTestId('batch-card-movements');
    const table = within(drawer).getByTestId('batch-movements');
    await within(table).findAllByTestId('batch-movement');
    const header = within(table).getAllByRole('columnheader')[0];
    expect(header.className).toContain('first:ps-4');
    expect(header.className).toContain('last:pe-4');
  });
});
