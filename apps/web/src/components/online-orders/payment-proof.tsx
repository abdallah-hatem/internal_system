'use client';

import { useTranslations } from 'next-intl';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { FileText } from '@/components/ui/icons';
import { useAuthedObjectUrl } from '@/components/ui/authed-image';
import { Skeleton } from '@/components/ui/skeleton';
import { LatinText } from '@/components/ui/latin-text';
import { useDateFormat } from '@/lib/dates';

type Proof = OfficeShopOrder['proofs'][number];

/**
 * One transfer screenshot (or PDF) the buyer sent. It lives behind the login
 * (`GET /shop/orders/:id/proofs/:proofId` needs the bearer token), so the bytes
 * come through the API client as a blob — a bare `<img src>` would 401.
 *
 * It is asked for on the office's own address, whatever host the API names: in
 * production that is `api.…`, and the gateway there answers only Claude (403,
 * found 2026-12-31 before the first order).
 */
export function PaymentProof({ proof }: { proof: Proof }) {
  const t = useTranslations('onlineOrders.detail');
  const { formatDate } = useDateFormat();
  const { src, type, failed, markFailed } = useAuthedObjectUrl(proof.url.replace(/^https?:\/\/[^/]+\/api\/v1(?=\/)/, ''));
  const at = formatDate(proof.sentAt, { includeTime: true });
  const pdf = type === 'application/pdf';

  return (
    <figure data-testid="payment-proof" className="flex flex-col gap-2 rounded-[10px] border border-border bg-background p-3">
      {failed ? (
        <p role="alert" className="flex h-40 items-center justify-center rounded-lg bg-muted px-3 text-center text-sm text-muted-foreground">
          {t('proofFailed')}
        </p>
      ) : !src ? (
        <Skeleton data-testid="payment-proof-skeleton" className="h-40 w-full rounded-lg" />
      ) : pdf ? (
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg bg-muted text-sm font-semibold text-foreground hover:bg-muted/70"
        >
          <FileText className="size-8 text-primary" />
          {t('openPdf')}
        </a>
      ) : (
        <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" aria-label={t('openProof')}>
          <img
            src={src}
            alt={t('proofAlt', { at })}
            onError={markFailed}
            className="h-40 w-full rounded-lg bg-muted object-contain"
          />
        </a>
      )}
      <figcaption className="flex flex-col gap-0.5 text-xs">
        <span className="font-semibold text-foreground">
          {proof.reference ? (
            <>
              {t('proofRef')} <LatinText className="font-mono">{proof.reference}</LatinText>
            </>
          ) : (
            <span className="font-normal text-muted-foreground">{t('noRef')}</span>
          )}
        </span>
        <span className="text-muted-foreground">{t('proofSentAt', { at })}</span>
      </figcaption>
    </figure>
  );
}
