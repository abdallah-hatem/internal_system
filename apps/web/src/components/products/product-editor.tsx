'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ProductContent, ShopProductDraft } from '@/shared-contract/shop';
import { ListingReadiness, type ListingField } from './listing-readiness';
import { ProductFields } from '../entities/entity-forms';
import type { ListPrice } from '@/lib/list-price';
import { ChevronDown, ChevronUp, Plus, Trash2 } from '../ui/icons';
import { StorePreview } from './store-preview';
import { ProductPhotos, useProductPhotos } from './product-photos';

type RecordData = {
  sku: string;
  b2cPrice: ListPrice | null;
  id: string;
  slug?: string | null;
  websiteBadgeEn?: string | null;
  websiteOldPrice?: string | null;
  websiteBadgeAr?: string | null;
  websiteGalleryUrls?: unknown;
  category?: ShopProductDraft['category'];
  content?: ProductContent | null;
  name: string;
  nameAr?: string | null;
  description?: string;
  descriptionAr?: string | null;
};
type Row = ProductContent['specs'][number];

const empty: ProductContent = {
  full: '',
  fullAr: '',
  features: [],
  featuresAr: [],
  fit: '',
  fitAr: '',
  box: '',
  boxAr: '',
  specs: [],
};

function suggestions(category: string): string[][] {
  if (/headset|intercom|bluetooth/i.test(category))
    return [
      ['Bluetooth', 'بلوتوث'],
      ['Range', 'المدى'],
      ['Riders', 'عدد الركاب'],
      ['Speaker size', 'قطر السماعة'],
      ['Battery life', 'مدة التشغيل'],
    ];
  if (/bag/i.test(category))
    return [
      ['Capacity', 'السعة'],
      ['Material', 'الخامة'],
      ['Dimensions', 'الأبعاد'],
      ['Mounting', 'طريقة التثبيت'],
    ];
  if (/phone|mount|holder/i.test(category))
    return [
      ['Phone width', 'عرض الهاتف'],
      ['Handlebar diameter', 'قطر المقود'],
      ['Mounting', 'طريقة التثبيت'],
    ];
  if (/screw|bolt|fastener/i.test(category))
    return [
      ['Piece count', 'عدد القطع'],
      ['Thread size', 'مقاس السن'],
      ['Finish', 'التشطيب'],
    ];
  return [
    ['Dimensions', 'الأبعاد'],
    ['Material', 'الخامة'],
    ['Weight', 'الوزن'],
  ];
}

const control =
  'mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal focus:outline-primary';
const action =
  'inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card px-3 py-2 text-xs font-bold hover:bg-muted disabled:opacity-40';
const sections = ['content', 'specs', 'fit', 'gallery'] as const;
const lines = (values: string[]) => values.map((v) => v.trim()).filter(Boolean);

