'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import { ProductView, type ProductViewData } from '@/components/shop/product-view';

type Props = {
  published: ProductViewData | null;
  config: ComponentProps<typeof ProductView>['config'];
};

// Only the paired office frame can supply draft copy. Nothing is persisted.
export function DraftProduct({ published, config }: Props) {
  const [draft, setDraft] = useState<ProductViewData | null>(null);
  useEffect(() => {
    if (window.parent === window) return;
    const host = window.location.hostname;
    const origin = host === 'localhost' || host === '127.0.0.1'
      ? `http://${host}:3000` : 'https://admin.sfmotostore.com';
    function receive(event: MessageEvent) {
      if (event.origin !== origin || event.source !== window.parent || event.data?.type !== 'sf:product-draft') return;
      setDraft(event.data.product);
    }
    function preventNavigation(event: Event) {
      const el = event.target;
      if (el instanceof Element && el.closest('a:not(.lang a)')) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function preventSubmit(event: Event) {
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener('message', receive);
    document.addEventListener('click', preventNavigation, true);
    document.addEventListener('submit', preventSubmit, true);
    window.parent.postMessage({ type: 'sf:preview-ready' }, origin);
    return () => {
      window.removeEventListener('message', receive);
      document.removeEventListener('click', preventNavigation, true);
      document.removeEventListener('submit', preventSubmit, true);
    };
  }, []);
  if (!draft) return null;
  const product = published && published.id === draft.id ? {
    ...published,
    name: draft.name,
    nameAr: draft.nameAr,
    description: draft.description,
    descriptionAr: draft.descriptionAr,
    content: draft.content,
    category: draft.category,
  } : draft;
  return <ProductView preview product={product} config={config} />;
}
