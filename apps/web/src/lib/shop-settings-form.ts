import {
  EGYPT_GOVERNORATES,
  shopSettingsSchema,
  type GovernorateCode,
  type ShopPages,
  type ShopSettings,
} from '@/shared-contract/shop';

/**
 * The shop settings as the form holds them, and back (BUSINESS_LOGIC §24).
 *
 * The form keeps amounts and links as the text typed ('' for none) and always
 * all 27 governorates in the contract's order — a governorate the server has
 * no fee for shows switched off — so nothing has to be added before it can be
 * edited. What is sent is checked against the shared `shopSettingsSchema`, the
 * one the API refuses with, and the API's other rule (a cash-on-delivery cap
 * of zero is refused: COD_LIMIT_INVALID) is checked here in the same words.
 */

export interface FeeRow {
  governorate: GovernorateCode;
  feeEgp: string;
  enabled: boolean;
}

export interface ShopSettingsDraft {
  banners?: ShopSettings['banners'];
  ordersOpen: boolean;
  /** The day the store counts down to while it is closed; '' for none. */
  opensOn: string;
  instapayAddress: string;
  instapayAccountName: string;
  instapayPhone: string;
  instapayLink: string;
  instapayQrUrl: string;
  codEnabled: boolean;
  codMaxTotalEgp: string;
  freeDeliveryFromEgp: string;
  fees: FeeRow[];
  pages: ShopPages;
}

export const PAGE_KEYS = ['about', 'deliveryReturns', 'privacy', 'terms'] as const;
export type PageKey = (typeof PAGE_KEYS)[number];
export const PAGE_MAX = 8000;
export const TEXT_MAX = { instapayAddress: 80, instapayAccountName: 80, instapayPhone: 24 } as const;

/** A fee read back from the API ("60.00") shows as typed ("60"); cents stay. */
const asTyped = (money: string | null) => (money === null ? '' : money.replace(/\.00$/, ''));

export function toDraft(s: ShopSettings): ShopSettingsDraft {
  const stored = new Map(s.deliveryFees.map((f) => [f.governorate, f]));
  return {
    banners: s.banners,
    ordersOpen: s.ordersOpen,
    opensOn: s.opensOn ?? '',
    instapayAddress: s.instapayAddress,
    instapayAccountName: s.instapayAccountName,
    instapayPhone: s.instapayPhone,
    instapayLink: s.instapayLink ?? '',
    instapayQrUrl: s.instapayQrUrl ?? '',
    codEnabled: s.codEnabled,
    codMaxTotalEgp: asTyped(s.codMaxTotalEgp),
    freeDeliveryFromEgp: asTyped(s.freeDeliveryFromEgp),
    fees: EGYPT_GOVERNORATES.map((g) => {
      const f = stored.get(g.code);
      return { governorate: g.code, feeEgp: f ? asTyped(f.feeEgp) : '', enabled: f?.enabled ?? false };
    }),
    pages: { ...s.pages },
  };
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim());

export function toPayload(d: ShopSettingsDraft): ShopSettings {
  return {
    banners: d.banners,
    ordersOpen: d.ordersOpen,
    // Open: there is nothing left to count down to.
    opensOn: d.ordersOpen ? null : orNull(d.opensOn),
    instapayAddress: d.instapayAddress.trim(),
    instapayAccountName: d.instapayAccountName.trim(),
    instapayPhone: d.instapayPhone.trim(),
    instapayLink: orNull(d.instapayLink),
    instapayQrUrl: orNull(d.instapayQrUrl),
    codEnabled: d.codEnabled,
    codMaxTotalEgp: orNull(d.codMaxTotalEgp),
    freeDeliveryFromEgp: orNull(d.freeDeliveryFromEgp),
    // A governorate switched off with no fee typed is stored at 0: it is not
    // delivered to, so its fee is never charged.
    deliveryFees: d.fees.map((f) => ({
      governorate: f.governorate,
      feeEgp: f.feeEgp.trim() === '' && !f.enabled ? '0' : f.feeEgp.trim(),
      enabled: f.enabled,
    })),
    pages: d.pages,
  };
}

/** Why a field is refused, as a key under `shopSettings.err`. */
export type FieldError = 'money' | 'positive' | 'url' | 'tooLong' | 'fee';

/**
 * Field path → what is wrong with it. Paths: `codMaxTotalEgp`, `instapayLink`,
 * `fees.CAI`, `pages.aboutEn`, … Empty when the settings can be sent.
 */
export function validateDraft(d: ShopSettingsDraft): Record<string, FieldError> {
  const errors: Record<string, FieldError> = {};
  const payload = toPayload(d);
  const parsed = shopSettingsSchema.safeParse(payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [head, index] = issue.path;
      if (head === 'deliveryFees' && typeof index === 'number') {
        errors[`fees.${payload.deliveryFees[index].governorate}`] = 'fee';
      } else if (head === 'pages' && typeof index === 'string') {
        errors[`pages.${index}`] = 'tooLong';
      } else if (head === 'instapayLink' || head === 'instapayQrUrl') {
        errors[head] = 'url';
      } else if (head === 'codMaxTotalEgp' || head === 'freeDeliveryFromEgp') {
        errors[head] = 'money';
      } else if (typeof head === 'string') {
        errors[head] = issue.code === 'too_big' ? 'tooLong' : 'money';
      }
    }
  }
  // A link riders tap must open in their browser: a full http(s) address.
  for (const key of ['instapayLink', 'instapayQrUrl'] as const) {
    const v = payload[key];
    if (v !== null && !/^https?:\/\//i.test(v)) errors[key] = 'url';
  }
  // COD_LIMIT_INVALID: a cap of zero reads as "a cap is set" and refuses every cash order.
  if (!errors.codMaxTotalEgp && payload.codMaxTotalEgp !== null && Number(payload.codMaxTotalEgp) <= 0) {
    errors.codMaxTotalEgp = 'positive';
  }
  return errors;
}

/** "Set all": one fee for every governorate. Which ones are delivered to is left as it was. */
export function setAllFees(d: ShopSettingsDraft, fee: string): ShopSettingsDraft {
  return { ...d, fees: d.fees.map((f) => ({ ...f, feeEgp: fee })) };
}

/** Deliver everywhere, or nowhere. */
export function setAllEnabled(d: ShopSettingsDraft, enabled: boolean): ShopSettingsDraft {
  return { ...d, fees: d.fees.map((f) => ({ ...f, enabled })) };
}

export const sameDraft = (a: ShopSettingsDraft, b: ShopSettingsDraft) => JSON.stringify(a) === JSON.stringify(b);
