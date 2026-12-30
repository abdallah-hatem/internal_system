import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { ContinueSetupLink, canContinueSetup } from './continue-setup';
import { CycleStatusButton, canChangeStatus } from './cycle-status-button';
import { WIZARD_STATUSES } from './wizard-walk';
import { RowAction } from '@/components/ui/fields';
import { FieldWithQuickCreate } from '@/components/ui/quick-create';
import CyclesPage from '@/components/views/cycles-view';
import CycleDetailsPage from '@/app/[locale]/cycles/[cycleId]/details/page';
import { openFilters } from '@/components/ui/list-filters.testing';

/**
 * Opening a cycle opens its page; the wizard is a separate, named way back in;
 * a status change is a button on that page (owner, 2026-10-11).
 *
 * Every rule here is tested both ways (CLAUDE.md §12): who is refused, and that
 * the right person still gets it — a control hidden from everybody passes half
 * of these. e2e: apps/web/tests/94-row-alignment-and-cycle-nav.spec.ts.
 */

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER' as string,
  status: 'PLANNING' as string,
  pushes: [] as string[],
  posts: [] as Array<{ url: string; body: unknown }>,
  /** One piece marked missing, and how many others are still to come beside it. */
  missing: null as { others: number } | null,
  postResult: 'ok' as 'ok' | 'refuse' | 'hang',
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ cycleId: 'c-1', locale: 'en' }),
  useRouter: () => ({ push: (to: string) => state.pushes.push(to), replace: vi.fn() }),
  usePathname: () => '/en/cycles',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    onClick,
    ...rest
  }: { href: string; children: ReactNode; onClick?: (e: React.MouseEvent) => void } & Record<string, unknown>) => (
    <a
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        e.preventDefault(); // jsdom does not navigate
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const cycle = () => ({
  id: 'c-1',
  code: 'CYC-1',
  status: state.status,
  originType: 'UAE_DIRECT',
  currency: 'AED',
  startedOn: '2026-10-01',
  participants: [],
  purchaseOrders: [],
  shippingLegs: [],
  inventoryBatches: [],
});

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url.endsWith('/shipment')) {
        if (state.missing) {
          const onTheWay = 1 + state.missing.others;
          const totals = { ordered: 9 + onTheWay, received: 9, lost: 0, onTheWay, waiting: 0 };
          const missing = [{ id: 'm1', qty: 1, paidEgp: null }];
          return Promise.resolve({ data: { data: { cycleId: 'c-1', status: state.status, accounted: false, totals, lines: [], legs: [], missing } } });
        }
        const totals = { ordered: 0, received: 0, lost: 0, onTheWay: 0, waiting: 0 };
        return Promise.resolve({ data: { data: { cycleId: 'c-1', code: 'CYC-1', status: state.status, accounted: false, totals, lines: [], legs: [] } } });
      }
      if (url === '/cycles/c-1') return Promise.resolve({ data: { data: cycle() } });
      if (url.startsWith('/cycles')) return Promise.resolve({ data: { data: [cycle()], meta: { total: 1 } } });
      return Promise.resolve({ data: { data: [] } });
    },
    post: (url: string, body: unknown) => {
      state.posts.push({ url, body });
      if (state.postResult === 'hang') return new Promise(() => {});
      if (state.postResult === 'refuse') {
        return Promise.reject({
          response: {
            status: 400,
            data: {
              error: {
                code: 'BAD_STATUS_TRANSITION',
                message: 'Cannot transition',
                params: { from: 'SELLING', to: 'SETTLEMENT', allowed: 'SETTLEMENT' },
              },
            },
          },
        });
      }
      return Promise.resolve({ data: { data: {} } });
    },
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
});
beforeEach(() => {
  state.role = 'CORE_PARTNER';
  state.status = 'PLANNING';
  state.pushes = [];
  state.posts = [];
  state.postResult = 'ok';
  state.missing = null;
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

// The wizard is for setting a cycle up and stops when the goods leave (owner,
// 2026-10-12): from In transit on, the cycle page is where it is worked on.
const NOT_WIZARD = [
  'IN_TRANSIT',
  'ARRIVED_UAE',
  'IN_TRANSIT_TO_EGYPT',
  'ARRIVED_EGYPT',
  'VERIFICATION',
  'SELLING',
  'SETTLEMENT',
  'CLOSED',
  'CANCELLED',
];

describe('Continue setup', () => {
  it('the wizard statuses are exactly planning, funding and purchasing', () => {
    expect([...WIZARD_STATUSES]).toEqual(['PLANNING', 'FUNDING', 'PURCHASING']);
  });

  it('is offered for every wizard status to a role that may write the cycle, and goes to the wizard', () => {
    for (const status of WIZARD_STATUSES) {
      wrap(<ContinueSetupLink cycleId="c-1" status={status} />);
      const link = screen.getByTestId('continue-setup');
      expect(link.getAttribute('href'), status).toBe('/en/cycles/c-1');
      cleanup();
    }
  });

  it('is not offered once the wizard has nothing left to do, nor for a missing or unknown status', () => {
    for (const status of [...NOT_WIZARD, 'NOT_A_STATUS', '', undefined]) {
      wrap(<ContinueSetupLink cycleId="c-1" status={status} />);
      expect(screen.queryByTestId('continue-setup'), String(status)).toBeNull();
      cleanup();
    }
  });

  it('is not offered to an investor, an office role, or a role never heard of — even in PLANNING', () => {
    for (const role of ['TEMP_INVESTOR', 'SHOP_OWNER', 'SOMETHING_NEW', '']) {
      state.role = role;
      wrap(<ContinueSetupLink cycleId="c-1" status="PLANNING" />);
      expect(screen.queryByTestId('continue-setup'), role).toBeNull();
      cleanup();
    }
    expect(canContinueSetup('PLANNING', false)).toBe(false);
    expect(canContinueSetup('PLANNING', true)).toBe(true);
  });

  it('does not also fire the row it sits in (which opens the details page)', () => {
    const rowClick = vi.fn();
    wrap(
      <div onClick={rowClick}>
        <ContinueSetupLink cycleId="c-1" status="PURCHASING" />
      </div>,
    );
    fireEvent.click(screen.getByTestId('continue-setup'));
    expect(rowClick).not.toHaveBeenCalled();
  });
});

describe('Cycles list', () => {
  it('clicking a cycle still in the wizard opens its details page, not the wizard', async () => {
    state.status = 'PLANNING';
    wrap(<CyclesPage />);
    const card = (await screen.findAllByTestId('cycle-card'))[0];
    fireEvent.click(within(card).getByText('CYC-1'));
    expect(state.pushes).toEqual(['/en/cycles/c-1/details']);
  });

  it('clicking it twice goes to the same place both times (no state left over from the first)', async () => {
    wrap(<CyclesPage />);
    const card = (await screen.findAllByTestId('cycle-card'))[0];
    fireEvent.click(card);
    fireEvent.click(card);
    expect(state.pushes).toEqual(['/en/cycles/c-1/details', '/en/cycles/c-1/details']);
  });

  it('the card opens the details page too, and its Continue setup does not', async () => {
    wrap(<CyclesPage />);
    const card = (await screen.findAllByTestId('cycle-card'))[0];
    fireEvent.click(within(card).getByTestId('continue-setup'));
    expect(state.pushes).toEqual([]);
    fireEvent.click(card);
    expect(state.pushes).toEqual(['/en/cycles/c-1/details']);
  });

  it('shows Continue setup only in wizard statuses and keeps its filters behind one button, its order behind another', async () => {
    for (const status of ['PLANNING', 'SELLING']) {
      state.status = status;
      state.pushes = [];
      wrap(<CyclesPage />);
      const card = (await screen.findAllByTestId('cycle-card'))[0];
      expect(within(card).queryAllByTestId('continue-setup').length, status).toBe(status === 'PLANNING' ? 1 : 0);
      expect(screen.queryByTestId('cycle-status-filter')).toBeNull();
      expect(screen.getByTestId('list-sort')).toBeTruthy();
      openFilters();
      expect(screen.getByTestId('cycle-status-filter')).toBeTruthy();
      expect(screen.getByTestId('cycle-origin-filter')).toBeTruthy();
      cleanup();
    }
  });

  it('offers no status change on the list — that lives on the details page', async () => {
    state.status = 'SELLING';
    wrap(<CyclesPage />);
    const card = (await screen.findAllByTestId('cycle-card'))[0];
    fireEvent.click(card);
    expect(screen.queryByTestId('change-status')).toBeNull();
    expect(screen.queryByRole('button', { name: en.cycles.transition })).toBeNull();
  });
});

describe('Change status', () => {
  const openIt = async () => {
    fireEvent.click(screen.getByTestId('change-status'));
    return screen.findByTestId('change-status-dialog');
  };
  const choices = (dialog: HTMLElement) => within(dialog).getAllByRole<HTMLInputElement>('radio');
  const offered = (dialog: HTMLElement) => choices(dialog).map((r) => r.value);
  const chosen = (dialog: HTMLElement) => choices(dialog).filter((r) => r.checked).map((r) => r.value);
  const pick = (dialog: HTMLElement, status: string) => fireEvent.click(choices(dialog).find((r) => r.value === status)!);
  const go = (dialog: HTMLElement) => within(dialog).getByTestId<HTMLButtonElement>('change-status-go');

  it('a partner moves a selling cycle to settlement: one POST with that status, then a success toast', async () => {
    state.status = 'SELLING';
    wrap(<CycleStatusButton cycleId="c-1" code="CYC-9" status="SELLING" />);
    const dialog = await openIt();
    expect(within(dialog).getByTestId('dialog-subtitle').textContent).toBe('CYC-9');
    expect(offered(dialog)).toEqual(['SETTLEMENT']);
    expect(go(dialog).textContent).toBe('Move to Settlement');
    fireEvent.click(go(dialog));
    await screen.findByText(en.cycles.statusUpdated);
    expect(state.posts).toEqual([{ url: '/cycles/c-1/transition', body: { status: 'SETTLEMENT' } }]);
    await waitFor(() => expect(screen.queryByTestId('change-status-dialog')).toBeNull());
  });

  it('with only a missing piece left, settling counts it as lost first, and says so before it does', async () => {
    state.status = 'SELLING';
    state.missing = { others: 0 };
    wrap(<CycleStatusButton cycleId="c-1" status="SELLING" />);
    const dialog = await openIt();
    expect((await within(dialog).findByTestId('settle-missing')).textContent).toContain('1 piece is still missing');
    expect(go(dialog).textContent).toBe('Count it as lost and settle');
    expect(state.posts).toEqual([]);
    fireEvent.click(go(dialog));
    await screen.findByText(en.cycles.statusUpdated);
    expect(state.posts.map((p) => p.url)).toEqual(['/cycles/c-1/missing/lost', '/cycles/c-1/transition']);
  });

  it('with others still to come it books no loss: the plain move, for the server to refuse', async () => {
    state.status = 'SELLING';
    state.missing = { others: 3 };
    wrap(<CycleStatusButton cycleId="c-1" status="SELLING" />);
    const dialog = await openIt();
    await new Promise((done) => setTimeout(done, 50));
    expect(within(dialog).queryByTestId('settle-missing')).toBeNull();
    fireEvent.click(go(dialog));
    await screen.findByText(en.cycles.statusUpdated);
    expect(state.posts.map((p) => p.url)).toEqual(['/cycles/c-1/transition']);
  });

  it('offers exactly the moves the table allows — never one the server would refuse', async () => {
    wrap(<CycleStatusButton cycleId="c-1" status="PURCHASING" />);
    // Since 2026-10-27 the only way on is Preparing (the order is confirmed).
    expect(offered(await openIt())).toEqual(['PREPARING', 'CANCELLED']);
  });

  it('starts on the route’s own next step, and picking a card sends nothing until the button is pressed', async () => {
    wrap(<CycleStatusButton cycleId="c-1" status="IN_TRANSIT" />);
    const dialog = await openIt();
    expect(chosen(dialog)).toEqual(['ARRIVED_UAE']);
    expect(dialog.textContent).toContain('It is on the way to the UAE. Where is it now?');
    pick(dialog, 'ARRIVED_EGYPT');
    expect(chosen(dialog)).toEqual(['ARRIVED_EGYPT']);
    expect(within(dialog).getByRole('radio', { name: /^Arrived Egypt\s*Skips the UAE stop$/ })).toBeTruthy();
    expect(go(dialog).textContent).toBe('Move to Arrived Egypt');
    expect(state.posts).toEqual([]);
    fireEvent.click(go(dialog));
    await screen.findByText(en.cycles.statusUpdated);
    expect(state.posts.map((p) => p.body)).toEqual([{ status: 'ARRIVED_EGYPT' }]);
  });

  it('a cycle bought in the UAE starts on Arrived UAE, not on a trip from China it never makes', async () => {
    wrap(<CycleStatusButton cycleId="c-1" originType="UAE_DIRECT" status="PREPARING" />);
    const dialog = await openIt();
    expect(chosen(dialog)).toEqual(['ARRIVED_UAE']);
    expect(within(dialog).getAllByRole('listitem')[0].textContent).toBe('UAE');
  });

  it('cancelling is a red button that says so, and never the choice it opens on', async () => {
    wrap(<CycleStatusButton cycleId="c-1" status="PLANNING" />);
    const dialog = await openIt();
    expect(chosen(dialog)).toEqual(['FUNDING']);
    pick(dialog, 'CANCELLED');
    expect(go(dialog).textContent).toBe('Cancel the cycle');
    expect(go(dialog).className).toContain('bg-destructive');
  });

  it('the bar marks where the cycle is: done before it, the rest to come', async () => {
    wrap(<CycleStatusButton cycleId="c-1" status="IN_TRANSIT" />);
    const stages = () => screen.getAllByRole('listitem').map((s) => `${s.textContent} ${s.dataset.state}`);
    await openIt();
    expect(stages()).toEqual(['China done', 'To UAE now', 'UAE upcoming', 'To Egypt upcoming', 'Egypt upcoming']);
    cleanup();
    // Near the end the bar stops at the last stage rather than running past it.
    wrap(<CycleStatusButton cycleId="c-1" status="SETTLEMENT" />);
    await openIt();
    expect(stages()).toEqual(['To Egypt done', 'Egypt done', 'Selling done', 'Settlement now', 'Closed upcoming']);
  });

  it('is not offered for a closed, cancelled or unknown status — there is nowhere to go', () => {
    for (const status of ['CLOSED', 'CANCELLED', 'NOT_A_STATUS', undefined]) {
      wrap(<CycleStatusButton cycleId="c-1" status={status} />);
      expect(screen.queryByTestId('change-status'), String(status)).toBeNull();
      cleanup();
    }
  });

  it('is not offered to an investor, an office role or an unknown role', () => {
    for (const role of ['TEMP_INVESTOR', 'SHOP_OWNER', 'SOMETHING_NEW']) {
      state.role = role;
      wrap(<CycleStatusButton cycleId="c-1" status="SELLING" />);
      expect(screen.queryByTestId('change-status'), role).toBeNull();
      cleanup();
    }
    expect(canChangeStatus('SELLING', false)).toBe(false);
  });

  it('a refusal shows the server\'s reason in the reader\'s words, and the dialog stays open to try again', async () => {
    state.postResult = 'refuse';
    wrap(<CycleStatusButton cycleId="c-1" status="SELLING" />);
    const dialog = await openIt();
    fireEvent.click(go(dialog));
    await screen.findByText(/A cycle cannot move from/);
    expect(go(dialog).disabled).toBe(false);
    expect(screen.queryByText(en.cycles.statusUpdated)).toBeNull();
    expect(screen.getByTestId('change-status-dialog')).toBeTruthy();
  });

  it('pressed twice, or with another card tapped while the move is in flight, it sends one move', async () => {
    state.postResult = 'hang';
    wrap(<CycleStatusButton cycleId="c-1" status="PURCHASING" />);
    const dialog = await openIt();
    const form = go(dialog).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(go(dialog).disabled).toBe(true));
    expect(choices(dialog).map((r) => r.matches(':disabled'))).toEqual([true, true]);
    fireEvent.submit(form);
    expect(state.posts.map((p) => p.body)).toEqual([{ status: 'PREPARING' }]);
  });

  it('cancel, then open again: the same options, nothing sent', async () => {
    wrap(<CycleStatusButton cycleId="c-1" status="SETTLEMENT" />);
    pick(await openIt(), 'SELLING');
    fireEvent.click(screen.getByRole('button', { name: en.common.cancel }));
    await waitFor(() => expect(screen.queryByTestId('change-status-dialog')).toBeNull());
    const dialog = await openIt();
    expect(offered(dialog)).toEqual(['CLOSED', 'SELLING']);
    // What was picked before is forgotten.
    expect(chosen(dialog)).toEqual(['CLOSED']);
    expect(state.posts).toEqual([]);
  });

  it('sits on the details page for a partner and is absent there for an investor', async () => {
    state.status = 'SELLING';
    wrap(<CycleDetailsPage />);
    await screen.findByTestId('cycle-status');
    expect(screen.getByTestId('change-status')).toBeTruthy();
    cleanup();

    state.role = 'TEMP_INVESTOR';
    wrap(<CycleDetailsPage />);
    await screen.findByTestId('cycle-status');
    expect(screen.queryByTestId('change-status')).toBeNull();
  });
});

describe('Field rows', () => {
  it('RowAction keeps a label-high line above its control and centres it on a box-high band', () => {
    wrap(
      <RowAction labelClassName="block text-xs mb-1">
        <button type="button">x</button>
      </RowAction>,
    );
    const action = document.querySelector('[data-row-action]')!;
    const [spacer, band] = Array.from(action.children) as HTMLElement[];
    expect(spacer.getAttribute('aria-hidden')).toBe('true');
    expect(spacer.className).toContain('block text-xs mb-1');
    expect(spacer.className).toContain('invisible');
    expect(band.className).toContain('h-(--field-h)');
    expect(band.className).toContain('items-center');
    expect(within(band).getByRole('button')).toBeTruthy();
  });

  it('the + beside a field is a top-aligned field-row with no margin guessing the error line', () => {
    state.role = 'CORE_PARTNER';
    wrap(
      <form>
        <FieldWithQuickCreate entity="category" onCreated={() => {}}>
          <input aria-invalid="true" />
          <p role="alert">Required</p>
        </FieldWithQuickCreate>
      </form>,
    );
    const plus = document.querySelector('[data-quick-create="category"]') as HTMLButtonElement;
    expect(plus.type).toBe('button'); // inside a form: must not submit it
    const row = plus.closest('.field-row');
    expect(row, 'the + sits in a field-row').toBeTruthy();
    expect(row!.className).not.toMatch(/items-end/);
    // Nothing between the + and the row pads it by a guessed error height.
    let el: HTMLElement | null = plus.parentElement;
    while (el && el !== row) {
      expect(el.className).not.toMatch(/\bmb-/);
      el = el.parentElement;
    }
  });

  it('globals.css aligns field rows to the top, unlayered, and gives every box one height', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
    const block = css.slice(css.indexOf('/* field-row:start'), css.indexOf('/* field-row:end */'));
    expect(block).toMatch(/\.field-row\s*\{\s*align-items:\s*start;/);
    expect(block).toMatch(/height:\s*var\(--field-h\)/);
    expect(block).toMatch(/--field-h:\s*2\.375rem/);
    // Inside a layer it would lose to an `items-end` utility left on a row.
    const before = css.slice(0, css.indexOf('/* field-row:start'));
    const depth = [...before].reduce((d, c) => d + (c === '{' ? 1 : c === '}' ? -1 : 0), 0);
    expect(depth, 'field-row rules sit at the top level').toBe(0);
  });
});
