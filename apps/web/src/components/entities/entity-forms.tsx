'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { api } from '../../lib/api';
import { Select } from '../ui/select';
import { TextareaField } from '../ui/textarea-field';
import { ChoiceCards } from '../ui/choice-cards';
import type { DialogSize } from '../ui/dialog';
import { Store, User } from '../ui/icons';
import { FormWithEffect } from '../ui/form-parts';
import { LatinText } from '../ui/latin-text';
import { CompanyCardPreview } from '../companies/company-card';
import { CustomerCardPreview } from '../customers/customer-card';
import { InputField, FieldLabel, FieldMark } from '../ui/fields';
import { FieldWithQuickCreate } from '../ui/quick-create';
import { localName, otherName } from '../../lib/localized-name';
import { countryLabel, countryOptions, isCountryCode } from '../../lib/countries';
import { whatsappHref } from '../../lib/reach';

/**
 * What each record's create form is, in one place.
 *
 * The first version of quick-create carried its own cut-down fields — name for
 * a category, name and country for a supplier. That is a second definition of
 * a form that already exists on the entity's own tab, and the two drift on the
 * first change: add a field to Customers and the `+` beside a sale quietly
 * keeps making customers without it.
 *
 * So the form is defined once and rendered in both places. The tab and the `+`
 * ask for exactly the same things, and a field added here appears in both.
 *
 * Each entry is:
 *
 *   Fields     the inputs, self-sufficient — it fetches whatever options it
 *              needs rather than being handed them, so it works anywhere
 *   toPayload  FormData in, request body out — the same mapping the page's
 *              own submit handler uses
 *   queryKey   the list a picker reads, invalidated after a save
 */

export interface EntityForm {
  endpoint: string;
  queryKey: string[];
  /** Translation namespace the labels come from. */
  namespace: string;
  titleKey: string;
  /** What its button says for a new one ("Add supplier"); "Create" when not said. */
  submitKey?: string;
  /** Its dialog's width, on the tab and behind the `+` alike; the dialog's own default when not said. */
  dialogSize?: DialogSize;
  Fields: (props: { record?: any }) => React.ReactElement;
  toPayload: (fd: FormData) => Record<string, unknown>;
}

const str = (fd: FormData, key: string) => (fd.get(key) as string) || undefined;

/**
 * An Arabic field as sent: what was typed, '' when it was emptied. Sent even
 * when blank, so editing a record and clearing its Arabic name clears it — the
 * API stores '' as null (BUSINESS_LOGIC §3, 2026-10-14).
 */
const arabic = (fd: FormData, key: string) => ((fd.get(key) as string | null) ?? '').trim();

/** The API's limits (apps/api/src/common/arabic-names.ts). */
const NAME_AR_MAX = 200;
const DESCRIPTION_AR_MAX = 1000;

/** A category or product as a picker option: its name for this reader, found by either. */
export function namedOption(
  record: { id: string; name: string; nameAr?: string | null },
  locale: string,
) {
  return {
    value: record.id,
    label: localName(record, locale),
    keywords: otherName(record, locale),
  };
}

/**
 * What is typed in the named fields, for a preview beside them. The inputs
 * keep their values themselves; this only listens (`onInput` on what holds them).
 */
function useTyped<K extends string>(initial: Record<K, string | null | undefined>) {
  const [typed, setTyped] = useState(
    () => Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, v ?? ''])) as Record<K, string>,
  );
  const listen = (e: FormEvent<HTMLElement>) => {
    const { name, value } = e.target as HTMLInputElement;
    if (Object.hasOwn(typed, name)) setTyped((now) => ({ ...now, [name]: value }));
  };
  return { typed, listen };
}

