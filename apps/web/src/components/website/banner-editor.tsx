'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { api } from '@/lib/api';
import Image from 'next/image';
import { ImageUpload } from '@/components/ui/image-upload';
import { Select } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import type { ShopBanner } from '@/shared-contract/shop';
import { CMS_INPUT, CmsField } from './cms-field';

type Target = { id: string; kind: ShopBanner['kind']; name: string; nameAr: string | null; listed: boolean };
const action = 'rounded-lg px-3 min-h-10 text-sm font-semibold bg-muted hover:bg-muted/70 disabled:opacity-40';
/** The name of what the banner opens: what it says when no title is typed. */
function titlePlaceholder(key: 'titleEn' | 'titleAr', target?: { name: string; nameAr?: string | null }) {
  return (key === 'titleAr' && target?.nameAr) || target?.name;
}

export function BannerEditor({
  rows,
  onChange,
  invalid,
  onBusy,
}: {
  rows: ShopBanner[];
  onChange: (next: ShopBanner[]) => void;
  invalid: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const t = useTranslations('bannerEditor');
  const ar = useLocale() === 'ar';
  const [upload, setUpload] = useState('');
  const [error, setError] = useState('');
  const targets = useQuery({
    queryKey: ['website', 'banner-targets'],
    queryFn: async () => (await api.get('/website/banner-targets')).data.data as Target[],
    enabled: rows.length > 0,
  });

  function patch(id: string, change: Partial<ShopBanner>) {
    onChange(rows.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }
  function move(from: number, to: number) {
    const next = [...rows];
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
  }
  async function send(id: string, file: File) {
    setError('');
    if (file.size > 8 * 1024 * 1024) {
      setError(t('failed'));
      return;
    }
    setUpload(id);
    onBusy(true);
    try {
      const data = new FormData();
      data.append('file', file);
      const res = await api.post('/website/banner-images', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      patch(id, { imageId: res.data.data.imageId });
    } catch {
      setError(t('failed'));
    } finally {
      setUpload('');
      onBusy(false);
    }
  }

  return (
    <fieldset className="min-w-0 space-y-4" disabled={!!upload}>
      {targets.isError && (
        <button type="button" className={action} onClick={() => void targets.refetch()}>
          {t('retry')}
        </button>
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {rows.map((row, i) => {
          const target = targets.data?.find((x) => x.id === row.targetId && x.kind === row.kind);
          const title = (ar ? row.titleAr : row.titleEn) || (ar && target?.nameAr) || target?.name;
          return (
            <section key={row.id} className="min-w-0 space-y-3 rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Checkbox
                  checked={row.visible}
                  label={t('visible')}
                  onChange={(e) => patch(row.id, { visible: e.target.checked })}
                />
                <div className="flex gap-1">
                  <button
                    type="button"
                    className={action}
                    aria-label={t('up')}
                    disabled={!i}
                    onClick={() => move(i, i - 1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={action}
                    aria-label={t('down')}
                    disabled={i === rows.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={action + ' text-destructive'}
                    onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
                  >
                    {t('remove')}
                  </button>
                </div>
              </div>
              <div
                className={
                  'relative isolate flex aspect-[2.1] items-center overflow-hidden rounded-lg p-5 text-banner-copy ' +
                  (row.tone === 'red' ? 'bg-banner-red' : 'bg-banner-dark')
                }
              >
                {row.imageId && (
                  <Image unoptimized width={1200} height={600}
                    className="absolute inset-y-0 end-0 -z-10 h-full w-[71%] object-cover"
                    style={{
                      maskImage: 'linear-gradient(to ' + (ar ? 'left' : 'right') + ', transparent, black 55%)',
                      mixBlendMode: row.tone === 'red' ? 'luminosity' : 'normal',
                    }}
                    alt=""
                    src={process.env.NEXT_PUBLIC_MEDIA_URL
                      ? process.env.NEXT_PUBLIC_MEDIA_URL + '/banners/' + row.imageId + '.webp'
                      : api.defaults.baseURL + '/public/shop/banners/' + row.imageId}
                  />
                )}
                <div className="max-w-[70%]">
                  <div className="text-xs font-semibold">{t(row.kind)}</div>
                  <bdi className="mt-1 block text-xl font-black uppercase italic [overflow-wrap:anywhere] sm:text-3xl">
                    {title || t('destination')}
                  </bdi>
                </div>
              </div>
              <ImageUpload
                label={upload === row.id ? t('uploading') : row.imageId ? t('replace') : t('image')}
                onFile={(file) => void send(row.id, file)}
              />
              <div className="flex flex-wrap gap-2">
                {(['product', 'category'] as const).map((kind) => (
                  <button
                    type="button"
                    className={action + ' aria-pressed:bg-primary aria-pressed:text-primary-foreground'}
                    key={kind}
                    aria-pressed={kind === row.kind}
                    onClick={() => {
                      if (row.kind !== kind) patch(row.id, { kind, targetId: '' });
                    }}
                  >
                    {t(kind)}
                  </button>
                ))}
              </div>
              {targets.isLoading ? (
                <Skeleton className="h-10 w-full" />
              ) : (
                <CmsField label={t('destination')} required>
                  {({ id }) => (
                    <Select
                      kind="banner"
                      id={id}
                      value={row.targetId}
                      onChange={(targetId) => patch(row.id, { targetId })}
                      placeholder={t('choose')}
                      options={(targets.data ?? [])
                        .filter((x) => x.kind === row.kind)
                        .map((x) => ({
                          value: x.id,
                          label: ar && x.nameAr ? x.nameAr : x.name,
                          keywords: x.name + ' ' + (x.nameAr ?? ''),
                        }))}
                    />
                  )}
                </CmsField>
              )}
              {targets.data && row.targetId && !target && <p className="text-sm text-warning">{t('hidden')}</p>}
              {target?.listed === false && <p className="text-sm text-muted-foreground">{t('opensAll')}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                {(['titleEn', 'titleAr'] as const).map((key) => (
                  <CmsField key={key} label={t(key)}>
                    {({ id }) => (
                      <input
                        id={id}
                        className={CMS_INPUT}
                        dir={key === 'titleEn' ? 'ltr' : 'rtl'}
                        maxLength={36}
                        placeholder={titlePlaceholder(key, target)}
                        value={row[key]}
                        onChange={(e) => patch(row.id, { [key]: e.target.value })}
                      />
                    )}
                  </CmsField>
                ))}
              </div>
              <Checkbox
                label={t('red')}
                checked={row.tone === 'red'}
                onChange={(e) => patch(row.id, { tone: e.target.checked ? 'red' : 'dark' })}
              />
              {invalid && (!row.targetId || !row.imageId) && (
                <p className="text-sm text-destructive">{t('missing')}</p>
              )}
            </section>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <button
        type="button"
        className={action}
        disabled={rows.length >= 8}
        onClick={() =>
          onChange([
            ...rows,
            {
              id: crypto.randomUUID(),
              kind: 'product',
              targetId: '',
              imageId: '',
              titleEn: '',
              titleAr: '',
              tone: 'dark',
              visible: true,
            },
          ])
        }
      >
        + {t('add')} ({rows.length}/8)
      </button>
    </fieldset>
  );
}