export function ProductEditor({ record, preview = false, prices }: {
  record?: RecordData;
  preview?: boolean;
  /** The store's prices as typed above the form, for the preview; left out, the saved ones. */
  prices?: { price: string; old: string };
}) {
  const t = useTranslations('productEditor');
  const locale = useLocale();
  const [ar, setAr] = useState(locale === 'ar');
  const [tab, setTab] = useState<(typeof sections)[number]>('content');
  const [category, setCategory] = useState(record?.category ?? null);
  const [basic, setBasic] = useState<Partial<RecordData>>(record ?? {});
  const [draft, setDraft] = useState(record?.content ?? empty);
  const { data: photos = [] } = useProductPhotos(record?.id);
  const main = photos.find((p) => p.isPrimary) ?? photos[0];
  const formPanel = useRef<HTMLDivElement>(null);
  const gallery = main ? [main, ...photos.filter((p) => p.id !== main.id)] : [];
  const content = { ...draft, features: lines(draft.features), featuresAr: lines(draft.featuresAr) };
  const { specs } = content;
  const setRows = (rows: Row[]) => setDraft({ ...draft, specs: rows });
  const add = (label = '', labelAr = '') => setRows([...specs, { label, labelAr, value: '', valueAr: '' }]);
  const move = (i: number, offset: number) => {
    const rows = [...specs];
    rows.splice(i + offset, 0, ...rows.splice(i, 1));
    setRows(rows);
  };
  const key = (s: string) => s.trim().toLowerCase();
  const labels = specs.map((row) => key(row.label));
  const invalid = specs.map((r, i) => !key(r.label) || !r.value.trim() || labels.indexOf(labels[i]) !== i);
  const external = Array.isArray(record?.websiteGalleryUrls)
    ? record.websiteGalleryUrls.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : [];
  const media = process.env.NEXT_PUBLIC_MEDIA_URL;
  const images = gallery.map((photo) => {
    const file = photo.derivatives.find((d) => d.variant === 'CARD')?.objectKey ?? photo.objectKey;
    return media
      ? `${media}/${file}`
      : `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1'}/portal/images/${file}`;
  });
  const price = Number(prices ? prices.price : record?.b2cPrice?.amount);
  const oldPrice = Number(prices ? prices.old : record?.websiteOldPrice);
  const product: ShopProductDraft = {
    id: record?.id ?? '',
    slug: record?.slug ?? '',
    sku: record?.sku ?? '',
    name: basic.name || t('new'),
    nameAr: basic.nameAr ?? null,
    description: basic.description ?? null,
    descriptionAr: basic.descriptionAr ?? null,
    content,
    category,
    oldPriceEgp: oldPrice > 0 ? oldPrice.toFixed(2) : null,
    badgeEn: record?.websiteBadgeEn ?? null,
    badgeAr: record?.websiteBadgeAr ?? null,
    images: [...images, ...external].slice(0, 4),
    priceEgp: price > 0 ? price.toFixed(2) : undefined,
  };
  const validFeatures = (v: string[]) =>
    v.length > 0 && v.length <= 12 && v.every((line) => line.length <= 240);
  const checks = {
    names: !!(basic.name?.trim() && basic.nameAr?.trim()),
    summaries: !!(basic.description?.trim() && basic.descriptionAr?.trim()),
    full: !!(draft.full.trim() && draft.fullAr.trim()),
    features: validFeatures(content.features) && validFeatures(content.featuresAr),
    specs:
      specs.length > 0 &&
      !invalid.some(Boolean) &&
      specs.every((s) => !!(s.labelAr.trim() && s.valueAr.trim())),
    compatibility: !!(draft.fit.trim() && draft.fitAr.trim()),
    box: !!(draft.box.trim() && draft.boxAr.trim()),
    photo: !!product.images.length,
  };

  function goToField(id: ListingField) {
    const section =
      id === 'photo'
        ? 'gallery'
        : id === 'specs'
          ? 'specs'
          : id === 'compatibility' || id === 'box'
            ? 'fit'
            : 'content';
    setTab(section);
    const prop = id === 'compatibility' ? 'fit' : id;
    let selector = '';
    if (prop === 'names')
      selector = basic.name?.trim() && !basic.nameAr?.trim() ? '[name=nameAr]' : '[name=name]';
    if (prop === 'summaries')
      selector =
        basic.description?.trim() && !basic.descriptionAr?.trim()
          ? '[name=descriptionAr]'
          : '[name=description]';
    if (prop === 'features' || prop === 'full' || prop === 'fit' || prop === 'box') {
      const en = prop === 'features' ? validFeatures(content.features) : !!draft[prop].trim();
      const arabic = checks[id] ? ar : en;
      setAr(arabic);
      selector = `[data-field="${prop}${arabic ? 'Ar' : ''}"]`;
    }
    requestAnimationFrame(() => {
      const target = selector ? formPanel.current?.querySelector<HTMLElement>(selector) : formPanel.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: selector ? 'center' : 'start' });
    });
  }

  function field(id: 'full' | 'features' | 'fit' | 'box', max?: number, arabic = ar) {
    const prop = arabic ? (`${id}Ar` as const) : id;
    const value = draft[prop];
    const items = Array.isArray(value) ? lines(value) : [];
    const error = items.length > 12 || items.some((line) => line.length > 240);
    return (
      <label className="block text-sm font-semibold">
        {t(id === 'fit' ? 'compatibility' : id)}
        <textarea
          data-field={prop}
          placeholder={t(`ph.${id}`)}
          dir={arabic ? 'rtl' : 'ltr'}
          className={control}
          rows={id === 'full' ? 5 : 4}
          maxLength={max}
          value={Array.isArray(value) ? value.join('\n') : value}
          ref={(el) => {
            el?.setCustomValidity(error ? t('hint') : '');
          }}
          onChange={(e) =>
            setDraft({ ...draft, [prop]: id === 'features' ? e.target.value.split('\n') : e.target.value })
          }
        />
        {id === 'features' && (
          <span className={error ? 'text-destructive' : 'text-xs font-normal text-muted-foreground'}>
            {t('hint')}
          </span>
        )}
      </label>
    );
  }

  return (
    <div className={preview ? '' : 'grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]'}>
      <input type="hidden" name="content" value={JSON.stringify(content)} />
      <div
        hidden={preview}
        ref={formPanel}
        tabIndex={-1}
        className="min-w-0 scroll-mt-4 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6"
      >
        <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
          {sections.map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className="grow rounded-lg px-2 py-2 text-sm font-bold text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {t(id)}
            </button>
          ))}
        </div>
        <div hidden={tab !== 'content'} onInvalidCapture={() => setTab('content')}>
          <div
            className="grid gap-4 sm:grid-cols-2 sm:[&>:nth-child(3)]:col-span-2"
            onInput={(event) => {
              const input = event.target;
              if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
                if (['name', 'nameAr', 'description', 'descriptionAr'].includes(input.name)) {
                  setBasic({ ...basic, [input.name]: input.value });
                }
              }
            }}
          >
            <ProductFields record={record} onCategory={setCategory} />
          </div>
        </div>
        {tab !== 'gallery' && (
          <div className="flex items-center gap-2">
            {['English', 'العربية'].map((label, i) => (
              <button
                type="button"
                className={action + ' aria-pressed:border-primary aria-pressed:text-primary'}
                key={label}
                aria-pressed={ar === !!i}
                onClick={() => setAr(!!i)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {[false, true].map((language) => {
          return (
            <div
              key={String(language)}
              hidden={tab !== 'content' || language !== ar}
              className="space-y-4"
              onInvalidCapture={() => {
                setTab('content');
                setAr(language);
              }}
            >
              {field('full', 5000, language)}
              {field('features', undefined, language)}
            </div>
          );
        })}
        <div hidden={tab !== 'fit'} className="space-y-4">
          {field('fit', 2000)}
          {field('box', 1500)}
        </div>
        <div hidden={tab !== 'specs'} className="space-y-3" onInvalidCapture={() => setTab('specs')}>
          <p className="text-sm text-muted-foreground">{t('order')}</p>
          <div className="flex flex-wrap gap-2">
            {suggestions(category?.name ?? '')
              .filter(([en]) => !labels.includes(key(en)))
              .map(([en, arabic]) => (
                <button
                  key={en}
                  className={action}
                  type="button"
                  disabled={specs.length >= 32}
                  onClick={() => add(en, arabic)}
                >
                  <Plus className="size-3" />
                  {ar ? arabic : en}
                </button>
              ))}
          </div>
          {specs.map((row, i) => (
            <div key={i} className="rounded-xl border border-border p-3">
              <div className="mb-2 flex items-center gap-1">
                <span className="me-auto text-xs font-bold text-muted-foreground">#{i + 1}</span>
                <button
                  type="button"
                  className={action}
                  aria-label={t('up')}
                  disabled={!i}
                  onClick={() => move(i, -1)}
                >
                  <ChevronUp className="size-4" />
                </button>
                <button
                  type="button"
                  className={action}
                  aria-label={t('down')}
                  disabled={i === specs.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ChevronDown className="size-4" />
                </button>
                <button
                  type="button"
                  className={action}
                  aria-label={t('remove')}
                  onClick={() => setRows(specs.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['label', 'value', 'labelAr', 'valueAr'] as const).map((k) => (
                  <label key={k} className="text-xs font-semibold">
                    {t(k)}
                    <input
                      className={control}
                      placeholder={t(`ph.${k}`)}
                      value={row[k]}
                      dir={k.endsWith('Ar') ? 'rtl' : 'ltr'}
                      required={!k.endsWith('Ar')}
                      maxLength={k.startsWith('label') ? 64 : 160}
                      ref={(el) => {
                        el?.setCustomValidity(k === 'label' && invalid[i] ? t('invalid') : '');
                      }}
                      onChange={(e) =>
                        setRows(specs.map((r, j) => (i === j ? { ...r, [k]: e.target.value } : r)))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
          {invalid.some(Boolean) && <p className="text-xs text-destructive">{t('invalid')}</p>}
          <button className={action} type="button" disabled={specs.length >= 32} onClick={() => add()}>
            <Plus className="size-4" />
            {t('add')}
          </button>
        </div>
        {tab === 'gallery' && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t(record ? 'instant' : 'first')}</p>
            {record && <ProductPhotos productId={record.id} galleryUrls={record.websiteGalleryUrls} />}
          </div>
        )}
      </div>
      <aside
        className={preview ? 'min-w-0' : 'order-first min-w-0 space-y-4 lg:order-last lg:sticky lg:top-4'}
      >
        <div hidden={preview}>
          <ListingReadiness checks={checks} onSelect={goToField} />
        </div>
        {/* Gallery writes are immediate. Reload the store's ordered image URLs after a photo change. */}
        <StorePreview
          key={JSON.stringify([ar, product.images])}
          product={product}
          ar={ar}
          expanded={preview}
        />
      </aside>
    </div>
  );
}
