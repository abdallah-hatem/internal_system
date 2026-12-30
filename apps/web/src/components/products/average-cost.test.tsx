import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { AverageCostLine, ProfitPerPiece, type AverageCost } from './average-cost';

/** What a product costs on average, on its cards and beside a price being set (§3, owner 2026-12-30). */
const cost: AverageCost = { amountEgp: '883.33', basis: 'SHELF', cycles: 2 };
const text = (node: React.ReactNode) =>
  render(<NextIntlClientProvider locale="en" messages={en}>{node}</NextIntlClientProvider>)
    .container.textContent!.replace(/[\u2066\u2069]/g, '').replace(/\u00a0/g, ' ');
afterEach(cleanup);

it.each([
  ['1500', 'Average cost 883.33 EGPYou make 616.67 EGP a piece'],
  ['800', 'Average cost 883.33 EGPYou lose 83.33 EGP a piece'],
  ['883.33', 'Average cost 883.33 EGPYou make nothing on it'],
  // Nothing typed, or not a price: the cost alone, never "you lose 883.33".
  ['', 'Average cost 883.33 EGP'],
  ['0', 'Average cost 883.33 EGP'],
  ['abc', 'Average cost 883.33 EGP'],
])('a price of "%s"', (price, said) => {
  expect(text(<ProfitPerPiece cost={cost} price={price} />)).toBe(said);
});

it('the last cost is not called an average', () => {
  expect(text(<AverageCostLine cost={{ ...cost, basis: 'LAST' }} />)).toBe('Last cost 883.33 EGP');
});

it('no cost yet says so on a card; not sent shows nothing at all', () => {
  expect(text(<AverageCostLine cost={null} />)).toBe('No cost yet');
  expect(text(<AverageCostLine cost={undefined} />)).toBe('');
  expect(text(<ProfitPerPiece cost={undefined} price="10" />)).toBe('');
});
