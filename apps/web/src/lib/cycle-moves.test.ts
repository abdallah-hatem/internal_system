import { describe, expect, it } from 'vitest';
import { VALID_TRANSITIONS, nextStatuses } from './cycle-transitions';
import { moveMeaning, orderedMoves } from './cycle-moves';

describe('moveMeaning: what each move is on this cycle’s route', () => {
  it.each([
    ['IN_TRANSIT', 'ARRIVED_UAE', 'CHINA', { kind: 'next' }],
    ['IN_TRANSIT', 'ARRIVED_EGYPT', 'CHINA', { kind: 'skipUae' }],
    ['PREPARING', 'IN_TRANSIT', 'CHINA', { kind: 'next' }],
    // From China, arriving in the UAE without having travelled is a skip…
    ['PREPARING', 'ARRIVED_UAE', 'CHINA', { kind: 'skip', over: 'IN_TRANSIT' }],
    // …and bought there, it is simply the next step.
    ['PREPARING', 'ARRIVED_UAE', 'UAE_DIRECT', { kind: 'next' }],
    ['PREPARING', 'IN_TRANSIT', 'UAE_DIRECT', { kind: 'offRoute' }],
    ['PREPARING', 'PURCHASING', 'CHINA', { kind: 'back' }],
    ['FUNDING', 'PLANNING', 'CHINA', { kind: 'back' }],
    ['VERIFICATION', 'ARRIVED_EGYPT', 'UAE_DIRECT', { kind: 'back' }],
    ['SETTLEMENT', 'SELLING', 'CHINA', { kind: 'back' }],
    ['SETTLEMENT', 'CLOSED', 'CHINA', { kind: 'close' }],
    ['PLANNING', 'CANCELLED', 'CHINA', { kind: 'cancel' }],
    // No origin known yet reads as the longer route.
    ['PREPARING', 'ARRIVED_UAE', undefined, { kind: 'skip', over: 'IN_TRANSIT' }],
  ])('%s → %s on %s', (from, to, origin, meaning) => {
    expect(moveMeaning(from, to, origin)).toEqual(meaning);
  });
});

describe('orderedMoves', () => {
  it('for every status and route: the same moves the server allows, none added, none lost', () => {
    for (const from of Object.keys(VALID_TRANSITIONS)) {
      for (const origin of ['CHINA', 'UAE_DIRECT', undefined]) {
        const moves = orderedMoves(from, nextStatuses(from), origin);
        expect([...moves].sort(), `${from} ${origin}`).toEqual([...nextStatuses(from)].sort());
      }
    }
  });

  it('the first is never Cancel, nor a step back, nor a stop this cycle does not make', () => {
    for (const from of Object.keys(VALID_TRANSITIONS).filter((s) => nextStatuses(s).length)) {
      for (const origin of ['CHINA', 'UAE_DIRECT']) {
        const [first] = orderedMoves(from, nextStatuses(from), origin);
        expect(['next', 'close'], `${from} on ${origin} starts on ${first}`).toContain(moveMeaning(from, first, origin).kind);
      }
    }
  });
});
