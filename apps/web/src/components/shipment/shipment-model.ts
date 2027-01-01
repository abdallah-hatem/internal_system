/**
 * The shapes `GET /cycles/:id/shipment` answers with, and the small pure
 * readings the Shipment panel's dialogs make of them.
 *
 * Nothing here works out where goods are. `shipmentPosition` on the server is
 * the one place that arithmetic lives (CLAUDE.md rule 11): entered, delivered,
 * received, waiting, lost and on the way all arrive ready-made, and these
 * helpers only pick which of the server's numbers a field starts from.
 */

import { localName } from '@/lib/localized-name';

export interface ShipmentLossRefund {
  id: string;
  amountEgp: number | string;
  currency: string;
  amount: number | string;
  recordedOn: string;
  payerType: 'SHIPPING_PROVIDER' | 'SUPPLIER';
  payerName?: string | null;
  /** Set when the refund was undone (B5b): listed, but it counts toward nothing. */
  reversedAt?: string | null;
  reversalReason?: string | null;
}

/** A refund that still stands — not undone. */
export const refundStands = (r: ShipmentLossRefund) => !r.reversedAt;

export interface ShipmentLoss {
  id: string;
  legId: string;
  purchaseOrderItemId: string;
  qty: number | string;
  unitCostEgp?: number | string;
  costEgp: number | string;
  reason?: string | null;
  createdAt: string;
  /** Arrive with loss refunds (B5); absent before that, read as nothing refunded. */
  refundedEgp?: number | string;
  unrecoveredEgp?: number | string;
  refunds?: ShipmentLossRefund[];
}

export interface ShipmentDeliveryLine {
  id: string;
  purchaseOrderItemId: string;
  qty: number;
  /** Received into stock from this line (last leg only). */
  received: number;
}

export interface ShipmentDelivery {
  id: string;
  arrivedOn: string;
  lines: ShipmentDeliveryLine[];
  /** The server's answer to "can this be deleted?" (owner, 2026-10-20) — absent from an older server. */
  deletable?: boolean;
  deleteBlockedBy?: 'received' | 'carried' | 'status' | null;
}

/** One departure on a leg (L8, 2026-10-12): the day it left and what it carried. */
export interface ShipmentDeparture {
  id: string;
  departedOn: string;
  lines: { purchaseOrderItemId: string; qty: number; accountedFor?: number }[];
  /** The server's answer to "can this be undone?" — the panel offers Undo only when true. */
  undoable?: boolean;
  undoBlockedBy?: 'used' | 'status' | null;
  /** The shipment's last departure: undoing it takes the cycle back to Preparing (§1, 2026-10-27). */
  undoReturnsTo?: 'PREPARING' | null;
}

export interface ShipmentLegLine {
  purchaseOrderItemId: string;
  entered: number;
  /** Left the leg's origin (L8); absent from a server before L8. */
  departed?: number;
  /** Entered and not yet left: waiting at the leg's origin (L8). */
  atOrigin?: number;
  delivered: number;
  lost: number;
  onTheWay: number;
  received: number | null;
  waiting: number | null;
}

export interface ShipmentLeg {
  legId: string;
  sequence: number;
  isLast: boolean;
  status: string;
  arrivedOn: string | null;
  entered: number;
  departed?: number;
  atOrigin?: number;
  delivered: number;
  lost: number;
  onTheWay: number;
  received: number | null;
  waiting: number | null;
  origin?: string;
  destination?: string;
  departedOn?: string | null;
  lines: ShipmentLegLine[];
  departures?: ShipmentDeparture[];
  deliveries: ShipmentDelivery[];
  losses?: ShipmentLoss[];
  /** The leg goes in handovers (§1, owner 2026-11-20). */
  usesHandovers?: boolean;
  /** A UAE leg with nothing recorded the old way: its first handover puts it in handovers. */
  handoverReady?: boolean;
  /** What its handovers add up to — the server's `legHandovers`; null on a leg recorded the old way. */
  handovers?: LegHandovers | null;
}

/** Who paid a payment of a handover's freight; null on a payment is the business. */
export interface FreightPayer {
  id: string;
  name: string;
  /** A partner is owed it (§18); an investor's is his contribution (no debt). */
  kind: 'PARTNER' | 'INVESTOR';
}

