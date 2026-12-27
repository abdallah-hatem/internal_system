import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { participantRows, payoutOf, SettlementParticipants, type SettlementLine } from './settlement-participants';
import type { ParticipantPayout } from './payout-breakdown';

afterEach(cleanup);

const line = (
  id: string,
  participantId: string,
  component: string,
  amount: number,
  who: Partial<SettlementLine['participant']> = {},
): SettlementLine => ({
  id,
  component,
  amount,
  participant: { id: participantId, participantType: 'CORE_PARTNER', ...who },
});

const partner = { partner: { partner: { displayName: 'Abdallah Hatem Kortam Abdelrahman' } } };
const investor = {
  participantType: 'TEMP_INVESTOR',
  investor: { email: 'investor@example.com' },
};

const LINES: SettlementLine[] = [
  line('1', 'p1', 'CAPITAL_RETURN', 100000, partner),
  line('2', 'p1', 'PROFIT_SHARE', 45000, partner),
  line('3', 'p1', 'INVESTOR_FEE_RECEIVED', 2500, partner),
  line('4', 'p2', 'CAPITAL_RETURN', 50000, investor),
  line('5', 'p2', 'PROFIT_SHARE', 20000, investor),
  line('6', 'p2', 'INVESTOR_FEE', -2500, investor),
  line('7', 'p3', 'PROFIT_SHARE', 0, {}),
];

/** What the API works out for p1, with its running costs before he is paid. */
const payout = (extra: Partial<ParticipantPayout> = {}): ParticipantPayout =>
  ({
    participantId: 'p1',
    sharePct: '33.33',
    capitalBackEgp: '100000.00',
    profitShareEgp: '45000.00',
    investorFeeEgp: '0.00',
    feeReceivedEgp: '2500.00',
    runningCostsEgp: '-10000.00',
    runningCostsStatus: 'projected',
    paidEgp: '137500.00',
    ...extra,
  }) as ParticipantPayout;

function renderIn(locale: 'en' | 'ar', lines = LINES, status = 'PAID', breakdown?: ParticipantPayout[]) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <SettlementParticipants lines={lines} status={status} breakdown={breakdown} />
    </NextIntlClientProvider>,
  );
}
const cardsOf = () => screen.getAllByTestId('payout-card');
const lineOf = (card: HTMLElement, key: string) => card.querySelector<HTMLElement>(`[data-payout-line="${key}"]`);
const amount = (el: Element | null) => Number(el!.textContent!.replace(/[^\d.-]/g, ''));

describe('participantRows', () => {
  it('a fee already taken from the profit share is not taken from the payout again', () => {
    const [p1, p2] = participantRows(LINES);
    expect(p1.payout).toBe(100000 + 45000 + 2500);
    expect(p2.payout).toBe(50000 + 20000);
    expect(p2.fee).toBe(-2500);
  });

  it('his share of the running costs comes off his payout (L7), and only his', () => {
    const [p1, p2] = participantRows([
      ...LINES,
      line('8', 'p1', 'RUNNING_COSTS', -10000, partner),
    ]);
    expect(p1.runningCosts).toBe(-10000);
    expect(p1.payout).toBe(100000 + 45000 + 2500 - 10000);
    expect(p2.runningCosts).toBe(0);
    expect(p2.payout).toBe(50000 + 20000);
  });

  it('profit he took before settlement comes off his payout (§8, 2026-11-08), and only his', () => {
    const [p1, p2] = participantRows([...LINES, line('8', 'p1', 'PROFIT_DRAWN', -40000, partner)]);
    expect(p1.profitDrawn).toBe(-40000);
    expect(p1.owed).toBe(0);
    expect(p1.payout).toBe(100000 + 45000 + 2500 - 40000);
    expect(p2.profitDrawn).toBe(0);
    expect(p2.payout).toBe(50000 + 20000);
  });

  it('took more than his payout came to: the payout is 0, never below, and the rest is owed', () => {
    // 10,000 share, 25,000 taken: 15,000 owed, paid nothing.
    const [p] = participantRows([
      line('1', 'p1', 'PROFIT_SHARE', 10000, partner),
      line('2', 'p1', 'PROFIT_DRAWN', -25000, partner),
    ]);
    expect(p.payout).toBe(0);
    expect(p.owed).toBe(15000);
  });

  it('owed is never more than he took: a loss beyond his draws stays a negative payout', () => {
    // A 30,000 loss share and 5,000 taken: he owes the 5,000; the rest is the loss it always was.
    const [p] = participantRows([
      line('1', 'p1', 'PROFIT_SHARE', -30000, partner),
      line('2', 'p1', 'PROFIT_DRAWN', -5000, partner),
    ]);
    expect(p.owed).toBe(5000);
    expect(p.payout).toBe(-30000);
  });

  it('to the piastre: a payout his draws exactly cancel reads 0, not -0.00', () => {
    const [p] = participantRows([
      line('1', 'p1', 'PROFIT_SHARE', 0.1, partner),
      line('2', 'p1', 'CAPITAL_RETURN', 0.2, partner),
      line('3', 'p1', 'PROFIT_DRAWN', -0.3, partner),
    ]);
    expect(Object.is(p.payout, 0)).toBe(true);
    expect(p.owed).toBe(0);
  });

  it('capital the investor took back early comes off his payout, the split untouched (§8, 2026-11-08)', () => {
    const [p1, p2] = participantRows([...LINES, line('9', 'p2', 'CAPITAL_TAKEN_EARLY', -14000, investor)]);
    expect(p2.capitalTakenEarly).toBe(-14000);
    expect(p2.share).toBe(20000);
    expect(p2.payout).toBe(50000 + 20000 - 14000);
    expect(p1.capitalTakenEarly).toBe(0);
  });

  it('a loss below the capital he took back early: what that capital accounts for is owed, the rest is the loss', () => {
    // 20,000 capital, −25,000 loss share, 8,000 taken back: short 13,000, 8,000 of it owed.
    const [p] = participantRows([
      line('1', 'p2', 'CAPITAL_RETURN', 20000, investor),
      line('2', 'p2', 'PROFIT_SHARE', -25000, investor),
      line('3', 'p2', 'CAPITAL_TAKEN_EARLY', -8000, investor),
    ]);
    expect(p.owed).toBe(8000);
    expect(p.payout).toBe(-5000);
  });

  it('a participant with no name or email has none, and no lines means no rows', () => {
    expect(participantRows(LINES)[2].name).toBeNull();
    expect(participantRows([])).toEqual([]);
  });
});

