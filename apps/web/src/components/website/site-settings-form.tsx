'use client';

import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/components/ui/toast';
import { Check, Loader2 } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { CMS_INPUT, CmsField } from './cms-field';

export interface SiteSettings {
  id: string;
  brandNameEn: string;
  brandNameAr: string;
  taglineEn: string;
  taglineAr: string;
  heroTitleEn: string;
  heroTitleAr: string;
  heroSubtitleEn: string;
  heroSubtitleAr: string;
  heroImageUrl: string | null;
  whatsappNumber: string;
  phoneNumber: string;
  contactEmail: string;
  facebookUrl: string;
  instagramUrl: string;
  tiktokUrl: string;
  youtubeUrl: string;
  addressEn: string;
  addressAr: string;
  /** B2B: wholesale prices on the old showcase. Hidden from the UI (§24); sent back unchanged. */
  showPricesGlobally: boolean;
  maintenanceMode: boolean;
}

export const SITE_SETTINGS_KEY = ['website', 'settings'] as const;

type TextKey = Exclude<keyof SiteSettings, 'id' | 'heroImageUrl' | 'showPricesGlobally' | 'maintenanceMode'>;

export const SITE_FIELDS: { key: TextKey; label: string; required?: boolean; long?: boolean; dir?: 'rtl' | 'ltr' }[][] = [
  [
    { key: 'brandNameEn', label: 'brandEn', required: true, dir: 'ltr' },
    { key: 'taglineEn', label: 'taglineEn', dir: 'ltr' },
    { key: 'heroTitleEn', label: 'heroTitleEn', required: true, dir: 'ltr' },
    { key: 'heroSubtitleEn', label: 'heroSubtitleEn', long: true, dir: 'ltr' },
    { key: 'addressEn', label: 'addressEn', dir: 'ltr' },
    { key: 'facebookUrl', label: 'facebook', dir: 'ltr' },
    { key: 'instagramUrl', label: 'instagram', dir: 'ltr' },
    { key: 'tiktokUrl', label: 'tiktok', dir: 'ltr' },
    { key: 'youtubeUrl', label: 'youtube', dir: 'ltr' },
  ],
  [
    { key: 'brandNameAr', label: 'brandAr', required: true, dir: 'rtl' },
    { key: 'taglineAr', label: 'taglineAr', dir: 'rtl' },
    { key: 'heroTitleAr', label: 'heroTitleAr', required: true, dir: 'rtl' },
    { key: 'heroSubtitleAr', label: 'heroSubtitleAr', long: true, dir: 'rtl' },
    { key: 'addressAr', label: 'addressAr', dir: 'rtl' },
    { key: 'whatsappNumber', label: 'whatsapp', required: true, dir: 'ltr' },
    { key: 'phoneNumber', label: 'phone', dir: 'ltr' },
    { key: 'contactEmail', label: 'email', dir: 'ltr' },
  ],
];

/** Placeholder key under `website.ph` for each field. */
const PH: Record<TextKey, string> = {
  brandNameEn: 'brandEn',
  brandNameAr: 'brandAr',
  taglineEn: 'taglineEn',
  taglineAr: 'taglineAr',
  heroTitleEn: 'heroTitleEn',
  heroTitleAr: 'heroTitleAr',
  heroSubtitleEn: 'heroSubtitleEn',
  heroSubtitleAr: 'heroSubtitleAr',
  addressEn: 'addressEn',
  addressAr: 'addressAr',
  whatsappNumber: 'whatsapp',
  phoneNumber: 'phone',
  contactEmail: 'email',
  facebookUrl: 'facebook',
  instagramUrl: 'instagram',
  tiktokUrl: 'tiktok',
  youtubeUrl: 'youtube',
};

/**
 * The brand, hero and contact settings the site already had. The draft lives in
 * the page, so a tab switch or a refetch never loses an edit.
 */
export function SiteSettingsForm({
  saved,
  draft,
  onDraft,
}: {
  saved: SiteSettings;
  draft: SiteSettings | null;
  onDraft: (d: SiteSettings | null) => void;
}) {
  const t = useTranslations('website');
  const qc = useQueryClient();
  const apiError = useApiError();
  const form = draft ?? saved;

  const save = useMutation({
    mutationFn: async (payload: SiteSettings) => (await api.put('/website/settings', payload)).data.data as SiteSettings,
    onSuccess: (next) => {
      qc.setQueryData(SITE_SETTINGS_KEY, next);
      onDraft(null);
      void qc.invalidateQueries({ queryKey: ['website', 'products'] });
      toast.success(t('site.saved'));
    },
    onError: (err) => toast.error(apiError(err, t('site.saveFailed'))),
  });

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate(form);
      }}
      className="grid gap-6 rounded-[10px] border border-border bg-card p-4 sm:p-6 md:grid-cols-2"
    >
      {SITE_FIELDS.map((column, i) => (
        <div key={i} className="space-y-4">
          <h2 className="apex-heading text-lg font-bold text-foreground">{t(i === 0 ? 'site.english' : 'site.arabic')}</h2>
          {column.map((f) => (
            <CmsField key={f.key} label={t(`site.${f.label}`)} required={f.required}>
              {({ id }) =>
                f.long ? (
                  <textarea
                    id={id}
                    rows={3}
                    dir={f.dir}
                    value={form[f.key]}
                    placeholder={t(`ph.${PH[f.key]}`)}
                    onChange={(e) => onDraft({ ...form, [f.key]: e.target.value })}
                    className={`${CMS_INPUT} resize-y leading-relaxed`}
                  />
                ) : (
                  <input
                    id={id}
                    required={f.required}
                    dir={f.dir}
                    value={form[f.key]}
                    placeholder={t(`ph.${PH[f.key]}`)}
                    onChange={(e) => onDraft({ ...form, [f.key]: e.target.value })}
                    className={CMS_INPUT}
                  />
                )
              }
            </CmsField>
          ))}
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4 md:col-span-2">
        <Checkbox
          className="font-semibold"
          checked={form.maintenanceMode}
          onChange={(e) => onDraft({ ...form, maintenanceMode: e.target.checked })}
          label={t('site.maintenance')}
        />
        <button
          type="submit"
          disabled={save.isPending || draft === null}
          className="main-button inline-flex cursor-pointer justify-center items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          {save.isPending ? t('site.saving') : t('site.save')}
        </button>
      </div>
    </form>
  );
}
