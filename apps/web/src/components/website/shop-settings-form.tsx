'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ShopSettings } from '@/shared-contract/shop';
import { Checkbox } from '@/components/ui/checkbox';
import { LatinText } from '@/components/ui/latin-text';
import { MoneyInput } from '@/components/ui/money-input';
import { toast } from '@/components/ui/toast';
import { Check, Loader2 } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useApiError } from '@/lib/api-error';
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
import { BannerEditor } from './banner-editor';
import { GovernorateFees } from './governorate-fees';

export const SHOP_SETTINGS_KEY = ['website', 'shop-settings'] as const;

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-[10px] border border-border bg-card p-4 sm:p-6">
      <div>
        <h2 className="apex-heading text-lg font-bold text-foreground">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * The shop's settings in the Website CMS (BUSINESS_LOGIC §24): whether it takes
 * orders, InstaPay, cash on delivery, delivery fees and the four pages.
 *
 * The draft is the page's, not this form's (`draft` / `onDraft`): leaving for
 * another tab and coming back finds the edits where they were, a refetch never
 * overwrites them, and a refused save keeps every one of them (CLAUDE.md §0 —
 * the second visit). Only a save that succeeds lets go of the draft.
 */
export function ShopSettingsForm({
  saved,
  draft,
  onDraft,
}: {
  /** What the server holds. */
  saved: ShopSettings;
  /** The edits not yet saved, or null when there are none. */
  draft: ShopSettingsDraft | null;
  onDraft: (draft: ShopSettingsDraft | null) => void;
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
      toast.success(t('saved'));
    },
    onError: (e) => {
      // The draft stays exactly as typed: nothing is discarded on a refusal.
      const message = apiError(e, t('saveFailed'));
      setRefusal(message);
      toast.error(message);
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (uploading) return;
    setTried(true);
    if (Object.keys(validateDraft(form)).length > 0) {
      setRefusal(t('invalid'));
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

  return (
    <form inert={uploading || save.isPending} noValidate onSubmit={submit} data-testid="shop-settings-form" className="space-y-6 pb-24">
      <Panel title={tb('title')} hint={tb('hint')}>
        <BannerEditor rows={form.banners ?? []} onChange={banners => edit({ banners })} invalid={!!errors.banners} onBusy={setUploading} />
      </Panel>
      <Panel title={t('orders')}>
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
      </Panel>

      <Panel title={t('instapay')} hint={t('instapayHint')}>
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
      </Panel>

      <Panel title={t('cod')}>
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
      </Panel>

      <Panel title={t('delivery')} hint={t('feesHint')}>
        <div className="max-w-sm">{money('freeDeliveryFromEgp', t('freeFromHint'))}</div>
        <h3 className="text-sm font-bold text-foreground">{t('fees')}</h3>
        <GovernorateFees
          fees={form.fees}
          errors={errors}
          onChange={(row) => edit({ fees: form.fees.map((f) => (f.governorate === row.governorate ? row : f)) })}
          onSetAll={(fee) => onDraft(setAllFees(form, fee))}
          onAllEnabled={(on) => onDraft(setAllEnabled(form, on))}
        />
      </Panel>

      <Panel title={t('pages')} hint={t('pagesHint')}>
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
      </Panel>

      {/* Pinned while the long form scrolls: Save is never only at the end. */}
      <div className="sticky bottom-0 max-md:bottom-[calc(5.25rem+var(--phone-bar-inset))] z-10 -mx-1 flex flex-wrap items-center justify-end gap-3 rounded-[10px] border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur">
        {refusal && (
          <p role="alert" data-testid="shop-settings-error" className="me-auto text-sm font-medium text-destructive">
            {refusal}
          </p>
        )}
        {dirty && !refusal && <span className="me-auto text-sm text-warning">{t('unsaved')}</span>}
        {dirty && (
          <button
            type="button"
            disabled={uploading || save.isPending}
            onClick={() => {
              onDraft(null);
              setTried(false);
              setRefusal(null);
            }}
            className="min-h-11 cursor-pointer rounded-lg px-4 text-sm text-muted-foreground hover:bg-muted disabled:cursor-not-allowed sm:min-h-10"
          >
            {t('discard')}
          </button>
        )}
        <button
          type="submit"
          disabled={!dirty || uploading || save.isPending}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
        >
          {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          {save.isPending ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}