// ─── Category ─────────────────────────────────────────────────────────
function CategoryFields({ record }: { record?: any }) {
  const t = useTranslations('categories');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? r.data),
  });
  const list: any[] = Array.isArray(categories) ? categories : [];

  // What the shop would call it, as it is typed. The inputs keep their own
  // values; what is typed is only listened to.
  const { typed, listen } = useTyped({ name: record?.name, nameAr: record?.nameAr });
  const inShop = localName({ name: typed.name, nameAr: typed.nameAr }, locale).trim();
  // What a change to it reaches: the products filed under it, the ones under those.
  const { products = 0, children = 0 } = record?._count ?? {};
  const inside = [
    products > 0 && t('deleteHasProducts', { count: products }),
    children > 0 && t('deleteHasChildren', { count: children }),
  ].filter(Boolean);
  // Buyers see a flat row of the categories that have something in them (§24).
  const neighbours = list
    .filter((c) => c.id !== record?.id && c.shownInShop !== false && (c._count?.products ?? 0) > 0)
    .slice(0, 3);

  return (
    <div className="space-y-4" onInput={listen}>
      <div className="field-row grid grid-cols-2 gap-3 sm:gap-4">
        <InputField label={t('name')} name="name" defaultValue={record?.name} required placeholder={tph('categoryName')} />
        {/* Written in Arabic whatever the page's language, so it runs right to
            left on /en too. */}
        <InputField
          label={t('nameAr')}
          name="nameAr"
          dir="rtl"
          maxLength={NAME_AR_MAX}
          defaultValue={record?.nameAr ?? undefined}
          placeholder={tph('categoryNameAr')}
        />
      </div>
      <FieldLabel label={t('parentCategory')}>
        <Select
          kind="category"
          name="parentId"
          defaultValue={record?.parentId || ''}
          placeholder={t('noParent')}
          searchPlaceholder={tph('searchCategories')}
          clearable
          options={list
            // A category cannot be its own parent, and only top-level ones
            // are offered — the API refuses deeper nesting anyway.
            .filter((c) => !c.parentId && c.id !== record?.id)
            .map((c) => namedOption(c, locale))}
        />
      </FieldLabel>
      {record && inside.length > 0 && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
          {inside.join(' ')}
        </p>
      )}
      <div data-testid="category-in-shop" className="space-y-2 rounded-xl bg-muted p-4">
        <p className="text-xs text-muted-foreground">{t('inShop')}</p>
        {/* A picture of the shop's own row, which a screen reader has no use for. */}
        <p aria-hidden="true" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          {neighbours.map((c) => (
            <span key={c.id} className="rounded-full px-2.5 py-1 text-muted-foreground">
              <LatinText>{localName(c, locale)}</LatinText>
            </span>
          ))}
          <span className="max-w-full rounded-full bg-primary/12 px-2.5 py-1 text-primary [overflow-wrap:anywhere]">
            {inShop ? <LatinText>{inShop}</LatinText> : t('inShopNoName')}
          </span>
        </p>
        <p className="text-xs text-muted-foreground">
          {record?.shownInShop === false ? t('inShopOff') : t('inShopHint')}
        </p>
      </div>
    </div>
  );
}

// ─── Provider ─────────────────────────────────────────────────────────
/** A shipping provider's one number is its WhatsApp too, when WhatsApp can open it. */
export const providerReach = (p: { phone?: string | null; email?: string | null }) => ({
  phone: p.phone,
  email: p.email,
  whatsapp: whatsappHref(p.phone) ? p.phone : null,
});

/** The form, with the provider's own card building beside it (owner 2026-12-24). */
function ProviderFields({ record }: { record?: any }) {
  const t = useTranslations('providers');
  const tph = useTranslations('placeholders');
  const { typed, listen } = useTyped({
    name: record?.name,
    contactPerson: record?.contactPerson,
    phone: record?.phone,
    email: record?.email,
  });
  return (
    <FormWithEffect
      effect={
        <CompanyCardPreview
          noName={t('previewName')}
          company={{
            name: typed.name,
            line: typed.contactPerson.trim() && <LatinText>{typed.contactPerson}</LatinText>,
            reach: providerReach(typed),
          }}
        />
      }
    >
      <div className="space-y-4" onInput={listen}>
        <InputField label={t('name')} name="name" defaultValue={record?.name} required placeholder={tph('providerName')} />
        <InputField
          label={t('contactPerson')}
          name="contactPerson"
          defaultValue={record?.contactPerson ?? undefined}
          placeholder={tph('contactPerson')}
        />
        <div className="field-row grid grid-cols-1 gap-4 md:grid-cols-2">
          <InputField label={t('phone')} name="phone" type="tel" defaultValue={record?.phone ?? undefined} placeholder={tph('phone')} />
          <InputField label={t('email')} name="email" type="email" defaultValue={record?.email ?? undefined} placeholder={tph('email')} />
        </div>
        <TextareaField label={t('notes')} name="notes" defaultValue={record?.notes ?? undefined} placeholder={t('notesPlaceholder')} />
      </div>
    </FormWithEffect>
  );
}

// ─── Customer ─────────────────────────────────────────────────────────
const CUSTOMER_TYPES = [
  { value: 'B2B', label: 'typeShop', hint: 'typeShopHint', icon: Store },
  { value: 'B2C', label: 'typeRider', hint: 'typeRiderHint', icon: User },
] as const;

