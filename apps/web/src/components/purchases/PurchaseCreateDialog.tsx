'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { localName, otherName } from '@/lib/localized-name';
import { offeredOnly } from '@/lib/product-status';
import { typedNumber, type OrderLineTyped } from '@/lib/purchase-totals';
import { CurrencyRateFields } from '@/components/ui/currency-rate-fields';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { FormWithEffect, QtyList } from '@/components/ui/form-parts';
import { Plus, Trash2 } from '@/components/ui/icons';
import { MoneyInput } from '@/components/ui/money-input';
import { QtyField } from '@/components/ui/popup-parts';
import { FieldWithQuickCreate } from '@/components/ui/quick-create';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { ValidatedForm } from '@/components/ui/validated-form';
import { OrderSlip, type SlipSupplier } from './OrderSlip';

const FORM_ID = 'purchase-create-form';
const CURRENCIES = ['CNY', 'AED', 'USD', 'EGP'];
/** A cycle takes a new order until its goods are being prepared (§15). */
const OPEN_FOR_PURCHASING = ['PLANNING', 'FUNDING', 'PURCHASING'];

interface CycleChoice {
  id: string;
  code: string;
  status?: string;
  originType?: string;
}
type SupplierChoice = SlipSupplier & { contactPerson?: string | null };
interface ProductChoice {
  id: string;
  sku: string;
  name: string;
  nameAr?: string | null;
  status?: string;
  primaryImageKey?: string | null;
}

/** A line as typed. The numbers stay text until they are sent. */
interface Line extends OrderLineTyped {
  key: number;
  productId: string;
}

/**
 * A new purchase order, and beside it the slip it becomes (owner 2026-12-24,
 * mockup 04-1). Everything lives in here, so closing it by any way forgets it
 * all: nothing half-typed greets the next order.
 */