describe('the payout cards', () => {
  it('one card each: the payout large, its lines under it, and they add up to it', () => {
    renderIn('ar');
    const cards = cardsOf();
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      const sum = [...card.querySelectorAll('[data-payout-line] dd')].reduce((n, dd) => n + amount(dd), 0);
      expect(amount(within(card).getByTestId('payout-amount'))).toBeCloseTo(sum, 2);
      for (const dd of card.querySelectorAll('dd')) expect(dd.className).toContain('whitespace-nowrap');
    }
    // The investor's profit is shown before the fee, the fee under it with what is left.
    expect(amount(lineOf(cards[1], 'share')!.querySelector('dd'))).toBe(22500);
    expect(amount(lineOf(cards[1], 'fee')!.querySelector('dd'))).toBe(-2500);
    expect(lineOf(cards[1], 'fee')!.querySelector('dt')!.textContent).toContain('20,000.00');
  });

  it('says "unknown" in the reader\'s language, and a line that is nothing is left out', () => {
    renderIn('ar');
    const [, , nobody] = cardsOf();
    expect(nobody.textContent).toContain(ar.settlementsPage.unknownParticipant);
    expect(nobody.textContent).not.toContain('Unknown');
    expect([...nobody.querySelectorAll('[data-payout-line]')].map((l) => l.getAttribute('data-payout-line'))).toEqual(['capital', 'share']);
  });

  it('running costs, profit taken and capital taken back show only for whoever had them', () => {
    renderIn('en', [
      ...LINES,
      line('8', 'p1', 'RUNNING_COSTS', -10000, partner),
      line('9', 'p1', 'PROFIT_DRAWN', -40000, partner),
      line('10', 'p2', 'CAPITAL_TAKEN_EARLY', -14000, investor),
    ]);
    const [p1, p2] = cardsOf();
    expect(lineOf(p1, 'running')!.textContent).toContain('-10,000.00');
    expect(lineOf(p1, 'drawn')!.textContent).toContain('-40,000.00');
    expect(lineOf(p1, 'capitalEarly')).toBeNull();
    expect(lineOf(p2, 'capitalEarly')!.textContent).toContain('-14,000.00');
    expect(lineOf(p2, 'running')).toBeNull();
  });

  it('before it is paid: the API\'s figure, what paying today takes, and it says so', () => {
    renderIn('en', LINES, 'APPROVED', [payout()]);
    const [p1, p2] = cardsOf();
    expect(within(p1).getByTestId('payout-amount').textContent).toContain('137,500.00');
    expect(p1.textContent).toContain(en.settlementsPage.wouldBePaid);
    expect(lineOf(p1, 'running')!.textContent).toContain(en.settlementsPage.runningCostsProjected);
    // Someone the breakdown leaves out still shows, from his own lines.
    expect(within(p2).getByTestId('payout-amount').textContent).toContain('70,000.00');
  });

  it('a reversed payout is not said to be paid', () => {
    renderIn('en', LINES, 'REVERSED');
    const [p1] = cardsOf();
    expect(p1.textContent).not.toContain(en.settlementsPage.paidOut);
    expect(p1.textContent).not.toContain(en.settlementsPage.wouldBePaid);
    cleanup();
    renderIn('en', LINES, 'PAID');
    expect(cardsOf()[0].textContent).toContain(en.settlementsPage.paidOut);
  });

  it('took more than his payout: it reads 0 with what he owes (Arabic); a loss beyond that stays negative and red', () => {
    renderIn('ar', [
      line('1', 'p1', 'PROFIT_SHARE', 10000, partner),
      line('2', 'p1', 'PROFIT_DRAWN', -25000, partner),
      line('3', 'p2', 'PROFIT_SHARE', -5000, {}),
    ]);
    const [p1, p2] = cardsOf();
    expect(within(p1).getByTestId('payout-amount').textContent).toMatch(/^0\.00/);
    expect(within(p1).getByTestId('payout-owed').textContent).toContain('15,000.00');
    expect(within(p1).getByTestId('payout-owed').textContent).toContain('يُخصم من توزيعه القادم');
    expect(within(p2).queryByTestId('payout-owed')).toBeNull();
    expect(within(p2).getByTestId('payout-amount').className).toContain('text-destructive');
    expect(within(p2).getByTestId('payout-amount').textContent).toContain('-5,000.00');
  });

  it('a capital share he never put in is a line, so the card still adds up', () => {
    const [p1] = participantRows(LINES);
    const made = payoutOf(p1, payout({ remainderOwedEgp: '-500.00', paidEgp: '137000.00' }));
    expect(made.paid).toBe(137000);
    expect(made.lines.reduce((n, l) => n + l.amount, 0)).toBe(137000);
  });

  it('nobody on it: no cards, no crash', () => {
    renderIn('en', []);
    expect(screen.queryAllByTestId('payout-card')).toHaveLength(0);
  });
});