/** One payment of a handover's freight (§2, owner 2026-11-20). */
export interface FreightPayment {
  id: string;
  paidOn: string;
  /** In the handover's currency. */
  amount: string;
  rateToEgp: string;
  amountEgp: string;
  paidByUserId: string | null;
  note: string | null;
  paidBy: FreightPayer | null;
  /** The partners whose accounts paid it, and how much each (§2, 2027-01-01); empty when none did. */
  fromAccounts?: { partnerUserId: string; name: string; amountEgp: string }[];
  /** What the business still owes the partner who paid it, in its currency. */
  owed: { financingId: string; currency: string; owed: string } | null;
}

/** One handover: a lot given to the forwarder in the UAE (§1, 2026-11-20). */
export interface Handover {
  id: string;
  number: number;
  handedOverOn: string;
  pieces: number | null;
  /** The lot's freight in full, in its currency. */
  freightAmount: string;
  freightCurrency: string;
  /** The rate what is still to pay is counted at (the Exchange rates page's at the last freight change). */
  freightRateToEgp: string;
  /** Paid + still to pay at that rate, in pounds. */
  freightAmountEgp: string;
  freightPaid: string;
  freightPaidEgp: string;
  freightToPay: string;
  freightToPayEgp: string;
  payments: FreightPayment[];
  providerId: string | null;
  provider: string | null;
  arrived: number;
  lost: number;
  covered: number;
  toCome: number | null;
  allArrivedOn: string | null;
  open: boolean;
  arrivals: { id: string; arrivedOn: string; lines: { purchaseOrderItemId: string; qty: number }[]; total: number }[];
  lossIds: string[];
}

export interface LegHandovers {
  legId: string;
  handovers: Handover[];
  freightEgp: string;
  freightByCurrency: { currency: string; amount: string }[];
  /** Paid so far, per currency (§2, 2026-11-20). */
  paidByCurrency: { currency: string; amount: string }[];
  /** Still to pay, per currency, the rate it is counted at and ≈ pounds; empty once all is paid. */
  toPayByCurrency: { currency: string; amount: string; rateToEgp: string; amountEgp: string }[];
  covered: number;
  pieces: number;
  legCostEgp: string;
  perPieceEgp: string | null;
  perPiece: { amount: string; currency: string } | null;
  final: boolean;
  stillInUae: number;
  withForwarder: number;
  withForwarderUnknown: number;
  arrived: number;
}

/** A leg recorded through handovers, or about to be by its first one. */
export const inHandovers = (leg: Pick<ShipmentLeg, 'usesHandovers' | 'handoverReady'>) =>
  leg.usesHandovers === true || leg.handoverReady === true;

export interface ShipmentLine {
  purchaseOrderItemId: string;
  productId?: string;
  productName?: string;
  /** The Arabic name, when there is one (§3, 2026-10-14). */
  productNameAr?: string | null;
  ordered: number;
  received: number;
  lost: number;
  atOrigin?: number;
  onTheWay: number;
  waiting: number;
  accounted: boolean;
}

export interface Shipment {
  cycleId: string;
  code: string;
  status: string;
  accounted: boolean;
  totals: { ordered: number; received: number; lost: number; atOrigin?: number; onTheWay: number; waiting: number };
  lines: ShipmentLine[];
  legs: ShipmentLeg[];
  /** What a leg added after the last recorded one would find waiting at its origin (L8). */
  nextLeg?: { purchaseOrderItemId: string; waiting: number }[];
  /** Whether the legs' cost can be changed now (§2, 2026-10-17) — the server's own check. */
  costEditable?: boolean;
  /** The refusal's code when it cannot (`errors.LEG_COST_LOCKED_*`), and what it names. */
  costLockedReason?: string | null;
  costLockedParams?: Record<string, string>;
  /** A change now re-prices the cycle's received units, sold ones included. */
  costChangeRecosts?: boolean;
  /** A leg in handovers whose freight is not final yet (§2, 2026-11-20). */
  freightEstimate?: boolean;
  /**
   * Pieces handed to the forwarder and not arrived (§1, 2026-11-20, the
   * server's `handedOver`): on the way to Egypt, though `totals.atOrigin`
   * still counts them — a handover writes no departure lines. `notLeft` is
   * `atOrigin` less them. Per product nobody knows which they are.
   */
  handedOver?: HandedOver;
  /** Who a freight payment can name besides the business: active partners, this cycle's investors (§2, 2026-11-20). */
  freightPayers?: FreightPayer[];
  /** Missing, not sure yet (§1, 2026-12-30); absent from an older server. */
  missing?: MissingGoods[];
  /** What the cycle's profit falls by if none of them comes back. */
  missingRiskEgp?: string;
  /** How many more of each product could be marked missing, per leg. */
  canBeMissing?: { legId: string; lines: { purchaseOrderItemId: string; qty: number }[] }[];
}