export function PurchaseCreateDialog({
  cycles,
  suppliers,
  products,
  onClose,
}: {
  cycles: CycleChoice[];
  suppliers: SupplierChoice[];
  products: ProductChoice[];
  onClose: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations('purchases');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const codeLabel = useCodeLabel();
  const apiError = useApiError();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [cycleId, setCycleId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [currency, setCurrency] = useState(CURRENCIES[0]);
  const [typedRate, setTypedRate] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const nextKey = useRef(0);
  const submitting = useRef(false);

  // A rate left empty is saved as 1, so the slip has to say 1 too.
  const rate = typedRate || '1';
  // A switched-off product takes no new purchase-order line (§3, 2026-10-14).
  const offered = offeredOnly(products);
  const nameOf = (line: Line) => {
    const product = products.find((p) => p.id === line.productId);
    return product && localName(product, locale);
  };

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/cycles/${cycleId}/purchases`, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      toast(t('createSuccess'), 'success');
      onClose();
    },
    onError: (error) => toast(apiError(error, t('createFailed')), 'error'),
    onSettled: () => {
      submitting.current = false;
    },
  });

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    create.mutate({
      supplierId,
      currency,
      fxRateToEgp: Number(rate),
      orderedOn: new FormData(e.currentTarget).get('orderedDate'),
      items: lines.map((line) => ({
        productId: line.productId,
        orderedQty: typedNumber(line.qty),
        unitPrice: typedNumber(line.price),
        discount: typedNumber(line.discount),
      })),
    });
  };

  const change = (key: number, part: Partial<Line>) =>
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...part } : line)));
  const add = () => {
    nextKey.current += 1;
    const line = { key: nextKey.current, productId: '', qty: '', price: '', discount: '' };
    setLines((prev) => [...prev, line]);
  };

  return (
    <Dialog
      title={t('create')}
      size="wide"
      onClose={onClose}
      busy={create.isPending}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={create.isPending} label={tc('cancel')} />
          <DialogPrimary form={FORM_ID} pending={create.isPending} label={t('createOrder')} />
        </>
      }
    >
      <ValidatedForm id={FORM_ID} onSubmit={submit} className="space-y-4">
        <FormWithEffect
          effect={
            <OrderSlip
              supplier={suppliers.find((s) => s.id === supplierId)}
              cycleCode={cycles.find((c) => c.id === cycleId)?.code}
              lines={lines.map((line) => ({ ...line, name: nameOf(line) }))}
              currency={currency}
              rate={rate}
            />
          }
        >
          <div className="field-row grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('cycle')}
                <FieldMark required />
              </label>
              <Select
                kind="cycle"
                name="cycleId"
                required
                value={cycleId}
                onChange={setCycleId}
                placeholder={tph('chooseCycle')}
                searchPlaceholder={tph('searchCycles')}
                emptyHint={tph('noCyclesToBuyFor')}
                options={cycles
                  .filter((c) => OPEN_FOR_PURCHASING.includes(c.status ?? ''))
                  .map((c) => ({
                    value: c.id,
                    label: c.code,
                    hint: [c.originType && codeLabel('originType', c.originType), c.status && codeLabel('cycleStatus', c.status)]
                      .filter(Boolean)
                      .join(' · '),
                  }))}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('supplier')}
                <FieldMark required />
              </label>
              <FieldWithQuickCreate entity="supplier" onCreated={(made) => setSupplierId(made.id)}>
                <Select
                  kind="supplier"
                  name="supplierId"
                  required
                  value={supplierId}
                  onChange={setSupplierId}
                  placeholder={tph('chooseSupplier')}
                  searchPlaceholder={tph('searchSuppliers')}
                  options={suppliers.map((s) => ({ value: s.id, label: s.name, hint: s.contactPerson ?? undefined }))}
                />
              </FieldWithQuickCreate>
            </div>
          </div>

          <CurrencyRateFields
            rateName="fxRate"
            currencies={CURRENCIES}
            defaultCurrency={CURRENCIES[0]}
            currencyLabel={t('currency')}
            rateLabel={t('fxRate')}
            onCurrencyChange={setCurrency}
            onRateChange={setTypedRate}
            leadHalf
            lead={
              <div className="min-w-0">
                <label className="mb-1 block text-sm font-medium text-foreground">
                  {t('orderedDate')}
                  <FieldMark required />
                </label>
                <DatePicker name="orderedDate" required disableFuture />
              </div>
            }
          />

          <section aria-label={t('items')} className="space-y-3">
            {lines.length > 0 && (
              <QtyList>
                {lines.map((line) => {
                  const id = `po-line-${line.key}`;
                  const of = nameOf(line) ?? t('product');
                  return (
                    <li key={line.key} data-testid="po-line" className="p-3">
                      <div className="field-row grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_2.25rem]">
                        <div className="col-span-2 min-w-0 sm:col-span-1">
                          <label htmlFor={`${id}-product`} className="sr-only">
                            {t('product')}
                          </label>
                          <FieldWithQuickCreate entity="product" onCreated={(made) => change(line.key, { productId: made.id })}>
                            <Select
                              kind="product"
                              id={`${id}-product`}
                              value={line.productId}
                              onChange={(productId) => change(line.key, { productId })}
                              placeholder={tph('chooseProduct')}
                              searchPlaceholder={tph('searchProducts')}
                              options={offered.map((p) => ({
                                value: p.id,
                                label: localName(p, locale),
                                hint: p.sku,
                                imageKey: p.primaryImageKey,
                                keywords: otherName(p, locale),
                              }))}
                            />
                          </FieldWithQuickCreate>
                        </div>
                        <QtyField
                          value={line.qty}
                          onChange={(qty) => change(line.key, { qty })}
                          of={of}
                          invalid={!(typedNumber(line.qty) >= 0)}
                          placeholder={tph('quantity')}
                          // As tall as the picker beside it on a computer; a thumb's height on a phone.
                          className="w-full sm:h-(--field-h) sm:w-32 [&_input]:h-full!"
                          inputProps={{ 'data-testid': 'po-line-qty', 'aria-label': `${t('orderedQty')}: ${of}` }}
                        />
                        <button
                          type="button"
                          data-testid="po-line-remove"
                          aria-label={t('removeItem', { name: of })}
                          title={t('removeItem', { name: of })}
                          onClick={() => setLines((prev) => prev.filter((other) => other.key !== line.key))}
                          className="flex size-11 cursor-pointer items-center justify-center justify-self-end rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-(--field-h) sm:w-9"
                        >
                          <Trash2 className="size-4" />
                        </button>
                        <LineAmount
                          id={`${id}-price`}
                          label={`${t('unitPrice')}: ${of}`}
                          value={line.price}
                          onChange={(price) => change(line.key, { price })}
                          placeholder={tph('money')}
                          suffix={t('eachIn', { currency })}
                          testId="po-line-price"
                        />
                        <LineAmount
                          id={`${id}-discount`}
                          label={`${t('discount')}: ${of}`}
                          value={line.discount}
                          onChange={(discount) => change(line.key, { discount })}
                          placeholder="0"
                          suffix={t('percentOff')}
                          invalid={typedNumber(line.discount) > 100}
                          testId="po-line-discount"
                          className="sm:col-span-2"
                        />
                      </div>
                    </li>
                  );
                })}
              </QtyList>
            )}
            <button
              type="button"
              onClick={add}
              className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-10"
            >
              <Plus className="size-4" />
              {t('addItem')}
            </button>
          </section>
        </FormWithEffect>
      </ValidatedForm>
    </Dialog>
  );
}

/** A line's price or discount: the amount, and what it is in at the field's end. */
function LineAmount({
  id,
  label,
  value,
  onChange,
  placeholder,
  suffix,
  invalid,
  testId,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (raw: string) => void;
  placeholder: string;
  suffix: string;
  invalid?: boolean;
  testId: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <MoneyInput
          id={id}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-in`}
          data-testid={testId}
          className="w-full rounded-lg border border-border bg-card py-2 ps-3 pe-20 text-start text-sm text-foreground tabular-nums placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none aria-invalid:border-destructive"
        />
        <span id={`${id}-in`} className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-muted-foreground">
          {suffix}
        </span>
      </div>
    </div>
  );
}
