import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { CarriedCostsNote } from './carried-costs-note';

/**
 * The Profit card's Expenses tile (§8, 2026-12-01): its label stays "Expenses
 * charged to it"; costs carried with leftovers are a small line under the
 * amount, only when there are any — so a cycle with none looks as it always
 * did (the cycle-detail visual baselines).
 */

afterEach(cleanup);

const renderIn = (locale: 'en' | 'ar', props: { inEgp?: number; outEgp?: number }) =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <div data-testid="tile" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        <CarriedCostsNote {...props} />
      </div>
    </NextIntlClientProvider>,
  );
const plain = (s: string | null | undefined) => (s ?? '').replace(/[⁦-⁩]/g, '');

describe('costs carried, under the Expenses figure', () => {
  it('none carried: nothing at all — the tile is as before', () => {
    renderIn('en', {});
    expect(screen.getByTestId('tile').innerHTML).toBe('');
    cleanup();
    renderIn('en', { inEgp: 0, outEgp: 0 });
    expect(screen.getByTestId('tile').innerHTML).toBe('');
  });

  it('carried in: "incl. 987.03 EGP carried in"', () => {
    renderIn('en', { inEgp: 987.03 });
    expect(plain(screen.getByTestId('cycle-profit-carried-in').textContent)).toBe('incl. 987.03 EGP carried in');
    expect(screen.queryByTestId('cycle-profit-carried-out')).toBeNull();
  });

  it('carried out: "incl. 1,214.88 EGP carried out"; both, two lines', () => {
    renderIn('en', { outEgp: 1214.88 });
    expect(plain(screen.getByTestId('cycle-profit-carried-out').textContent)).toBe('incl. 1,214.88 EGP carried out');
    cleanup();
    renderIn('en', { inEgp: 44.5, outEgp: 154 });
    expect(screen.getByTestId('cycle-profit-carried-in')).toBeTruthy();
    expect(screen.getByTestId('cycle-profit-carried-out')).toBeTruthy();
  });

  it('Arabic: the words in Arabic, the amount kept left to right', () => {
    renderIn('ar', { inEgp: 987.03 });
    const text = screen.getByTestId('cycle-profit-carried-in').textContent ?? '';
    expect(text).toContain('⁦');
    expect(plain(text)).toContain('987.03');
    expect(plain(text)).toContain(ar.cycles.profitCarriedIn.split('{amount}')[0].trim());
  });
});