/** Pieces nobody knows the fate of yet (§1, 2026-12-30). */
export interface MissingGoods {
  id: string;
  legId: string;
  purchaseOrderItemId: string;
  qty: number;
  holder: 'SHIPPING_PROVIDER' | 'SUPPLIER';
  missingSince: string;
  note: string | null;
  remindEveryDays: number | null;
  costEgp: string;
  /** Set once they were paid for in part: `leftEgp` is what is waited for. */
  paidEgp: string | null;
  leftEgp: string;
}

/** Whole days from one day to another, both YYYY-MM-DD. */
export const missingDays = (since: string, today: string): number =>
  Math.max(0, Math.round((Date.parse(today) - Date.parse(since)) / 86_400_000));

/** Pieces still not decided: what a settlement waits for. */
export const undecided = (shipment: Pick<Shipment, 'missing'> | undefined): number =>
  (shipment?.missing ?? []).filter((m) => m.paidEgp === null).reduce((s, m) => s + m.qty, 0);

/**
 * The missing pieces are all that is left of the shipment: counting them as
 * lost is what lets the cycle settle. With anything else still to come it
 * would not, and the server refuses it (`SHIPMENT_NOT_ACCOUNTED`).
 */
export const onlyMissingLeft = (shipment: Pick<Shipment, 'missing' | 'totals'> | undefined): boolean => {
  const missing = undecided(shipment);
  if (!shipment || missing === 0) return false;
  const { ordered, received, lost } = shipment.totals;
  return milli(ordered) - milli(received) - milli(lost) === milli(missing);
};

export interface HandedOver {
  withForwarder: number;
  /** Open handovers given no count: an unknown number more is with the forwarder. */
  withForwarderUnknown: number;
  notLeft: number;
  legs: { legId: string; stillInUae: number; withForwarder: number; withForwarderUnknown: number }[];
}

/** Whether anything is with the forwarder — counted or not. */
export const anyWithForwarder = (h: HandedOver | undefined): boolean =>
  !!h && (h.withForwarder > 0 || h.withForwarderUnknown > 0);

export const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Thousandths, the precision quantities are stored at, so 0.1 + 0.2 stays 0.3. */
const milli = (v: unknown) => Math.round(num(v) * 1000);
const fromMilli = (m: number) => m / 1000;

/** The cycle statuses in which receiving is allowed (BUSINESS_LOGIC §3, amendment 6). */
export const RECEIVING_STATUSES = ['ARRIVED_EGYPT', 'VERIFICATION', 'SELLING'];

/** Each ordered line's product, by the name the reader's language shows. */
export const productNamesOf = (shipment: Shipment | undefined, locale: string): Record<string, string> =>
  Object.fromEntries(
    (shipment?.lines ?? []).map((l) => [l.purchaseOrderItemId, localName({ name: l.productName, nameAr: l.productNameAr }, locale) || '—']),
  );

/** Nothing about the shipment moves while a cycle is being settled, is closed or cancelled. */
export const FROZEN_STATUSES = ['SETTLEMENT', 'CLOSED', 'CANCELLED'];

/** Statuses where a cycle cannot hold anything waiting to be received. */
const NOTHING_WAITING = ['PLANNING', 'FUNDING', ...FROZEN_STATUSES];

/** Whether a cycle in this status could have a delivery sitting unreceived. */
export const mayHaveWaiting = (status: string) => !NOTHING_WAITING.includes(status);

/**
 * What each line of a form starts at, read through what was typed.
 *
 * A field the reader has typed into keeps its text, even when the server's
 * figure under it changes on a refetch. A field nobody touched shows the
 * server's current figure. Keeping the two apart is what stops a background
 * refresh from quietly replacing "12" with "25".
 */
export function fieldValue(
  typed: Record<string, string>,
  prefill: Record<string, number>,
  id: string,
): string {
  if (Object.prototype.hasOwnProperty.call(typed, id)) return typed[id];
  const start = prefill[id];
  return start ? String(start) : '';
}

/** Per order line, what waits at a leg's origin — the Record departure prefill (L8). */
export function atOriginByLine(leg: ShipmentLeg): Record<string, number> {
  return Object.fromEntries(leg.lines.map((l) => [l.purchaseOrderItemId, num(l.atOrigin)]));
}

/** Per order line, what a new leg would find waiting — the Shipments page's create-form prefill (L8). */
export function nextLegWaitingByLine(shipment: Pick<Shipment, 'nextLeg'> | undefined): Record<string, number> {
  return Object.fromEntries((shipment?.nextLeg ?? []).map((l) => [l.purchaseOrderItemId, num(l.waiting)]));
}

