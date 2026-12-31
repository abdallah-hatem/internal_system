import { createShopOrderSchema, shopConfirmAnswerSchema, shopSavedDetailsSchema, type CreateShopOrder, type DeliveryPin, type ShopPaymentMethod, type ShopSavedDetails } from '@sf/shared';
import type { CartLine } from './cart';

export type CheckoutField = 'name' | 'phone' | 'governorate' | 'city' | 'line' | 'notes' | 'email' | 'paymentMethod' | 'lines';

export interface CheckoutInput {
  name: string;
  phone: string;
  governorate: string;
  city: string;
  line: string;
  notes: string;
  email: string;
  paymentMethod: ShopPaymentMethod | null;
  website: string;
}

/** A place on the map: sent with the order only once the buyer confirmed it. */
export type PinChoice = { point: DeliveryPin; confirmed: boolean };

export const EMPTY_CHECKOUT: CheckoutInput = { name: '', phone: '', governorate: '', city: '', line: '', notes: '', email: '', paymentMethod: null, website: '' };

/** Message keys under `field.*` for each rule. */
type FieldMessage = 'required' | 'nameShort' | 'tooLong' | 'phone' | 'governorate' | 'cityShort' | 'addressShort' | 'email' | 'method';

const FIELD_OF: Record<string, CheckoutField> = {
  'buyer.name': 'name',
  'buyer.phone': 'phone',
  'buyer.email': 'email',
  'address.governorate': 'governorate',
  'address.city': 'city',
  'address.line': 'line',
  'address.notes': 'notes',
  paymentMethod: 'paymentMethod',
};

type FieldErrors = Partial<Record<CheckoutField, FieldMessage>>;
export type CheckoutResult = { ok: true; order: CreateShopOrder } | { ok: false; errors: FieldErrors };

/**
 * Builds the order and checks it with the contract's own schema
 * (createShopOrderSchema), so the form and the API apply the same rules. The
 * phone is normalised by that schema: "+20 101 234 5678" is sent as 01012345678.
 */
export function buildOrder(input: CheckoutInput, lines: CartLine[], idempotencyKey: string, locale: 'ar' | 'en', signedIn = false): CheckoutResult {
  const candidate = {
    idempotencyKey,
    locale,
    buyer: { name: input.name, phone: input.phone, email: input.email.trim() },
    address: { governorate: input.governorate, city: input.city, line: input.line, notes: input.notes.trim() ? input.notes : undefined },
    paymentMethod: input.paymentMethod ?? undefined,
    lines: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
    website: input.website,
  };
  const parsed = createShopOrderSchema.safeParse(candidate);
  if (parsed.success) {
    if (signedIn && !parsed.data.buyer.email) return { ok: false, errors: { email: 'required' } };
    return { ok: true, order: parsed.data };
  }

  const errors = errorsOf(parsed.error.issues, input);
  if (signedIn && !input.email.trim()) errors.email = 'required';
  return { ok: false, errors };
}

/** The first broken rule of each field. */
function errorsOf(issues: { path: PropertyKey[]; code: string }[], input: CheckoutInput): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const path = issue.path.map(String);
    const key = path.slice(0, 2).join('.');
    const field: CheckoutField | undefined = FIELD_OF[key] ?? FIELD_OF[path[0] ?? ''] ?? (path[0] === 'lines' ? 'lines' : undefined);
    if (!field || errors[field]) continue;
    errors[field] = messageFor(field, issue.code, input);
  }
  return errors;
}

/** What is kept in an account: the delivery part of an order, by the same rules and with the same words. */
export function buildDetails(input: CheckoutInput): { ok: true; details: ShopSavedDetails } | { ok: false; errors: FieldErrors } {
  const parsed = shopSavedDetailsSchema.safeParse({
    buyer: { name: input.name, phone: input.phone },
    address: { governorate: input.governorate, city: input.city, line: input.line, notes: input.notes.trim() ? input.notes : undefined },
  });
  return parsed.success ? { ok: true, details: parsed.data } : { ok: false, errors: errorsOf(parsed.error.issues, input) };
}

export type AddressErrors = Partial<Record<'city' | 'line' | 'notes', FieldMessage>>;

/** An address corrected from the WhatsApp link: the same rules and words as at checkout. */
export function addressErrors(a: Pick<CheckoutInput, 'city' | 'line' | 'notes'>): AddressErrors {
  const parsed = shopConfirmAnswerSchema.shape.address.safeParse({ city: a.city, line: a.line, notes: a.notes.trim() || undefined });
  const errors: AddressErrors = {};
  for (const issue of parsed.error?.issues ?? []) {
    const field = issue.path[0] as keyof AddressErrors;
    errors[field] ??= messageFor(field, issue.code, { ...EMPTY_CHECKOUT, ...a });
  }
  return errors;
}

/** As the form reads, from the top: the first mistake is the one the buyer meets first. */
const READING_ORDER: CheckoutField[] = ['name', 'phone', 'governorate', 'city', 'line', 'notes', 'email', 'paymentMethod', 'lines'];

export function firstWrong(errors: Partial<Record<CheckoutField, unknown>>): CheckoutField | undefined {
  return READING_ORDER.find((f) => errors[f]);
}

/** Whether the delivery details are all there: everything an order needs but the goods and how they are paid for. */
export function deliveryDone(input: CheckoutInput, signedIn: boolean): boolean {
  const built = buildOrder(input, [], '', 'ar', signedIn);
  return built.ok || Object.keys(built.errors).every((f) => f === 'lines' || f === 'paymentMethod');
}

function messageFor(field: CheckoutField, code: string, input: CheckoutInput): FieldMessage {
  const value = String((input as unknown as Record<string, unknown>)[field] ?? '').trim();
  if (code === 'too_big') return 'tooLong';
  switch (field) {
    case 'name':
      return value ? 'nameShort' : 'required';
    case 'phone':
      return value ? 'phone' : 'required';
    case 'governorate':
      return 'governorate';
    case 'city':
      return value ? 'cityShort' : 'required';
    case 'line':
      return value ? 'addressShort' : 'required';
    case 'email':
      return 'email';
    case 'paymentMethod':
      return 'method';
    default:
      return 'required';
  }
}
