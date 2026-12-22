import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { phoneActionsFor, quickActionsFor } from '../dashboard/dashboard-model';

/** The dock's add button offers only what the reader may do. */
describe('the phone add button', () => {
  it('offers a core partner all four, in both languages', () => {
    const keys = phoneActionsFor('CORE_PARTNER').map((a) => a.key);
    expect(keys).toEqual(['newSale', 'recordPayment', 'newCustomer', 'newCycle']);
    for (const m of [en, ar]) for (const k of keys) expect(m.dashboard.actions[k].trim()).not.toBe('');
  });

  it('offers nothing to an investor, an unknown role or nobody', () => {
    for (const role of ['TEMP_INVESTOR', 'SOMETHING_ELSE', undefined]) expect(phoneActionsFor(role)).toEqual([]);
  });

  it('never offers a dashboard action the dashboard itself withholds', () => {
    for (const role of ['CORE_PARTNER', 'SALES', 'WAREHOUSE', 'ACCOUNTANT', 'TEMP_INVESTOR']) {
      const allowed = quickActionsFor(role).map((a) => a.key as string);
      const offered = phoneActionsFor(role).map((a) => a.key as string).filter((k) => k !== 'newCustomer');
      expect(offered).toEqual(allowed);
    }
  });
});
