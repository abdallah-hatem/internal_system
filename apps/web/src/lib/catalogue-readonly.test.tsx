import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { ProductEditorPage } from '@/components/products/product-editor-page';
import ProductsPage from '@/components/views/products-view';
import ProductDetailPage from '@/app/[locale]/products/[id]/page';
import CategoriesPage from '@/components/views/categories-view';
import SuppliersPage from '@/components/views/suppliers-view';
import ProvidersPage from '@/components/views/providers-view';
import PurchasesPage from '@/components/views/purchases-view';
import ShipmentsPage from '@/components/views/shipments-view';

/**
 * R1c — the catalogue pages an investor can open (products, categories,
 * suppliers, providers, purchases, shipments) offer no write the server would
 * refuse them. Both directions: a core partner on the same data is offered
 * every one, so a guard that hid the buttons from everybody fails here too
 * (rule 12). e2e: apps/web/tests/90-catalogue-readonly.spec.ts.
 */

const state = vi.hoisted(() => ({ role: 'TEMP_INVESTOR' as string, empty: false, query: '', replace: vi.fn(), put: vi.fn() }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'prod-1', locale: 'en' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/en/products',
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace: state.replace }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const product = {
  id: 'prod-1', sku: 'BRK-1', name: 'Brake pad', status: 'ACTIVE', minStock: 2,
  category: { id: 'cat-1', name: 'Brakes' }, categoryId: 'cat-1',
  prices: [
    { id: 'pr-1', channel: 'B2B', amount: 100, currency: 'EGP', effectiveFrom: '2026-09-01', effectiveTo: null },
    { id: 'pr-2', channel: 'B2C', amount: 150, currency: 'EGP', effectiveFrom: '2026-09-01', effectiveTo: null },
  ],
  listPrices: {
    B2B: { amount: '100.00', currency: 'EGP', source: 'SET' },
    B2C: { amount: '150.00', currency: 'EGP', source: 'SET' },
  },
};
const LISTS: Record<string, unknown[]> = {
  '/products': [product],
  '/categories': [{ id: 'cat-1', name: 'Brakes', parentId: null, _count: { products: 1, children: 0 } }],
  '/suppliers': [{ id: 'sup-1', name: 'Dubai Parts', country: 'AE', contactJson: {} }],
  '/providers': [{ id: 'prov-1', name: 'Gulf Freight' }],
  '/purchases': [{
    id: 'po-1', reference: 'PO-1', cycleId: 'c-1', cycle: { code: 'CYC-1' }, supplierId: 'sup-1',
    supplier: { name: 'Dubai Parts' }, currency: 'AED', fxRateToEgp: 13, orderedOn: '2026-09-01', status: 'CONFIRMED',
  }],
  '/shipping/legs': [{
    id: 'leg-1', cycleId: 'c-1', cycle: { code: 'CYC-1' }, sequence: 1, origin: 'Dubai', destination: 'Cairo',
    provider: 'Gulf Freight', providerId: 'prov-1', status: 'IN_TRANSIT', departedOn: '2026-09-02',
  }],
  '/cycles': [{ id: 'c-1', code: 'CYC-1', status: 'SELLING' }],
  '/files/products/prod-1': [{ id: 'f-1', objectKey: 'k/1.webp', derivatives: [] }],
};

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/products/prod-1') return Promise.resolve({ data: { data: product } });
      if (url === '/purchases/po-1') return Promise.resolve({ data: { data: { ...(LISTS['/purchases'][0] as object), items: [], refunds: [] } } });
      if (url.startsWith('/files/download')) return Promise.resolve({ data: new Blob() });
      if (url in LISTS) return Promise.resolve({ data: { data: state.empty ? [] : LISTS[url] } });
      return Promise.resolve({ data: { data: [] } });
    },
    post: () => new Promise(() => {}),
    put: state.put,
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
beforeEach(() => {
  state.empty = false;
  state.query = '';
  state.replace.mockClear();
  state.put.mockReset().mockResolvedValue({});
});
afterEach(() => cleanup());

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** Each list page, a name on it that proves the rows loaded, and the writes it holds. */
const PAGES: { name: string; Page: ComponentType; row: string; writes: string[]; create: string; empty: string }[] = [
  { name: 'products', Page: ProductsPage, row: 'BRK-1', writes: ['create-action', 'edit-action'], create: en.products.create, empty: en.products.emptyTitle },
  { name: 'categories', Page: CategoriesPage, row: 'Brakes', writes: ['create-action', 'edit-action', 'delete-action'], create: en.categories.create, empty: en.categories.emptyTitle },
  { name: 'suppliers', Page: SuppliersPage, row: 'Dubai Parts', writes: ['create-action', 'edit-action', 'delete-action'], create: en.suppliers.create, empty: en.suppliers.emptyTitle },
  { name: 'providers', Page: ProvidersPage, row: 'Gulf Freight', writes: ['create-action', 'edit-action', 'delete-action'], create: en.providers.new, empty: en.providers.emptyTitle },
  { name: 'purchases', Page: PurchasesPage, row: 'PO-1', writes: ['create-action'], create: en.purchases.create, empty: en.purchases.emptyTitle },
  { name: 'shipments', Page: ShipmentsPage, row: 'Dubai', writes: ['create-action', 'edit-action'], create: en.shipments.create, empty: en.shipments.emptyTitle },
];