/**
 * The form, with the customer's own card building beside it (owner 2026-12-22,
 * design B). The inputs keep their values themselves; what is typed is only
 * listened to, for the card.
 */
function CustomerFields({ record }: { record?: any }) {
  const t = useTranslations('customers');
  const tph = useTranslations('placeholders');
  const [type, setType] = useState<string>(record?.type ?? 'B2B');
  const [typed, setTyped] = useState<Record<string, string>>({
    displayName: record?.displayName ?? '',
    phone: record?.phone ?? '',
    email: record?.email ?? '',
  });
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_17rem]">
      <div
        className="min-w-0 space-y-4"
        onInput={(e) => {
          const { name, value } = e.target as HTMLInputElement;
          if (name in typed) setTyped((now) => ({ ...now, [name]: value }));
        }}
      >
        <InputField
          label={t('name')}
          name="displayName"
          defaultValue={record?.displayName}
          required
          placeholder={tph('customerName')}
        />
        <ChoiceCards
          name="type"
          legend={<>{t('type')}<FieldMark required /></>}
          required
          value={type}
          onChange={setType}
          options={CUSTOMER_TYPES.map((c) => ({ value: c.value, label: t(c.label), description: t(c.hint), icon: c.icon }))}
        />
        <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
          <InputField label={t('phone')} name="phone" type="tel" defaultValue={record?.phone ?? undefined} placeholder={tph('phone')} />
          <InputField label={t('email')} name="email" type="email" defaultValue={record?.email ?? undefined} placeholder={tph('email')} />
        </div>
      </div>
      <CustomerCardPreview
        customer={{
          ...record,
          displayName: typed.displayName,
          type,
          phone: typed.phone.trim(),
          email: typed.email.trim(),
          outstandingBalance: record?.outstandingBalance ?? 0,
        }}
      />
    </div>
  );
}

// ─── Product ──────────────────────────────────────────────────────────
export function ProductFields({ record, onCategory }: { record?: any; onCategory?: (category: {id: string; name: string; nameAr: string | null; slug: string} | null) => void }) {
  const t = useTranslations('products');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? r.data),
  });
  const list: any[] = Array.isArray(categories) ? categories : [];

  // Controlled, so a category made by the `+` beside it can be selected the
  // moment it exists. `defaultValue` cannot: React ignores it after the first
  // render, so the new category would save and the field stay empty.
  const [categoryId, setCategoryId] = useState<string>(record?.categoryId ?? '');
  function chooseCategory(id: string, category = list.find(c => c.id === id)) {
    setCategoryId(id);
    onCategory?.(category ? { id, name: category.name, nameAr: category.nameAr ?? null, slug: category.slug ?? '' } : null);
  }

  return (
    <>
      <InputField label={t('name')} name="name" defaultValue={record?.name} required placeholder={tph('productName')} />
      <InputField
        label={t('nameAr')}
        name="nameAr"
        dir="rtl"
        maxLength={NAME_AR_MAX}
        defaultValue={record?.nameAr ?? undefined}
        placeholder={tph('productNameAr')}
      />
      <FieldLabel label={t('category')}>
        {/* The `+` is here even though this form is itself what a `+` opens.
            Leaving it out was an earlier decision of mine to avoid stacking
            modals, and it recreated the dead end one level down: someone adding
            a product from a purchase line, with no categories yet, had to throw
            the purchase order away to make one. */}
        <FieldWithQuickCreate entity="category" onCreated={(c) => chooseCategory(c.id, c)}>
          <Select
            kind="category"
            name="category"
            value={categoryId}
            onChange={(id) => chooseCategory(id)}
            placeholder={tph('chooseCategory')}
            searchPlaceholder={tph('searchCategories')}
            options={list.map((c) => namedOption(c, locale))}
          />
        </FieldWithQuickCreate>
      </FieldLabel>
      <TextareaField label={t('description')} name="description" defaultValue={record?.description} placeholder={tph('productDescription')} />
      <TextareaField
        label={t('descriptionAr')}
        name="descriptionAr"
        dir="rtl"
        maxLength={DESCRIPTION_AR_MAX}
        defaultValue={record?.descriptionAr ?? undefined}
        placeholder={tph('productDescriptionAr')}
      />
      <InputField label={t('barcode')} name="barcode" defaultValue={record?.barcode} placeholder={tph('barcode')} />
      <InputField
        label={t('minStock')}
        name="minStock"
        type="number"
        placeholder={tph('minStock')}
        defaultValue={record?.minStock}
      />
    </>
  );
}

