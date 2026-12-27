import { expect, it } from 'vitest';
import { render, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { ProfitSplit, SettlementFigures, settlementBar, wholePercent } from './settlement-charts';
import { participantRows } from './settlement-participants';

const figures = (revenueEgp: number, cogsEgp: number, expensesEgp: number, grossProfitEgp: number) => ({
  revenueEgp, cogsEgp, expensesEgp, grossProfitEgp,
});
const show = (f: Parameters<typeof SettlementFigures>[0]['figures']) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <SettlementFigures figures={f} />
    </NextIntlClientProvider>,
  );

it('with a profit the bar is what came in: goods, net expenses, profit, filling it whole', () => {
  const bar = settlementBar(figures(1000, 700, 50, 250))!;
  expect(bar.map((p) => [p.key, p.amount, p.share])).toEqual([
    ['goods', 700, 70],
    ['netCosts', 50, 5],
    ['profit', 250, 25],
  ]);
});

it('at a loss the bar is the costs: what sales covered, and the loss — never a profit part', () => {
  const bar = settlementBar(figures(80, 90, 10, -20))!;
  expect(bar.map((p) => [p.key, p.amount, p.share])).toEqual([
    ['covered', 80, 80],
    ['loss', 20, 20],
  ]);
  // Nothing sold at all: the whole bar is the loss.
  expect(settlementBar(figures(0, 0, 300, -300))!.map((p) => [p.key, p.share])).toEqual([['loss', 100]]);
});

it('a refund beating the costs is not a part of the bar, which still fills exactly', () => {
  const bar = settlementBar(figures(100, 60, -10, 50))!;
  expect(bar.map((p) => p.key)).toEqual(['goods', 'profit']);
  expect(bar.reduce((sum, p) => sum + p.share, 0)).toBeCloseTo(100, 9);
});

it('no bar rather than one that lies: missing figures, nothing moved, or figures that do not add up', () => {
  expect(settlementBar({})).toBeNull();
  expect(settlementBar({ revenueEgp: 'abc', cogsEgp: 1, expensesEgp: 1, grossProfitEgp: 1 })).toBeNull();
  expect(settlementBar(figures(0, 0, 0, 0))).toBeNull();
  expect(settlementBar(figures(1000, 700, 50, 999))).toBeNull();
});

it('a sliver never reads 0%, and a whole with a sliver beside it never reads 100%', () => {
  expect([0.01, 49.5, 99.99, 100].map(wholePercent)).toEqual([1, 50, 99, 100]);
});

it('a loss is called a loss, in red, with its amount said beside the bar', () => {
  const view = show(figures(80000, 90000, 10000.5, -20000.5));
  const box = within(view.container);
  expect(box.getAllByText(en.settlementsPage.loss).length).toBeGreaterThan(0);
  expect(box.queryByText(en.settlementsPage.profit)).toBeNull();
  expect(view.container.querySelector('[data-cost="loss"]')!.textContent).toContain('20,000.50');
  expect(view.container.querySelector('[data-part="profit"]')).toBeNull();
  // The goods and net expenses keep their own figures.
  expect(view.container.querySelector('[data-cost="goods"]')!.textContent).toContain('90,000.00');
  expect(view.container.querySelector('[data-cost="netCosts"]')!.textContent).toContain('10,000.50');
  view.unmount();
});

it('missing figures show a dash, never 0.00', () => {
  const view = show({});
  expect(view.container.textContent).not.toContain('0.00');
  expect(view.container.querySelector('[data-testid="settlement-bar"]')).toBeNull();
  view.unmount();
});

it('distributes the fee exactly once and sizes the bar by net earnings', () => {
  const partner = { id: 'p', participantType: 'CORE_PARTNER' };
  const investor = { id: 'i', participantType: 'TEMP_INVESTOR', exitedOn: '2026-11-27' };
  const rows = participantRows([
    { id: 'a', participant: partner, component: 'PROFIT_SHARE', amount: 70 },
    { id: 'b', participant: partner, component: 'INVESTOR_FEE_RECEIVED', amount: 5 },
    { id: 'c', participant: investor, component: 'PROFIT_SHARE', amount: 25 },
    { id: 'd', participant: investor, component: 'INVESTOR_FEE', amount: -5 },
  ]);
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <ProfitSplit rows={rows} />
    </NextIntlClientProvider>,
  );
  expect(
    Array.from(view.container.querySelectorAll<HTMLElement>('div[aria-hidden] > span'), (el) => el.style.width),
  ).toEqual(['75%', '25%']);
  expect(view.getByText(en.settlementsPage.exitedTag)).toBeTruthy();
  view.unmount();
});
