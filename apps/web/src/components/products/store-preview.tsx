'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import type { ShopProductDraft } from '@/shared-contract/shop';

const subscribe = () => () => {};

function pairedStore() {
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return `http://${host}:3002`;
  return host === 'admin.sfmotostore.com' ? 'https://sfmotostore.com' : null;
}

export function StorePreview({
  product,
  ar,
  expanded,
}: {
  product: ShopProductDraft;
  ar: boolean;
  expanded: boolean;
}) {
  const t = useTranslations('productEditor');
  const [phone, setPhone] = useState(false);
  const origin = useSyncExternalStore(subscribe, pairedStore, () => null);
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const store = pairedStore();
    const timer = window.setTimeout(() => setFailed(true), 12000);
    function receive(event: MessageEvent) {
      if (
        !store ||
        event.origin !== store ||
        event.source !== frame.current?.contentWindow ||
        event.data?.type !== 'sf:preview-ready'
      )
        return;
      window.clearTimeout(timer);
      setFailed(false);
      // A language switch creates a fresh document inside the same frame.
      setReady((n) => n + 1);
    }
    window.addEventListener('message', receive);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('message', receive);
    };
  }, []);
  useEffect(() => {
    if (ready && origin)
      frame.current?.contentWindow?.postMessage({ type: 'sf:product-draft', product }, origin);
  }, [ready, origin, product]);

  const query = product.slug ? '?slug=' + encodeURIComponent(product.slug) : '';
  return (
    <section id="listing-preview" className={expanded ? 'space-y-3' : 'hidden space-y-2 lg:block'}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-bold">
          <span
            className={ready ? 'size-2 rounded-full bg-success' : 'size-2 rounded-full bg-muted-foreground'}
          />
          {t('live')}
        </span>
        {expanded && (
          <button
            type="button"
            className="hidden rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold lg:block"
            onClick={() => setPhone(!phone)}
          >
            {t(phone ? 'wide' : 'phone')}
          </button>
        )}
      </div>
      {failed && !ready && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('unavailable')}
        </p>
      )}
      {origin && (
        <iframe
          ref={frame}
          title={t('preview')}
          src={`${origin}/${ar ? 'ar' : 'en'}/product-preview${query}`}
          className={`mx-auto block w-full rounded-2xl border border-border bg-card ${expanded ? 'h-[78dvh]' : 'h-[58dvh]'} ${phone && expanded ? 'max-w-[390px]' : ''}`}
        />
      )}
    </section>
  );
}
