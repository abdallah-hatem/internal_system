import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIND_EVENTS, kindOf, NOTIFICATION_KINDS } from './notification-kinds';

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory()
      ? sources(join(dir, f.name))
      : f.name.endsWith('.ts') && !f.name.endsWith('.spec.ts')
        ? [readFileSync(join(dir, f.name), 'utf8')]
        : [],
  );

describe('notification kinds', () => {
  it('every event the API raises is in one of them, so no filter misses it', () => {
    const raised = new Set(
      sources(join(__dirname, '..')).flatMap((s) =>
        [...s.matchAll(/eventType: '([A-Z_]+)'/g)].map((m) => m[1]),
      ),
    );
    // Raised through a variable (shop-orders.service), so named here.
    raised
      .add('SHOP_ORDER_PLACED')
      .add('SHOP_PAYMENT_PROOF_SENT')
      .add('SHOP_PAYMENT_PROOF_LATE')
      .add('SHOP_ORDER_CONFIRMED_BY_BUYER')
      .add('SHOP_ORDER_CANCELLED_BY_BUYER')
      .add('SHOP_ORDER_CONFIRM_SOLD_OUT');
    expect(raised.size).toBeGreaterThan(15);
    // About the server, not the business: it shows under All only.
    raised.delete('BACKUP_MISSED');
    expect([...raised].filter((e) => !kindOf(e))).toEqual([]);
  });

  it('no event is in two, or its counts would add up to more than there are', () => {
    const all = NOTIFICATION_KINDS.flatMap((k) => [...KIND_EVENTS[k]]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('an event nobody has heard of has no kind', () => {
    expect(kindOf('SOMETHING_NEW')).toBeNull();
    expect(kindOf('')).toBeNull();
  });
});