/** A leg with goods still waiting to leave its origin (L8). */
export const hasWaitingToLeave = (leg: ShipmentLeg) => milli(leg.atOrigin) > 0;

/**
 * The quantities a departure form sends: every row read through what was
 * typed (a typed number is never replaced by a refetch), zeros left out. A
 * text that is not a number is returned as `invalid` for the form to name.
 */
export function departureLinesFrom(
  typed: Record<string, string>,
  prefill: Record<string, number>,
  rowIds: string[],
): { lines: { purchaseOrderItemId: string; qty: number }[]; invalid: string | null } {
  const lines: { purchaseOrderItemId: string; qty: number }[] = [];
  for (const id of rowIds) {
    const qty = parseQty(fieldValue(typed, prefill, id));
    if (qty === null) return { lines: [], invalid: id };
    if (qty !== 0) lines.push({ purchaseOrderItemId: id, qty });
  }
  return { lines, invalid: null };
}

/** Per order line, what a leg still has on the way — the Record delivery prefill. */
export function onTheWayByLine(leg: ShipmentLeg): Record<string, number> {
  return Object.fromEntries(leg.lines.map((l) => [l.purchaseOrderItemId, num(l.onTheWay)]));
}

/** Per order line, what can still be marked lost on a leg: on the way, and on the last leg what waits too. */
export function losableByLine(leg: ShipmentLeg): Record<string, number> {
  return Object.fromEntries(
    leg.lines.map((l) => [
      l.purchaseOrderItemId,
      fromMilli(milli(l.onTheWay) + milli(l.waiting ?? 0)),
    ]),
  );
}

/**
 * What can still be received from each line of a last-leg delivery.
 *
 * The server caps a receipt at the smaller of what the delivery line brought
 * less what was already received from it, and what the order line still has
 * waiting (a loss on the last leg can take waiting units). This reads those
 * two server figures and takes the smaller; it is the field's starting value,
 * and the server checks it again.
 */
export function receivableByLine(
  delivery: ShipmentDelivery,
  leg: ShipmentLeg,
): Record<string, number> {
  const waiting = new Map(leg.lines.map((l) => [l.purchaseOrderItemId, milli(l.waiting ?? 0)]));
  return Object.fromEntries(
    delivery.lines.map((line) => {
      const left = Math.max(0, milli(line.qty) - milli(line.received));
      return [line.id, fromMilli(Math.min(left, waiting.get(line.purchaseOrderItemId) ?? 0))];
    }),
  );
}

/** A last-leg delivery with something on it still to be received. */
export function isWaiting(delivery: ShipmentDelivery, leg: ShipmentLeg): boolean {
  if (!leg.isLast) return false;
  return Object.values(receivableByLine(delivery, leg)).some((q) => q > 0);
}

export interface WaitingDelivery {
  cycleId: string;
  cycleCode: string;
  cycleStatus: string;
  leg: ShipmentLeg;
  delivery: ShipmentDelivery;
  /** Units still to be received from it. */
  units: number;
}

/** Every delivery across these shipments that still has stock to be received, oldest first. */
export function waitingDeliveries(shipments: Shipment[]): WaitingDelivery[] {
  const rows: WaitingDelivery[] = [];
  for (const s of shipments) {
    for (const leg of s.legs ?? []) {
      if (!leg.isLast) continue;
      for (const delivery of leg.deliveries ?? []) {
        const units = Object.values(receivableByLine(delivery, leg)).reduce((a, b) => a + milli(b), 0);
        if (units > 0) {
          rows.push({
            cycleId: s.cycleId,
            cycleCode: s.code,
            cycleStatus: s.status,
            leg,
            delivery,
            units: fromMilli(units),
          });
        }
      }
    }
  }
  return rows.sort(
    (a, b) => a.delivery.arrivedOn.localeCompare(b.delivery.arrivedOn) || a.cycleCode.localeCompare(b.cycleCode),
  );
}

/** Refunded so far and what is still unrecovered on a loss; zero refunded when the server sends no figure. */
export function lossRecovery(loss: ShipmentLoss) {
  const cost = num(loss.costEgp);
  const refunded = num(loss.refundedEgp);
  const unrecovered =
    loss.unrecoveredEgp !== undefined && loss.unrecoveredEgp !== null
      ? num(loss.unrecoveredEgp)
      : Math.max(0, Math.round((cost - refunded) * 100) / 100);
  // Only refunds still standing block a take-back: once each is undone the loss can go (§6, B5b).
  return { cost, refunded, unrecovered, hasRefunds: refunded > 0 || (loss.refunds ?? []).some(refundStands) };
}