describe.each(PAGES)('$name page', ({ name, Page, row, writes, create, empty }) => {
  const createRole = name === 'products' ? 'link' : 'button';
  it('an investor reads the rows and is offered no write', async () => {
    state.role = 'TEMP_INVESTOR';
    wrap(<Page />);
    expect((await screen.findAllByText(row)).length).toBeGreaterThan(0);
    for (const id of writes) expect(screen.queryAllByTestId(id), id).toHaveLength(0);
    expect(screen.queryAllByRole(createRole, { name: create })).toHaveLength(0);
  });

  it('a core partner, on the same rows, is offered every one', async () => {
    state.role = 'CORE_PARTNER';
    wrap(<Page />);
    expect((await screen.findAllByText(row)).length).toBeGreaterThan(0);
    for (const id of writes) expect(screen.queryAllByTestId(id).length, id).toBeGreaterThan(0);
    if (name === 'products') {
      expect(screen.getByTestId('create-action').getAttribute('href')).toBe('/products/new');
      expect(screen.getByTestId('edit-action').getAttribute('href')).toBe('/products/prod-1/edit');
    }
  });

  it('an empty list tells an investor what goes there, without the button to add one', async () => {
    state.empty = true;
    state.role = 'TEMP_INVESTOR';
    wrap(<Page />);
    await screen.findAllByText(empty);
    expect(screen.queryAllByRole(createRole, { name: create })).toHaveLength(0);
    cleanup();

    state.role = 'CORE_PARTNER';
    wrap(<Page />);
    expect((await screen.findAllByRole(createRole, { name: create })).length).toBeGreaterThan(0);
  });
});

describe('a purchase order, opened', () => {
  it('offers a partner "Record refund", and an investor not', async () => {
    state.role = 'CORE_PARTNER';
    wrap(<PurchasesPage />);
    fireEvent.click(await screen.findByTestId('purchase-card'));
    expect(await screen.findByTestId('record-refund-action')).toBeTruthy();
    cleanup();

    state.role = 'TEMP_INVESTOR';
    wrap(<PurchasesPage />);
    fireEvent.click(await screen.findByTestId('purchase-card'));
    await screen.findByText(en.purchases.refunds);
    expect(screen.queryByTestId('record-refund-action')).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(en.purchases.recordRefund) })).toBeNull();
  });
});

describe('a product, opened', () => {
  const WRITES = ['set-price-action', 'add-photo-action', 'delete-photo-action'];

  it('an investor reads both prices and the photos, and can set, add or remove none', async () => {
    state.role = 'TEMP_INVESTOR';
    wrap(<ProductDetailPage />);
    expect(await screen.findAllByTestId('price-readonly')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: en.products.edit })).toBeNull();
    expect(screen.getAllByText(/150\.00/).length).toBeGreaterThan(0);
    for (const id of WRITES) expect(screen.queryAllByTestId(id), id).toHaveLength(0);
  });

  it('a core partner is offered every one, and no read-only price', async () => {
    state.role = 'CORE_PARTNER';
    wrap(<ProductDetailPage />);
    expect(await screen.findAllByTestId('set-price-action')).toHaveLength(2);
    expect(await screen.findAllByTestId('delete-photo-action')).toHaveLength(1);
    expect(screen.getByTestId('add-photo-action')).toBeTruthy();
    expect(screen.queryAllByTestId('price-readonly')).toHaveLength(0);
  });
});