// ─── Supplier ─────────────────────────────────────────────────────────
/** Where the goods come from, and home: the three picked nearly every time. */
const COUNTRY_CARDS = [
  { code: 'CN', label: 'countryChina' },
  { code: 'AE', label: 'countryUae' },
  { code: 'EG', label: 'countryEgypt' },
] as const;
const OTHER_COUNTRY = 'OTHER';

/** The form, with the supplier's own card building beside it (owner 2026-12-24). */
function SupplierFields({ record }: { record?: any }) {
  const t = useTranslations('suppliers');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const contact = record?.contactJson ?? {};
  // One of a fixed set, so a picker, never a text box (§21, 2026-10-16): the
  // value is the ISO code the API checks, the label the reader's own name for
  // it. A supplier still holding free text from before the codes opens with
  // nothing chosen, so saving it asks for a real country instead of resending
  // the text the server would refuse.
  const countries = useMemo(() => countryOptions(locale), [locale]);
  const stored: string = isCountryCode(record?.country) ? record.country : '';
  const onCard = COUNTRY_CARDS.some((c) => c.code === stored);
  const [card, setCard] = useState<string>(onCard || !stored ? stored : OTHER_COUNTRY);
  const [listed, setListed] = useState<string>(onCard ? '' : stored);
  const country = card === OTHER_COUNTRY ? listed : card;
  const { typed, listen } = useTyped({
    name: record?.name,
    phone: contact.phone,
    email: contact.email,
    wechat: contact.wechat,
    whatsapp: contact.whatsapp,
  });
  return (
    <FormWithEffect
      effect={
        <CompanyCardPreview
          noName={t('previewName')}
          hint={t('previewHint')}
          company={{ name: typed.name, line: country && countryLabel(country, locale), reach: typed }}
        />
      }
    >
      <div className="space-y-4" onInput={listen}>
        <InputField label={t('name')} name="name" defaultValue={record?.name} required placeholder={tph('supplierName')} />
        <div className="space-y-2">
          <ChoiceCards
            name="countryCard"
            legend={<>{t('country')}<FieldMark required /></>}
            required
            compact
            columns="grid-cols-2 lg:grid-cols-4"
            value={card}
            onChange={setCard}
            options={[
              ...COUNTRY_CARDS.map((c) => ({ value: c.code as string, label: t(c.label) })),
              { value: OTHER_COUNTRY, label: t('countryOther') },
            ]}
          />
          {card === OTHER_COUNTRY ? (
            <Select
              kind="country"
              name="country"
              required
              value={listed}
              onChange={setListed}
              placeholder={tph('chooseCountry')}
              searchPlaceholder={tph('searchCountries')}
              options={countries}
            />
          ) : (
            <input type="hidden" name="country" value={card} />
          )}
        </div>
        <div className="field-row grid grid-cols-1 gap-4 md:grid-cols-2">
          <InputField label={t('phone')} name="phone" type="tel" defaultValue={contact.phone} placeholder={tph('supplierPhone')} />
          <InputField label={t('wechat')} name="wechat" defaultValue={contact.wechat} placeholder={tph('wechat')} />
        </div>
        <div className="field-row grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* A number reads left to right in Arabic too; the "+" of its placeholder
              sat after the digits (UI audit 2026-11, L5). */}
          <InputField label={t('whatsapp')} name="whatsapp" dir="ltr" defaultValue={contact.whatsapp} placeholder={tph('whatsapp')} />
          <InputField label={t('email')} name="email" type="email" defaultValue={contact.email} placeholder={tph('email')} />
        </div>
        <TextareaField label={t('notes')} name="notes" defaultValue={record?.notes ?? undefined} placeholder={tph('supplierNotes')} />
      </div>
    </FormWithEffect>
  );
}

