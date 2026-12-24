/**
 * What a move from one status to another means on a cycle's own route, for the
 * line under each choice in Change status (owner 2026-12-24, picture 11-0).
 *
 * It only describes. Which moves exist is `cycle-transitions.ts`, and whether
 * one is accepted is the server's.
 */

/** The statuses in the order a cycle goes through them (docs/business/01). */
const ORDER = [
  'PLANNING',
  'FUNDING',
  'PURCHASING',
  'PREPARING',
  'IN_TRANSIT',
  'ARRIVED_UAE',
  'IN_TRANSIT_TO_EGYPT',
  'ARRIVED_EGYPT',
  'VERIFICATION',
  'SELLING',
  'SETTLEMENT',
  'CLOSED',
] as const;

/** Bought in the UAE, it never travels from China. */
const routeOf = (originType: string | undefined) =>
  ORDER.filter((s) => !(originType === 'UAE_DIRECT' && s === 'IN_TRANSIT'));

export type MoveMeaning =
  | { kind: 'next' | 'back' | 'cancel' | 'close' | 'offRoute' | 'skipUae' }
  | { kind: 'skip'; over: string };

export function moveMeaning(from: string, to: string, originType?: string): MoveMeaning {
  if (to === 'CANCELLED') return { kind: 'cancel' };
  const at = (s: string) => (ORDER as readonly string[]).indexOf(s);
  const route = routeOf(originType);
  if (!(route as readonly string[]).includes(to)) return { kind: 'offRoute' };
  if (at(to) < at(from)) return { kind: 'back' };
  if (to === 'CLOSED') return { kind: 'close' };
  const between = route.filter((s) => at(s) > at(from) && at(s) < at(to));
  if (between.length === 0) return { kind: 'next' };
  return between.includes('ARRIVED_UAE') ? { kind: 'skipUae' } : { kind: 'skip', over: between[0] };
}

/** The moves, the route's own next step first; the rest as the table has them. */
export function orderedMoves(from: string, options: readonly string[], originType?: string): string[] {
  const first = options.filter((to) => moveMeaning(from, to, originType).kind === 'next');
  return [...first, ...options.filter((to) => !first.includes(to))];
}
