import type { ShopOrderStatus } from '@/shared-contract/shop';

/**
 * The list's status options and the statuses each sends as `?status=`. "All"
 * sends none: the API then puts the orders needing action first (a proof to
 * check, a cash order to call) and the rest newest first.
 */
export const STATUS_FILTERS = {
  all: '',
  toCheck: 'PAYMENT_SUBMITTED',
  toConfirm: 'AWAITING_CONFIRMATION',
  toShip: 'PAID,CONFIRMED',
  awaitingPayment: 'AWAITING_PAYMENT',
  shipped: 'SHIPPED',
  delivered: 'DELIVERED',
  closed: 'RETURNED,CANCELLED,EXPIRED',
} as const satisfies Record<string, '' | string>;

export type StatusFilter = keyof typeof STATUS_FILTERS;
export const STATUS_FILTER_KEYS = Object.keys(STATUS_FILTERS) as StatusFilter[];

export const isStatusFilter = (v: string): v is StatusFilter => Object.hasOwn(STATUS_FILTERS, v);

/** Every status a filter names, for a check that the list covers them all. */
export const filterStatuses = (f: StatusFilter): ShopOrderStatus[] =>
  STATUS_FILTERS[f] ? (STATUS_FILTERS[f].split(',') as ShopOrderStatus[]) : [];
