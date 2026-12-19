import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { ProfitSplit, waterfallSteps } from './settlement-charts';
import { participantRows } from './settlement-participants';

it('keeps losses below zero on the same scale as revenue and costs', () => {
  const [revenue, goods, costs, profit] = waterfallSteps({
    revenueEgp: '80',
    cogsEgp: 90,
    expensesEgp: 10,
    grossProfitEgp: -20,
  });
  expect(revenue.zero).toBe(20);
  expect(goods.offset).toBe(10);
  expect(costs.offset).toBe(0);
  expect(profit.width).toBe(20);
  expect(profit.offset).toBe(0);
});

it('shows credits as gains and handles missing figures and zero revenue', () => {
  expect(waterfallSteps({ expensesEgp: -10 })[2].amount).toBe(10);
  expect(waterfallSteps({})[0].amount).toBeNull();
  expect(
    waterfallSteps({ revenueEgp: 0, cogsEgp: 0, expensesEgp: 0, grossProfitEgp: 0 }).every((s) => s.width === 0),
  ).toBe(true);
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
