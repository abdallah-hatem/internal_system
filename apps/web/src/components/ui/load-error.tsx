'use client';

import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/ui/empty-state';
import { AlertTriangle } from '@/components/ui/icons';

/** A list that did not arrive. Never the empty state: that says there is nothing. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('loadError');
  return (
    <div role="alert" data-testid="load-error" className="rounded-xl border border-border bg-card">
      <EmptyState icon={AlertTriangle} title={t('title')} description={t('hint')} action={{ label: t('retry'), onClick: onRetry }} />
    </div>
  );
}