/**
 * A refund typed on the form, in pounds, to the cent, half up — what the
 * server books (`refundEgp`, apps/api `common/loss-refunds.ts`; the office app
 * cannot import API code). Null until there is an amount and a rate.
 */
export function refundInEgp(amount: string, rate: string): number | null {
  const egpCents = Number(amount) * Number(rate) * 100;
  if (!(egpCents > 0) || !Number.isFinite(egpCents)) return null;
  // 15 digits: 1.005 × 100 is 100.49999999999999 in a float, and would round down.
  return Math.round(Number(egpCents.toPrecision(15))) / 100;
}

/**
 * The share of what entered a leg that is neither waiting to leave nor on the way — delivered or
 * marked lost — as 0..100, for the row's progress bar.
 */
export function legLineProgress(line: ShipmentLegLine): number {
  const entered = milli(line.entered);
  if (entered === 0) return 0;
  // Goods still waiting at the origin have not got anywhere either (L8).
  return Math.round(((entered - milli(line.onTheWay) - milli(line.atOrigin)) / entered) * 100);
}

/** A typed quantity as a number, or null when it is not one. Empty reads as zero. */
export function parseQty(text: string): number | null {
  const trimmed = text.trim().replace(/,/g, '');
  if (trimmed === '') return 0;
  if (!/^-?\d*\.?\d+$/.test(trimmed) && !/^-?\d+\.?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * What a form's counts add up to, for its footer. Null while one of them is
 * not a count — not a number, or below zero — so the footer never shows a
 * total the form could not send.
 */
export function sumCounts(texts: string[]): number | null {
  let total = 0;
  for (const text of texts) {
    const qty = parseQty(text);
    if (qty === null || qty < 0) return null;
    total += milli(qty);
  }
  return fromMilli(total);
}

/** How far a typed count is past what there is; 0 when it is not, or is not a number. */
export function countOver(text: string, max: number): number {
  const qty = parseQty(text);
  return qty === null ? 0 : fromMilli(Math.max(0, milli(qty) - milli(max)));
}

/** How far a typed count is short of what there is; 0 when it is not, or is not a count. */
export function countShort(text: string, max: number): number {
  const qty = parseQty(text);
  return qty === null || qty < 0 ? 0 : fromMilli(Math.max(0, milli(max) - milli(qty)));
}

/**
 * A leg still asking for something: goods waiting to leave or on the way, a
 * last-leg delivery not yet received, or a loss not yet paid back. The cycle
 * page opens these and folds the rest, so a finished leg is one line
 * (owner 2026-10-17: the card was hard to read).
 */
export function legNeedsAttention(leg: ShipmentLeg): boolean {
  if (leg.status !== 'ARRIVED') return true;
  if (leg.onTheWay > 0 || hasWaitingToLeave(leg)) return true;
  if (leg.isLast && (num(leg.waiting) > 0 || leg.lines.some((l) => num(l.waiting) > 0))) return true;
  return (leg.losses ?? []).some((loss) => lossRecovery(loss).unrecovered > 0);
}

/** The count columns a leg's product table can show, in order. */
export type LegCount = 'ordered' | 'atOrigin' | 'delivered' | 'received' | 'waiting' | 'lost' | 'onTheWay';

/**
 * Which counts a leg's table shows. Ordered and delivered always; received
 * on the last leg, where goods are received; the rest only while some product
 * has one, so an arrived leg is not a row of zeros.
 */
export function legCounts(leg: ShipmentLeg): LegCount[] {
  const any = (pick: (l: ShipmentLegLine) => unknown) => leg.lines.some((l) => num(pick(l)) > 0);
  return (['ordered', 'atOrigin', 'delivered', 'received', 'waiting', 'lost', 'onTheWay'] as const).filter((c) => {
    switch (c) {
      case 'ordered':
      case 'delivered':
        return true;
      case 'received':
        return leg.isLast;
      case 'waiting':
        return leg.isLast && any((l) => l.waiting);
      case 'atOrigin':
        return any((l) => l.atOrigin);
      case 'lost':
        return any((l) => l.lost);
      case 'onTheWay':
        return any((l) => l.onTheWay);
    }
  });
}

/** How much of the order is accounted for — received or lost — as a whole percentage. */
export function shipmentProgress(totals: Shipment['totals']): number {
  const ordered = num(totals.ordered);
  if (ordered <= 0) return 0;
  return Math.min(100, Math.round(((num(totals.received) + num(totals.lost)) / ordered) * 100));
}
