'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/components/ui/toast';
import { Megaphone, Phone, Power, Tag, type IconComponent } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { CMS_INPUT, CmsField } from './cms-field';
import { CmsSaveBar, CmsSections, sectionAtFault, sectionOf, useFocusFault } from './cms-sections';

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

interface SiteField {
  key: TextKey;
  label: string;
  required?: boolean;
  long?: boolean;
  dir: 'rtl' | 'ltr';
}

export const SITE_SECTIONS = ['brand', 'hero', 'contact', 'maintenance'] as const;
export type SiteSection = (typeof SITE_SECTIONS)[number];

/** The fields of each section, two to a row: English beside its Arabic. Maintenance is one tick and has none. */
export const SITE_FIELDS: Record<SiteSection, SiteField[]> = {
  brand: [
    { key: 'brandNameEn', label: 'brandEn', required: true, dir: 'ltr' },
    { key: 'brandNameAr', label: 'brandAr', required: true, dir: 'rtl' },
    { key: 'taglineEn', label: 'taglineEn', dir: 'ltr' },
    { key: 'taglineAr', label: 'taglineAr', dir: 'rtl' },
  ],
  hero: [
    { key: 'heroTitleEn', label: 'heroTitleEn', required: true, dir: 'ltr' },
    { key: 'heroTitleAr', label: 'heroTitleAr', required: true, dir: 'rtl' },
    { key: 'heroSubtitleEn', label: 'heroSubtitleEn', long: true, dir: 'ltr' },
    { key: 'heroSubtitleAr', label: 'heroSubtitleAr', long: true, dir: 'rtl' },
  ],
  contact: [
    { key: 'whatsappNumber', label: 'whatsapp', required: true, dir: 'ltr' },
    { key: 'phoneNumber', label: 'phone', dir: 'ltr' },
    { key: 'addressEn', label: 'addressEn', dir: 'ltr' },
    { key: 'addressAr', label: 'addressAr', dir: 'rtl' },
    { key: 'contactEmail', label: 'email', dir: 'ltr' },
    { key: 'facebookUrl', label: 'facebook', dir: 'ltr' },
    { key: 'instagramUrl', label: 'instagram', dir: 'ltr' },
    { key: 'tiktokUrl', label: 'tiktok', dir: 'ltr' },
    { key: 'youtubeUrl', label: 'youtube', dir: 'ltr' },
  ],
  maintenance: [],
};

const ICONS: Record<SiteSection, IconComponent> = { brand: Tag, hero: Megaphone, contact: Phone, maintenance: Power };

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
 *
 * One section shows at a time, so the form checks its required fields itself:
 * the browser cannot put its message on a hidden field, and would refuse the
 * save without a word.
 */
export function SiteSettingsForm({
  saved,
  draft,
  onDraft,
  section,
  onSection,
}: {
  saved: SiteSettings;
  draft: SiteSettings | null;
  onDraft: (d: SiteSettings | null) => void;
  /** The section asked for; the first when it is not one of ours. */
  section: string | undefined;
  onSection: (section: SiteSection) => void;
}) {
  const t = useTranslations('website');
  const tc = useTranslations('common');
  const tv = useTranslations('validation');
  const qc = useQueryClient();
  const apiError = useApiError();
  const [tried, setTried] = useState(false);
  const { body, focusFault } = useFocusFault();
  const form = draft ?? saved;
  const open = sectionOf(SITE_SECTIONS, section);

  const save = useMutation({
    mutationFn: async (payload: SiteSettings) => (await api.put('/website/settings', payload)).data.data as SiteSettings,
    onSuccess: (next) => {
      qc.setQueryData(SITE_SETTINGS_KEY, next);
      onDraft(null);
      setTried(false);
      void qc.invalidateQueries({ queryKey: ['website', 'products'] });
      toast.success(t('site.saved'));
    },
    onError: (err) => toast.error(apiError(err, t('site.saveFailed'))),
  });

  /** Empty is missing, as the browser's own `required` counts it. */
  const missing = (f: SiteField) => Boolean(f.required) && !form[f.key];
  const faulty = (key: SiteSection) => SITE_FIELDS[key].some(missing);
  const edited = (key: SiteSection) =>
    draft !== null &&
    (key === 'maintenance'
      ? draft.maintenanceMode !== saved.maintenanceMode
      : SITE_FIELDS[key].some((f) => draft[f.key] !== saved[f.key]));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!SITE_SECTIONS.some(faulty)) {
      save.mutate(form);
      return;
    }
    setTried(true);
    const at = sectionAtFault(SITE_SECTIONS, open, faulty);
    if (at !== open) onSection(at);
    focusFault();
  };

  return (
    <form noValidate onSubmit={submit} data-testid="site-settings-form">
      <CmsSections
        label={t('sections.site')}
        open={open}
        onOpen={onSection}
        body={body}
        sections={SITE_SECTIONS.map((key) => ({
          key,
          title: t(`sections.${key}`),
          icon: ICONS[key],
          edited: edited(key),
          error: tried && faulty(key),
          content:
            key === 'maintenance' ? (
              <Checkbox
                className="font-semibold"
                checked={form.maintenanceMode}
                onChange={(e) => onDraft({ ...form, maintenanceMode: e.target.checked })}
                label={t('site.maintenance')}
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {SITE_FIELDS[key].map((f) => (
                  <CmsField
                    key={f.key}
                    label={t(`site.${f.label}`)}
                    required={f.required}
                    error={tried && missing(f) ? tc('required') : null}
                  >
                    {({ id, describedBy, invalid }) => {
                      const field = {
                        id,
                        dir: f.dir,
                        required: f.required,
                        value: form[f.key],
                        'aria-describedby': describedBy,
                        'aria-invalid': invalid || undefined,
                      };
                      return f.long ? (
                        <textarea
                          {...field}
                          placeholder={t(`ph.${PH[f.key]}`)}
                          rows={3}
                          onChange={(e) => onDraft({ ...form, [f.key]: e.target.value })}
                          className={`${CMS_INPUT} resize-y leading-relaxed`}
                        />
                      ) : (
                        <input
                          {...field}
                          placeholder={t(`ph.${PH[f.key]}`)}
                          onChange={(e) => onDraft({ ...form, [f.key]: e.target.value })}
                          className={CMS_INPUT}
                        />
                      );
                    }}
                  </CmsField>
                ))}
              </div>
            ),
        }))}
        footer={
          <CmsSaveBar
            refusal={tried && SITE_SECTIONS.some(faulty) ? tv('required') : null}
            refusalTestId="site-settings-error"
            edited={SITE_SECTIONS.some(edited)}
            disabled={save.isPending || draft === null}
            pending={save.isPending}
            save={t('site.save')}
            saving={t('site.saving')}
          />
        }
      />
    </form>
  );
}
