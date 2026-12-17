'use client';

import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { toast } from '@/components/ui/toast';
import {
  Check,
  Globe,
  MessageCircle,
  Package,
  Search,
  Settings,
} from '@/components/ui/icons';

interface SiteSettings {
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
  addressEn: string;
  addressAr: string;
  showPricesGlobally: boolean;
  maintenanceMode: boolean;
}

interface CmsProduct {
  id: string;
  sku: string;
  name: string;
  nameAr: string | null;
  categoryName: string | null;
  categoryNameAr: string | null;
  publishedOnWebsite: boolean;
  websiteFeatured: boolean;
  websiteSortOrder: number;
  websiteBadgeEn: string | null;
  websiteBadgeAr: string | null;
  websitePriceVisibility: 'INHERIT' | 'SHOW' | 'HIDE';
  websiteGalleryUrls: string[];
  b2bPriceEgp: string | null;
  effectivePublicPriceEgp: string | null;
  stockBand: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

interface WebsiteInquiry {
  id: string;
  shopName: string;
  contactName: string;
  phone: string;
  city: string | null;
  message: string;
  status: 'NEW' | 'CONTACTED' | 'CONVERTED' | 'ARCHIVED';
  note: string | null;
  createdAt: string;
  product: { id: string; sku: string; name: string; nameAr: string | null } | null;
}

type TabKey = 'catalog' | 'settings' | 'inquiries';

export default function WebsiteCmsPage() {
  const locale = useLocale();
  const isAr = locale === 'ar';
  const qc = useQueryClient();
  const apiError = useApiError();
  const [tab, setTab] = useState<TabKey>('catalog');
  const [search, setSearch] = useState('');
  const [publishedFilter, setPublishedFilter] = useState<'all' | 'true' | 'false'>('all');
  const [inquiryFilter, setInquiryFilter] = useState<string>('ALL');

  const settingsQuery = useQuery({
    queryKey: ['website', 'settings'],
    queryFn: async () => (await api.get('/website/settings')).data.data as SiteSettings,
  });

  const productsQuery = useQuery({
    queryKey: ['website', 'products', search, publishedFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (search.trim()) params.search = search.trim();
      if (publishedFilter !== 'all') params.published = publishedFilter;
      return (await api.get('/website/products', { params })).data.data as CmsProduct[];
    },
  });

  const inquiriesQuery = useQuery({
    queryKey: ['website', 'inquiries', inquiryFilter],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (inquiryFilter !== 'ALL') params.status = inquiryFilter;
      return (await api.get('/website/inquiries', { params })).data.data as WebsiteInquiry[];
    },
  });

  const [form, setForm] = useState<SiteSettings | null>(null);
  useEffect(() => {
    if (settingsQuery.data) setForm(settingsQuery.data);
  }, [settingsQuery.data]);

  const saveSettings = useMutation({
    mutationFn: async (payload: SiteSettings) =>
      (await api.put('/website/settings', payload)).data.data as SiteSettings,
    onSuccess: (saved) => {
      qc.setQueryData(['website', 'settings'], saved);
      void qc.invalidateQueries({ queryKey: ['website', 'products'] });
      toast.success(isAr ? 'تم حفظ إعدادات الموقع' : 'Website settings saved');
    },
    onError: (err) => toast.error(apiError(err, isAr ? 'تعذر حفظ التغييرات' : 'Could not save changes')),
  });

