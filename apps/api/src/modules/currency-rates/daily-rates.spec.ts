import { readRates } from './daily-rates.service';

/** Today's rates (BUSINESS_LOGIC §22, owner 2026-12-28): what may be taken from the source's answer. */
describe('reading the rate source', () => {
  const answer = (rates: Record<string, unknown>, result = 'success') => ({
    result,
    rates,
  });

  it('gives pounds for a dollar and for a dirham, to four decimals', () => {
    const r = readRates(answer({ EGP: 53.881528, AED: 3.6725 }));
    expect(r.USD.toString()).toBe('53.8815');
    expect(r.AED.toString()).toBe('14.6716');
  });

  it.each([
    ['nothing', undefined],
    ['a page instead of rates', '<html>'],
    ['an error', answer({ EGP: 53, AED: 3.6725 }, 'error')],
    ['no pound', answer({ AED: 3.6725 })],
    ['a zero pound', answer({ EGP: 0, AED: 3.6725 })],
    ['a negative pound', answer({ EGP: -53, AED: 3.6725 })],
    ['a pound in words', answer({ EGP: '53', AED: 3.6725 })],
    ['a zero dirham', answer({ EGP: 53, AED: 0 })],
    ['a dirham off its peg', answer({ EGP: 53, AED: 1 })],
  ])('refuses %s', (_, body) => {
    expect(() => readRates(body)).toThrow();
  });
});
