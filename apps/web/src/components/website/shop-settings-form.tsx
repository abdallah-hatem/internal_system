'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ShopSettings } from '@/shared-contract/shop';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { LatinText } from '@/components/ui/latin-text';
import { MoneyInput } from '@/components/ui/money-input';
import { toast } from '@/components/ui/toast';
import { Banknote, FileText, ImagePlus, ShoppingBag, Smartphone, Truck, type IconComponent } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { businessToday } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { apiErrorCode, useApiError } from '@/lib/api-error';
import {
  PAGE_KEYS,
  PAGE_MAX,
  TEXT_MAX,
  sameDraft,
  setAllEnabled,
  setAllFees,
  toDraft,
  toPayload,
  validateDraft,
  type FieldError,
  type ShopSettingsDraft,
} from '@/lib/shop-settings-form';
import { CMS_INPUT, CmsField } from './cms-field';
import { CmsSaveBar, CmsSections, sectionAtFault, sectionOf, useFocusFault } from './cms-sections';
import { BannerEditor } from './banner-editor';
import { GovernorateFees } from './governorate-fees';

export const SHOP_SETTINGS_KEY = ['website', 'shop-settings'] as const;

export const SHOP_SECTIONS = ['orders', 'instapay', 'cod', 'delivery', 'banners', 'pages'] as const;
export type ShopSection = (typeof SHOP_SECTIONS)[number];

/** Which section each part of the draft is edited in. A field missing here does not compile. */
const SECTION_OF: Record<keyof ShopSettingsDraft, ShopSection> = {
  ordersOpen: 'orders',
  opensOn: 'orders',
  instapayAddress: 'instapay',
  instapayAccountName: 'instapay',
  instapayPhone: 'instapay',
  instapayLink: 'instapay',
  instapayQrUrl: 'instapay',
  codEnabled: 'cod',
  codMaxTotalEgp: 'cod',
  freeDeliveryFromEgp: 'delivery',
  fees: 'delivery',
  banners: 'banners',
  pages: 'pages',
};
const FIELDS = Object.keys(SECTION_OF) as (keyof ShopSettingsDraft)[];

/** The section a field error belongs to: `fees.CAI` is Delivery's. */
const sectionOfError = (path: string) => SECTION_OF[path.split('.')[0] as keyof ShopSettingsDraft] as ShopSection | undefined;

/** What the API refuses about one field, by code: the section that holds it. */
const SECTION_OF_REFUSAL: Record<string, ShopSection | undefined> = {
  COD_LIMIT_INVALID: 'cod',
  DELIVERY_FEE_TWICE: 'delivery',
  SHOP_OPENS_PAST: 'orders',
};

/**
 * The shop's settings in the Website CMS (BUSINESS_LOGIC §24): whether it takes
 * orders, InstaPay, cash on delivery, delivery fees and the four pages.
 *
 * The draft is the page's, not this form's (`draft` / `onDraft`): leaving for
 * another tab and coming back finds the edits where they were, a refetch never
 * overwrites them, and a refused save keeps every one of them (CLAUDE.md §0 —
 * the second visit). Only a save that succeeds lets go of the draft.
 *
 * One section shows at a time; a save that is refused opens the section at fault.
 */