// ─── Lender ───────────────────────────────────────────────────────────
// A friend who pays a supplier for us (BUSINESS_LOGIC §18). The Lenders tab and
// the `+` beside a lender picker both render this.
function LenderFields({ record }: { record?: { name?: string; phone?: string | null; notes?: string | null } }) {
  const t = useTranslations('lenders');
  const tph = useTranslations('placeholders');
  return (
    <>
      <InputField label={t('name')} name="name" defaultValue={record?.name} required placeholder={tph('lenderName')} />
      <InputField label={t('phone')} name="phone" type="tel" defaultValue={record?.phone ?? undefined} placeholder={tph('phone')} />
      <TextareaField label={t('notes')} name="notes" defaultValue={record?.notes ?? undefined} placeholder={tph('lenderNotes')} />
      {!record && <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">{t('nextStep')}</p>}
    </>
  );
}

// ─── Temporary investor ───────────────────────────────────────────────
// Someone who puts money into a cycle for a share of its profit (§8). He
// never signs in (§12), so a name is the whole form: the API makes up the
// email and password and fixes the role (`POST /users/investors`). Rendered by
// the `+` beside the Funding card's person picker.
const INVESTOR_NAME_MAX = 80; // the API's limit (users/new-investor.ts)

function InvestorFields() {
  const t = useTranslations('fundingCard');
  const tph = useTranslations('placeholders');
  return (
    <>
      <InputField
        label={t('investorName')}
        name="displayName"
        required
        maxLength={INVESTOR_NAME_MAX}
        placeholder={tph('investorName')}
      />
      <p className="text-xs text-muted-foreground">{t('newInvestorHint')}</p>
    </>
  );
}

// ─── The registry ─────────────────────────────────────────────────────
export const ENTITY_FORMS = {
  category: {
    endpoint: '/categories',
    queryKey: ['categories'],
    namespace: 'categories',
    titleKey: 'create',
    submitKey: 'add',
    Fields: CategoryFields,
    toPayload: (fd) => ({
      name: fd.get('name'),
      nameAr: arabic(fd, 'nameAr'),
      parentId: str(fd, 'parentId'),
    }),
  },
  provider: {
    endpoint: '/providers',
    queryKey: ['providers'],
    namespace: 'providers',
    titleKey: 'create',
    submitKey: 'add',
    dialogSize: 'wide',
    Fields: ProviderFields,
    toPayload: (fd) => ({
      name: fd.get('name'),
      contactPerson: str(fd, 'contactPerson'),
      phone: str(fd, 'phone'),
      email: str(fd, 'email'),
      notes: str(fd, 'notes'),
    }),
  },
  customer: {
    endpoint: '/customers',
    queryKey: ['customers'],
    namespace: 'customers',
    titleKey: 'create',
    dialogSize: 'lg',
    Fields: CustomerFields,
    toPayload: (fd) => ({
      displayName: fd.get('displayName'),
      type: fd.get('type'),
      phone: str(fd, 'phone'),
      email: str(fd, 'email'),
    }),
  },
  product: {
    endpoint: '/products',
    queryKey: ['products'],
    namespace: 'products',
    titleKey: 'create',
    Fields: ProductFields,
    toPayload: (fd) => ({
      name: fd.get('name'),
      nameAr: arabic(fd, 'nameAr'),
      categoryId: str(fd, 'category'),
      ...(fd.has('content') ? { content: JSON.parse(String(fd.get('content'))) } : {}),
      description: str(fd, 'description'),
      descriptionAr: arabic(fd, 'descriptionAr'),
      barcode: str(fd, 'barcode'),
      minStock: fd.get('minStock') ? Number(fd.get('minStock')) : undefined,
    }),
  },
  supplier: {
    endpoint: '/suppliers',
    queryKey: ['suppliers'],
    namespace: 'suppliers',
    titleKey: 'create',
    submitKey: 'add',
    dialogSize: 'wide',
    Fields: SupplierFields,
    toPayload: (fd) => ({
      name: fd.get('name'),
      country: fd.get('country'),
      contactJson: {
        phone: str(fd, 'phone'),
        email: str(fd, 'email'),
        wechat: str(fd, 'wechat'),
        whatsapp: str(fd, 'whatsapp'),
      },
      notes: str(fd, 'notes'),
    }),
  },
  lender: {
    endpoint: '/lenders',
    queryKey: ['lenders'],
    namespace: 'lenders',
    titleKey: 'create',
    submitKey: 'create',
    Fields: LenderFields,
    toPayload: (fd) => ({
      name: fd.get('name'),
      phone: str(fd, 'phone'),
      notes: str(fd, 'notes'),
    }),
  },
  investor: {
    endpoint: '/users/investors',
    // The list the Funding card's person picker reads (`useAllRecords(['users'], …)`).
    queryKey: ['users'],
    namespace: 'fundingCard',
    titleKey: 'newInvestor',
    Fields: InvestorFields,
    toPayload: (fd) => ({ displayName: fd.get('displayName') }),
  },
} satisfies Record<string, EntityForm>;

export type EntityName = keyof typeof ENTITY_FORMS;
