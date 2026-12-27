'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  hasArabicDigits,
  nextPhoneValue,
  shopDetailsSchema,
  type OfficeShopDetailsResult,
  type OfficeShopOrder,
  type ShopDetails,
} from '@/shared-contract/shop';
import { DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { CustomerLink } from '@/components/ui/entity-link';
import { FieldMark } from '@/components/ui/fields';
import { Check, X } from '@/components/ui/icons';
import { popupInputClass } from '@/components/ui/popup-fields';
import { editShopDetails, governorateName } from '@/lib/shop-orders';
import { cn } from '@/lib/utils';
import { OverOrderDialog, isolate, useSendOnce } from './shop-action-parts';

type Field = keyof ShopDetails;
const FIELDS: readonly Field[] = ['name', 'phone', 'city', 'line', 'notes'];
type Typed = Record<Field, string>;

const detailsOf = (o: OfficeShopOrder): Typed => ({
  name: o.buyerName,
  phone: o.buyerPhone,
  city: o.city,
  line: o.addressLine,
  notes: o.addressNotes ?? '',
});

/** What checkout would say is wrong with each, as a key under `editDetails.wrong`. */
function wrongWith(typed: Typed): Partial<Record<Field, string>> {
  const found: Partial<Record<Field, string>> = {};
  for (const issue of shopDetailsSchema.safeParse({ version: 0, ...typed }).error?.issues ?? []) {
    const field = issue.path[0] as Field;
    found[field] ??= issue.code === 'too_big' ? 'tooLong' : typed[field].trim() === '' ? 'required' : field;
  }
  return found;
}

/**
 * The buyer's name, phone and address, corrected before the parcel leaves (§24,
 * owner 2026-12-27), by checkout's own rules. The governorate is shown and not
 * offered: its delivery costs another amount.
 */
export function EditDetailsDialog({
  order,
  onClose,
  onDone,
  onStale,
}: {
  order: OfficeShopOrder;
  onClose: () => void;
  onDone: (result: OfficeShopDetailsResult) => void;
  onStale: (message: string) => void;
}) {
  const t = useTranslations('onlineOrders.editDetails');
  const to = useTranslations('onlineOrders');
  const locale = useLocale();
  const id = useId();
  const [typed, setTyped] = useState(() => detailsOf(order));
  const [wrong, setWrong] = useState<Partial<Record<Field, string>>>({});
  const { pending, busy, problem, setProblem, send } = useSendOnce(
    (body: ShopDetails) => editShopDetails(order.id, { version: order.version, ...body }),
    { onDone, onStale },
  );

  const was = detailsOf(order);
  const changed = FIELDS.some((f) => typed[f].trim() !== was[f]);
  const newPhone = typed.phone.length === 11 && typed.phone !== was.phone;

  const set = (field: Field, value: string) => {
    setProblem(null);
    if (field === 'phone' && hasArabicDigits(value)) return setWrong((w) => ({ ...w, phone: 'englishDigits' }));
    setTyped((v) => ({ ...v, [field]: field === 'phone' ? nextPhoneValue(v.phone, value) : value }));
    setWrong((w) => ({ ...w, [field]: undefined }));
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy()) return;
    const found = wrongWith(typed);
    setWrong(found);
    const first = FIELDS.find((f) => found[f]);
    if (first) return document.getElementById(`${id}-${first}`)?.focus();
    send({ ...typed, notes: typed.notes.trim() || undefined });
  };

  const field = (name: Field, max: number, extra: { rows?: number; hint?: ReactNode } = {}) => {
    const bad = wrong[name];
    const shared = {
      id: `${id}-${name}`,
      name,
      value: typed[name],
      disabled: pending,
      required: name !== 'notes',
      'aria-invalid': bad ? true : undefined,
      'aria-describedby': bad || extra.hint ? `${id}-${name}-note` : undefined,
    };
    return (
      <div>
        <label htmlFor={shared.id} className="mb-1 block text-sm font-medium text-foreground">
          {t(name)}
          <FieldMark required={shared.required} />
        </label>
        {name === 'phone' ? (
          <input
            {...shared}
            placeholder={t(`ph.${name}`)}
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            onChange={(e) => set(name, e.target.value)}
            className={cn(popupInputClass, 'font-mono', bad && 'border-destructive')}
          />
        ) : extra.rows ? (
          <textarea
            {...shared}
            placeholder={t(`ph.${name}`)}
            rows={extra.rows}
            maxLength={max}
            dir={typed[name] ? 'auto' : undefined}
            onChange={(e) => set(name, e.target.value)}
            className={cn(popupInputClass, 'resize-y leading-relaxed', bad && 'border-destructive')}
          />
        ) : (
          <input
            {...shared}
            placeholder={t(`ph.${name}`)}
            type="text"
            autoComplete="off"
            maxLength={max}
            dir={typed[name] ? 'auto' : undefined}
            onChange={(e) => set(name, e.target.value)}
            className={cn(popupInputClass, bad && 'border-destructive')}
          />
        )}
        {bad ? (
          <p id={`${id}-${name}-note`} role="alert" className="mt-1 text-xs text-destructive">
            {t(`wrong.${bad as 'required'}`)}
          </p>
        ) : (
          extra.hint && (
            <p id={`${id}-${name}-note`} className="mt-1 text-xs text-muted-foreground">
              {extra.hint}
            </p>
          )
        )}
      </div>
    );
  };

  return (
    <OverOrderDialog
      title={t('title')}
      subtitle={order.number}
      size="md"
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      cardProps={{ 'data-testid': 'edit-details-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={to('back')} />
          <DialogPrimary pending={pending} disabled={!changed} label={t('save')} />
        </>
      }
    >
      <div className="space-y-4">
        {field('name', 80)}
        {field('phone', 11, { hint: newPhone ? t('newPhone', { phone: isolate(was.phone) }) : undefined })}
        <div className="rounded-lg bg-muted/60 px-3 py-2.5 text-sm">
          <p className="font-semibold text-foreground">
            {t('governorate')}: {governorateName(order.governorate, locale)}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('governorateStays')}</p>
        </div>
        {field('city', 80)}
        {field('line', 240, { rows: 2 })}
        {field('notes', 300, { rows: 2 })}
        <DialogAlert message={problem} testId="edit-details-error" />
      </div>
    </OverOrderDialog>
  );
}

/** Said at the top of the order once saved: and what became of the customer its sale is on. */
export function DetailsSaved({ customer, onDismiss }: { customer: OfficeShopDetailsResult['customer']; onDismiss: () => void }) {
  const t = useTranslations('onlineOrders.editDetails');
  const kept = customer && customer.outcome !== 'CORRECTED';
  return (
    <section
      data-testid="details-saved"
      className={cn(
        'flex items-start justify-between gap-3 rounded-[10px] border p-4',
        kept ? 'border-warning/50 bg-warning/10' : 'border-success/40 bg-success/10',
      )}
    >
      <div role="status" className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
        <p className="flex items-start gap-1.5 font-semibold text-success">
          <Check className="mt-0.5 size-4 shrink-0" />
          {t('saved')}
        </p>
        {customer && (
          <p className="text-foreground">
            {t.rich(`customer.${customer.outcome}`, { who: () => <CustomerLink id={customer.id} name={customer.name} /> })}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('dismiss')}
        className="-m-1.5 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </section>
  );
}