export function ShopSettingsForm({
  saved,
  draft,
  onDraft,
  section,
  onSection,
}: {
  /** What the server holds. */
  saved: ShopSettings;
  /** The edits not yet saved, or null when there are none. */
  draft: ShopSettingsDraft | null;
  onDraft: (draft: ShopSettingsDraft | null) => void;
  /** The section asked for; the first when it is not one of ours. */
  section: string | undefined;
  onSection: (section: ShopSection) => void;
}) {
  const t = useTranslations('shopSettings');
  const tb = useTranslations('bannerEditor');
  const [uploading, setUploading] = useState(false);
  const qc = useQueryClient();
  const apiError = useApiError();
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const base = toDraft(saved);
  const form = draft ?? base;
  const dirty = draft !== null && !sameDraft(draft, base);
  const errors = tried ? validateDraft(form) : {};
  const open = sectionOf(SHOP_SECTIONS, section);
  const { body, focusFault } = useFocusFault();
  /** The section the API's last refusal is about. */
  const [refused, setRefused] = useState<ShopSection | null>(null);
  const edit = (next: Partial<ShopSettingsDraft>) => onDraft({ ...form, ...next });
  const err = (key: string) => {
    const e: FieldError | undefined = errors[key];
    return e ? t(`err.${e}`, { max: PAGE_MAX }) : null;
  };

  const save = useMutation({
    mutationFn: async (payload: ShopSettings) =>
      (await api.put('/website/shop-settings', payload)).data.data as ShopSettings,
    onSuccess: (next) => {
      qc.setQueryData(SHOP_SETTINGS_KEY, next);
      onDraft(null);
      setTried(false);
      setRefusal(null);
      setRefused(null);
      toast.success(t('saved'));
    },
    onError: (e) => {
      // The draft stays exactly as typed: nothing is discarded on a refusal.
      const message = apiError(e, t('saveFailed'));
      setRefusal(message);
      const at = SECTION_OF_REFUSAL[apiErrorCode(e) ?? ''];
      if (at) {
        setRefused(at);
        onSection(at);
      }
      toast.error(message);
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (uploading) return;
    setTried(true);
    setRefused(null);
    const found = Object.keys(validateDraft(form));
    if (found.length > 0) {
      setRefusal(t('invalid'));
      // The field may be in a section nobody is looking at.
      const at = sectionAtFault(SHOP_SECTIONS, open, (key) => found.some((path) => sectionOfError(path) === key));
      if (at !== open) onSection(at);
      focusFault();
      return;
    }
    setRefusal(null);
    save.mutate(toPayload(form));
  };

  const text = (key: 'instapayAddress' | 'instapayAccountName' | 'instapayPhone', ph: string, ltr = true) => (
    <CmsField label={t(key)} error={err(key)}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          name={key}
          value={form[key]}
          maxLength={TEXT_MAX[key]}
          dir={ltr ? 'ltr' : 'auto'}
          placeholder={ph}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(e) => edit({ [key]: e.target.value })}
          className={CMS_INPUT}
        />
      )}
    </CmsField>
  );

  const url = (key: 'instapayLink' | 'instapayQrUrl', ph: string) => (
    <CmsField label={t(key)} error={err(key)}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          name={key}
          type="url"
          inputMode="url"
          dir="ltr"
          value={form[key]}
          placeholder={ph}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(e) => edit({ [key]: e.target.value })}
          className={CMS_INPUT}
        />
      )}
    </CmsField>
  );

  const money = (key: 'codMaxTotalEgp' | 'freeDeliveryFromEgp', hint: string, disabled = false) => (
    <CmsField label={t(key === 'codMaxTotalEgp' ? 'codMax' : 'freeFrom')} hint={hint} error={err(key)}>
      {({ id, describedBy, invalid }) => (
        <MoneyInput
          id={id}
          data-field={key}
          value={form[key]}
          disabled={disabled}
          placeholder={t('ph.money')}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(v) => edit({ [key]: v })}
          className={`${CMS_INPUT} disabled:cursor-not-allowed disabled:opacity-60`}
        />
      )}
    </CmsField>
  );

  const qrOk = /^https?:\/\/\S+$/i.test(form.instapayQrUrl.trim());

  const content: Record<ShopSection, { title: string; hint?: string; icon: IconComponent; content: ReactNode }> = {
    orders: {
      title: t('orders'),
      icon: ShoppingBag,
      content: (
        <div className="space-y-4">
          <Checkbox
            name="ordersOpen"
            checked={form.ordersOpen}
            onChange={(e) => edit({ ordersOpen: e.target.checked })}
            label={
              <span>
                <span className="font-semibold">{t('ordersOpen')}</span>
                <span className="block text-xs text-muted-foreground">{t('ordersOpenHint')}</span>
              </span>
            }
          />
          {!form.ordersOpen && (
            <CmsField label={t('opensOn')} hint={t('opensOnHint')}>
              {({ id }) => (
                <DatePicker id={id} value={form.opensOn} min={businessToday()} clearable placeholder={t('ph.opensOn')} onChange={(opensOn) => edit({ opensOn })} />
              )}
            </CmsField>
          )}
        </div>
      ),
    },
    instapay: {
      title: t('instapay'),
      hint: t('instapayHint'),
      icon: Smartphone,
      content: (
        <div className="grid gap-4 md:grid-cols-2">
          {text('instapayAddress', t('ph.instapayAddress'))}
          {text('instapayAccountName', t('ph.instapayAccountName'), false)}
          {text('instapayPhone', t('ph.instapayPhone'))}
          {url('instapayLink', t('ph.url'))}
          <div className={cn('grid gap-4 md:col-span-2 md:items-start', qrOk && 'md:grid-cols-[1fr_auto]')}>
            {url('instapayQrUrl', t('ph.qr'))}
            {qrOk && (
              <figure className="flex flex-col items-center gap-1">
                <img
                  src={form.instapayQrUrl.trim()}
                  alt={t('qrPreview')}
                  className="size-28 rounded-lg border border-border bg-background object-contain p-1"
                />
                <figcaption className="text-xs text-muted-foreground">{t('qrPreview')}</figcaption>
              </figure>
            )}
          </div>
        </div>
      ),
    },
    cod: {
      title: t('cod'),
      icon: Banknote,
      content: (
        <div className="grid gap-4 md:grid-cols-2 md:items-start">
          <Checkbox
            name="codEnabled"
            checked={form.codEnabled}
            onChange={(e) => edit({ codEnabled: e.target.checked })}
            label={<span className="font-semibold">{t('codEnabled')}</span>}
            className="md:mt-7"
          />
          {money('codMaxTotalEgp', t('codMaxHint'), !form.codEnabled)}
        </div>
      ),
    },
    delivery: {
      title: t('delivery'),
      hint: t('feesHint'),
      icon: Truck,
      content: (
        <>
          <div className="max-w-sm">{money('freeDeliveryFromEgp', t('freeFromHint'))}</div>
          <h3 className="text-sm font-bold text-foreground">{t('fees')}</h3>
          <GovernorateFees
            fees={form.fees}
            errors={errors}
            onChange={(row) => edit({ fees: form.fees.map((f) => (f.governorate === row.governorate ? row : f)) })}
            onSetAll={(fee) => onDraft(setAllFees(form, fee))}
            onAllEnabled={(on) => onDraft(setAllEnabled(form, on))}
          />
        </>
      ),
    },
    banners: {
      title: tb('title'),
      hint: tb('hint'),
      icon: ImagePlus,
      content: (
        <BannerEditor rows={form.banners ?? []} onChange={banners => edit({ banners })} invalid={!!errors.banners} onBusy={setUploading} />
      ),
    },
    pages: {
      title: t('pages'),
      hint: t('pagesHint'),
      icon: FileText,
      content: (
        <div className="space-y-6">
          {PAGE_KEYS.map((page) => (
            <div key={page} className="grid gap-4 md:grid-cols-2">
              {(['En', 'Ar'] as const).map((lang) => {
                const key = `${page}${lang}` as keyof ShopSettingsDraft['pages'];
                const value = form.pages[key];
                return (
                  <CmsField
                    key={key}
                    label={t(lang === 'En' ? 'pageEn' : 'pageAr', { page: t(`page.${page}`) })}
                    error={err(`pages.${key}`)}
                    // Digits and a slash have no direction of their own: in Arabic
                    // "177 / 8000" read "8000 / 177" (UI audit 2026-12-17, 23).
                    hint={<LatinText dir="ltr">{t('chars', { count: value.length, max: PAGE_MAX })}</LatinText>}
                  >
                    {({ id, describedBy, invalid }) => (
                      <textarea
                        id={id}
                        name={key}
                        rows={4}
                        dir={lang === 'Ar' ? 'rtl' : 'ltr'}
                        value={value}
                        placeholder={t(`pagePlaceholder${lang}`)}
                        aria-describedby={describedBy}
                        aria-invalid={invalid || undefined}
                        onChange={(e) => edit({ pages: { ...form.pages, [key]: e.target.value } })}
                        className={`${CMS_INPUT} scrollbar-clean field-sizing-content min-h-24 resize-y leading-relaxed`}
                      />
                    )}
                  </CmsField>
                );
              })}
            </div>
          ))}
        </div>
      ),
    },
  };

  return (
    <form inert={uploading || save.isPending} noValidate onSubmit={submit} data-testid="shop-settings-form">
      <CmsSections
        label={t('sections')}
        open={open}
        onOpen={onSection}
        body={body}
        sections={SHOP_SECTIONS.map((key) => ({
          key,
          ...content[key],
          edited: draft !== null && FIELDS.some((f) => SECTION_OF[f] === key && JSON.stringify(draft[f]) !== JSON.stringify(base[f])),
          error: refused === key || Object.keys(errors).some((path) => sectionOfError(path) === key),
        }))}
        footer={
          <CmsSaveBar
            refusal={refusal}
            refusalTestId="shop-settings-error"
            edited={dirty}
            disabled={!dirty || uploading || save.isPending}
            pending={save.isPending}
            save={t('save')}
            saving={t('saving')}
          >
            {dirty && (
              <button
                type="button"
                disabled={uploading || save.isPending}
                onClick={() => {
                  onDraft(null);
                  setTried(false);
                  setRefusal(null);
                  setRefused(null);
                }}
                className="min-h-11 cursor-pointer rounded-lg px-4 text-sm text-muted-foreground hover:bg-muted disabled:cursor-not-allowed sm:min-h-10"
              >
                {t('discard')}
              </button>
            )}
          </CmsSaveBar>
        }
      />
    </form>
  );
}