describe('the standalone product editor', () => {
  it('does not expose the form to a read-only investor on a direct visit', () => {
    state.role = 'TEMP_INVESTOR';
    wrap(<ProductEditorPage productId="prod-1" />);
    expect(screen.getByText(en.productEditor.denied)).toBeTruthy();
    expect(screen.queryByRole('button', { name: en.common.save })).toBeNull();
  });

  it('cancels to the filtered list without writing', async () => {
    state.role = 'CORE_PARTNER';
    state.query = 'q=Brake&page=2';
    wrap(<ProductEditorPage productId="prod-1" />);
    await screen.findByDisplayValue(product.name);
    expect(screen.queryByRole('dialog')).toBeNull();
    const header = screen.getByRole('banner');
    expect(header.classList.contains('sticky')).toBe(false);
    const bar = screen.getByRole('contentinfo');
    expect(bar.classList.contains('fixed')).toBe(true);
    for (const name of [en.common.cancel, en.common.save]) {
      expect(screen.getByRole('button', { name })).toBe(within(bar).getByRole('button', { name }));
    }
    fireEvent.click(within(bar).getByRole('button', { name: en.common.cancel }));
    expect(state.replace).toHaveBeenCalledWith('/products?q=Brake&page=2');
    expect(state.put).not.toHaveBeenCalled();
  });

  it('previews unsaved content and keeps the draft when returning to edit', async () => {
    state.role = 'CORE_PARTNER';
    wrap(<ProductEditorPage productId="prod-1" />);
    await screen.findByDisplayValue(product.name);
    const full = screen.getByRole('textbox', { name: en.productEditor.full });
    fireEvent.change(full, { target: { value: 'Draft copy' } });
    fireEvent.click(screen.getByRole('button', { name: en.productEditor.preview }));
    const frame = (await screen.findByTitle(en.productEditor.preview)) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');
    const ready = { data: { type: 'sf:preview-ready' }, source: frame.contentWindow };
    fireEvent(window, new MessageEvent('message', { ...ready, origin: 'https://other.example' }));
    expect(post).not.toHaveBeenCalled();
    fireEvent(window, new MessageEvent('message', { ...ready, origin: 'http://localhost:3002' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [message, origin] = post.mock.calls[0];
    expect(origin).toBe('http://localhost:3002');
    expect(message.product.content.full).toBe('Draft copy');
    expect(message.product).not.toHaveProperty('listPrices');
    expect(message.product).not.toHaveProperty('barcode');
    fireEvent.click(screen.getByRole('button', { name: en.productEditor.backToEdit }));
    expect(screen.getByDisplayValue('Draft copy')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.productEditor.expand }));
    fireEvent.click(screen.getByRole('button', { name: /Missing In the box/ }));
    expect(screen.getByRole('textbox', { name: en.productEditor.box })).toBeTruthy();
    expect(state.put).not.toHaveBeenCalled();
  });

  it('previews every picture the store would show, the main one first', async () => {
    state.role = 'CORE_PARTNER';
    const saved = LISTS['/files/products/prod-1'];
    LISTS['/files/products/prod-1'] = [1, 2, 3, 4, 5, 6].map((n) => ({
      id: `f-${n}`, objectKey: `k/${n}.webp`, isPrimary: n === 2,
      derivatives: [{ variant: 'CARD', objectKey: `k/${n}-card.webp` }],
    }));
    Object.assign(product, { websiteGalleryUrls: ['https://pictures.example/7.webp'] });
    try {
      wrap(<ProductEditorPage productId="prod-1" />);
      await screen.findByDisplayValue(product.name);
      const sent: string[][] = [];
      // The frame is opened again once the photos are read, so each try speaks to the one on screen.
      await waitFor(() => {
        const frame = screen.getByTitle(en.productEditor.preview) as HTMLIFrameElement;
        vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((message: { product: { images: string[] } }) => {
          sent.push(message.product.images.map((url) => url.split('/').at(-1)!));
        });
        fireEvent(window, new MessageEvent('message', {
          data: { type: 'sf:preview-ready' }, source: frame.contentWindow, origin: 'http://localhost:3002',
        }));
        expect(sent.at(-1)).toEqual([
          '2-card.webp', '1-card.webp', '3-card.webp', '4-card.webp', '5-card.webp', '6-card.webp', '7.webp',
        ]);
      });
    } finally {
      LISTS['/files/products/prod-1'] = saved;
      Reflect.deleteProperty(product, 'websiteGalleryUrls');
    }
  });

  it('saves to the opened product and returns to its details', async () => {
    state.role = 'CORE_PARTNER';
    state.query = 'from=details';
    wrap(<ProductEditorPage productId="prod-1" />);
    fireEvent.change(await screen.findByDisplayValue(product.name), { target: { value: 'New brake pad' } });
    fireEvent.click(within(screen.getByRole('contentinfo')).getByRole('button', { name: en.common.save }));
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith('/products/prod-1'));
    expect(state.put).toHaveBeenCalledWith('/products/prod-1', expect.objectContaining({ name: 'New brake pad' }));
  });
});