  const updateProduct = useMutation({
    mutationFn: async (p: CmsProduct) =>
      (
        await api.put(`/website/products/${p.id}`, {
          publishedOnWebsite: p.publishedOnWebsite,
          websiteFeatured: p.websiteFeatured,
          websiteSortOrder: p.websiteSortOrder,
          websiteBadgeEn: p.websiteBadgeEn,
          websiteBadgeAr: p.websiteBadgeAr,
          websitePriceVisibility: p.websitePriceVisibility,
          websiteGalleryUrls: p.websiteGalleryUrls,
        })
      ).data.data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['website', 'products'] });
      toast.success(isAr ? 'تم تحديث المنتج على الموقع' : 'Product website settings updated');
    },
    onError: (err) => toast.error(apiError(err, isAr ? 'تعذر حفظ التغييرات' : 'Could not save changes')),
  });

  const updateInquiry = useMutation({
    mutationFn: async ({ id, status, note }: { id: string; status: string; note?: string }) =>
      (await api.patch(`/website/inquiries/${id}`, { status, note })).data.data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['website', 'inquiries'] });
      toast.success(isAr ? 'تم تحديث حالة الاستفسار' : 'Inquiry updated');
    },
    onError: (err) => toast.error(apiError(err, isAr ? 'تعذر حفظ التغييرات' : 'Could not save changes')),
  });

  const newInquiriesCount =
    inquiriesQuery.data?.filter((i) => i.status === 'NEW').length ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            {isAr ? 'إدارة موقع الجملة' : 'B2B Website CMS'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isAr
              ? 'تحكم في المنتجات المعروضة والأسعار ومحتوى الموقع العام واستفسارات المحلات'
              : 'Control published products, wholesale price visibility, homepage content, and shop inquiries'}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setTab('catalog')}
          className={`inline-flex items-center gap-2 rounded-[6px] px-4 py-2 text-sm font-bold transition-colors ${
            tab === 'catalog'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-foreground hover:bg-muted'
          }`}
        >
          <Package className="h-4 w-4" />
          <span>{isAr ? 'كتالوج المنتجات' : 'Catalog Publisher'}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`inline-flex items-center gap-2 rounded-[6px] px-4 py-2 text-sm font-bold transition-colors ${
            tab === 'settings'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-foreground hover:bg-muted'
          }`}
        >
          <Settings className="h-4 w-4" />
          <span>{isAr ? 'إعدادات الموقع' : 'Site Settings'}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('inquiries')}
          className={`inline-flex items-center gap-2 rounded-[6px] px-4 py-2 text-sm font-bold transition-colors ${
            tab === 'inquiries'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-foreground hover:bg-muted'
          }`}
        >
          <MessageCircle className="h-4 w-4" />
          <span>{isAr ? 'استفسارات الجملة' : 'B2B Inquiries'}</span>
          {newInquiriesCount > 0 && (
            <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs tabular-nums">
              {newInquiriesCount}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: CATALOG PUBLISHER */}
      {tab === 'catalog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isAr ? 'بحث بالاسم أو SKU...' : 'Search by name or SKU...'}
                className="w-full rounded-[6px] border border-border bg-card py-2 ps-9 pe-3 text-sm text-foreground"
              />
            </div>
            <select
              value={publishedFilter}
              onChange={(e) => setPublishedFilter(e.target.value as 'all' | 'true' | 'false')}
              className="rounded-[6px] border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground"
            >
              <option value="all">{isAr ? 'كل المنتجات' : 'All products'}</option>
              <option value="true">{isAr ? 'منشور على الموقع' : 'Published'}</option>
              <option value="false">{isAr ? 'مخفي' : 'Hidden'}</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-start">{isAr ? 'المنتج' : 'Product'}</th>
                  <th className="px-3 py-3 text-start">{isAr ? 'المخزون' : 'Stock'}</th>
                  <th className="px-3 py-3 text-start">{isAr ? 'سعر الجملة' : 'Public Price'}</th>
                  <th className="px-3 py-3 text-start">{isAr ? 'نشر' : 'Published'}</th>
                  <th className="px-3 py-3 text-start">{isAr ? 'مميز' : 'Featured'}</th>
                  <th className="px-3 py-3 text-start">{isAr ? 'إظهار السعر' : 'Price Rule'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(productsQuery.data ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="font-bold text-foreground">
                        {isAr && p.nameAr ? p.nameAr : p.name}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {p.sku}
                        {p.categoryName ? ` · ${isAr && p.categoryNameAr ? p.categoryNameAr : p.categoryName}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          p.stockBand === 'IN_STOCK'
                            ? 'bg-success/15 text-success'
                            : p.stockBand === 'LOW_STOCK'
                              ? 'bg-amber-500/15 text-amber-600'
                              : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {p.stockBand === 'IN_STOCK'
                          ? isAr ? 'متوفر' : 'In stock'
                          : p.stockBand === 'LOW_STOCK'
                            ? isAr ? 'مخزون قليل' : 'Low stock'
                            : isAr ? 'غير متوفر' : 'Out of stock'}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-semibold tabular-nums">
                      {p.effectivePublicPriceEgp
                        ? `${p.effectivePublicPriceEgp} EGP`
                        : isAr ? 'مخفي (اطلب السعر)' : 'Hidden (Ask)'}
                    </td>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={p.publishedOnWebsite}
                        onChange={(e) =>
                          updateProduct.mutate({ ...p, publishedOnWebsite: e.target.checked })
                        }
                        aria-label={`Publish ${p.name}`}
                        className="h-4 w-4 accent-primary"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={p.websiteFeatured}
                        onChange={(e) =>
                          updateProduct.mutate({ ...p, websiteFeatured: e.target.checked })
                        }
                        aria-label={`Feature ${p.name}`}
                        className="h-4 w-4 accent-primary"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <select
                        value={p.websitePriceVisibility}
                        onChange={(e) =>
                          updateProduct.mutate({
                            ...p,
                            websitePriceVisibility: e.target.value as 'INHERIT' | 'SHOW' | 'HIDE',
                          })
                        }
                        className="rounded-[6px] border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground"
                      >
                        <option value="INHERIT">{isAr ? 'حسب الإعداد العام' : 'Inherit global'}</option>
                        <option value="SHOW">{isAr ? 'إظهار دائماً' : 'Always show'}</option>
                        <option value="HIDE">{isAr ? 'إخفاء دائماً' : 'Always hide'}</option>
                      </select>
                    </td>
                  </tr>
                ))}
                {!productsQuery.isLoading && (productsQuery.data?.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      {isAr ? 'لا توجد منتجات مطابقة' : 'No matching products'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SITE SETTINGS */}
      {tab === 'settings' && form && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveSettings.mutate(form);
          }}
          className="grid gap-6 rounded-[10px] border border-border bg-card p-6 md:grid-cols-2"
        >
          <div className="space-y-4">
            <h2 className="apex-heading text-lg font-bold">
              {isAr ? 'المحتوى الإنجليزي' : 'English Content'}
            </h2>
            <label className="block text-sm font-semibold">
              Brand name (EN) *
              <input
                required
                value={form.brandNameEn}
                onChange={(e) => setForm({ ...form, brandNameEn: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              Tagline (EN)
              <input
                value={form.taglineEn}
                onChange={(e) => setForm({ ...form, taglineEn: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              Hero headline (EN) *
              <input
                required
                value={form.heroTitleEn}
                onChange={(e) => setForm({ ...form, heroTitleEn: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              Hero subtitle (EN)
              <textarea
                rows={3}
                value={form.heroSubtitleEn}
                onChange={(e) => setForm({ ...form, heroSubtitleEn: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              Address (EN)
              <input
                value={form.addressEn}
                onChange={(e) => setForm({ ...form, addressEn: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="space-y-4">
            <h2 className="apex-heading text-lg font-bold">
              {isAr ? 'المحتوى العربي والتواصل' : 'Arabic Content & Contact'}
            </h2>
            <label className="block text-sm font-semibold">
              اسم العلامة (AR) *
              <input
                required
                dir="rtl"
                value={form.brandNameAr}
                onChange={(e) => setForm({ ...form, brandNameAr: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              الشعار (AR)
              <input
                dir="rtl"
                value={form.taglineAr}
                onChange={(e) => setForm({ ...form, taglineAr: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              العنوان الرئيسي (AR) *
              <input
                required
                dir="rtl"
                value={form.heroTitleAr}
                onChange={(e) => setForm({ ...form, heroTitleAr: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-semibold">
              الوصف الرئيسي (AR)
              <textarea
                rows={3}
                dir="rtl"
                value={form.heroSubtitleAr}
                onChange={(e) => setForm({ ...form, heroSubtitleAr: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold">
                {isAr ? 'رقم واتساب (بصيغة دولية) *' : 'WhatsApp number (E.164) *'}
                <input
                  required
                  value={form.whatsappNumber}
                  onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
                  placeholder="201012345678"
                  className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="block text-sm font-semibold">
                {isAr ? 'رقم الهاتف' : 'Phone number'}
                <input
                  value={form.phoneNumber}
                  onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                  placeholder="01012345678"
                  className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 font-mono text-sm"
                />
              </label>
            </div>
            <label className="block text-sm font-semibold">
              {isAr ? 'العنوان (AR)' : 'Address (AR)'}
              <input
                dir="rtl"
                value={form.addressAr}
                onChange={(e) => setForm({ ...form, addressAr: e.target.value })}
                className="mt-1 w-full rounded-[6px] border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
            <div className="flex flex-wrap gap-6">
              <label className="inline-flex items-center gap-2.5 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={form.showPricesGlobally}
                  onChange={(e) => setForm({ ...form, showPricesGlobally: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
                <span>{isAr ? 'إظهار أسعار الجملة على الموقع' : 'Show wholesale prices globally'}</span>
              </label>
              <label className="inline-flex items-center gap-2.5 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={form.maintenanceMode}
                  onChange={(e) => setForm({ ...form, maintenanceMode: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
                <span>{isAr ? 'وضع الصيانة' : 'Maintenance mode'}</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={saveSettings.isPending}
              className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>{saveSettings.isPending ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : (isAr ? 'حفظ الإعدادات' : 'Save settings')}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: B2B INQUIRIES */}
      {tab === 'inquiries' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(['ALL', 'NEW', 'CONTACTED', 'CONVERTED', 'ARCHIVED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setInquiryFilter(st)}
                className={`rounded-[6px] px-3 py-1.5 text-xs font-bold ${
                  inquiryFilter === st
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-card text-foreground hover:bg-muted'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="grid gap-3">
            {(inquiriesQuery.data ?? []).map((inq) => (
              <div
                key={inq.id}
                className="flex flex-wrap items-start justify-between gap-4 rounded-[10px] border border-border bg-card p-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-foreground">{inq.shopName}</span>
                    <span className="text-xs text-muted-foreground">· {inq.contactName}</span>
                    <span className="font-mono text-xs text-muted-foreground">· {inq.phone}</span>
                    {inq.city && <span className="text-xs text-muted-foreground">· {inq.city}</span>}
                  </div>
                  {inq.product && (
                    <div className="text-xs font-semibold text-primary">
                      {inq.product.sku} — {isAr && inq.product.nameAr ? inq.product.nameAr : inq.product.name}
                    </div>
                  )}
                  <p className="text-sm text-foreground">{inq.message}</p>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={`https://wa.me/${inq.phone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-[6px] bg-success px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>WhatsApp</span>
                  </a>
                  <select
                    value={inq.status}
                    onChange={(e) => updateInquiry.mutate({ id: inq.id, status: e.target.value })}
                    className="rounded-[6px] border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground"
                  >
                    <option value="NEW">NEW</option>
                    <option value="CONTACTED">CONTACTED</option>
                    <option value="CONVERTED">CONVERTED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>
              </div>
            ))}
            {!inquiriesQuery.isLoading && (inquiriesQuery.data?.length ?? 0) === 0 && (
              <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                {isAr ? 'لا توجد استفسارات بعد' : 'No inquiries yet'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
