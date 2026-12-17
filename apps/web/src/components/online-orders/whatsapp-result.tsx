'use client';

import { useTranslations } from 'next-intl';
import type { OfficeShopActionResult } from '@/shared-contract/shop';
import { Check, Mail, MessageCircle, X } from '@/components/ui/icons';

/**
 * After a status change: the message for the buyer, ready to send. WhatsApp is
 * one tap (plan §5a) — the link opens WhatsApp with their number and the text
 * already written, and the partner presses send. Whether an email also went is
 * said beside it, so nobody wonders whether the buyer heard.
 */
export function WhatsappResult({
  result,
  done,
  onDismiss,
}: {
  result: OfficeShopActionResult;
  /** What just happened ("SF-… is now: Confirmed"), announced as it appears. */
  done: string;
  onDismiss: () => void;
}) {
  const t = useTranslations('onlineOrders.result');
  return (
    <section
      data-testid="shop-action-result"
      aria-label={t('title')}
      className="space-y-3 rounded-[10px] border border-success/40 bg-success/10 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p role="status" data-testid="shop-action-done" className="flex items-start gap-1.5 text-sm font-semibold text-success">
            <Check className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{done}</span>
          </p>
          <h3 className="text-sm font-bold text-foreground">{t('title')}</h3>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('dismiss')}
          className="-m-1.5 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <p dir="auto" className="whitespace-pre-line text-start rounded-lg bg-card px-3 py-2 text-sm leading-relaxed text-foreground">
        {result.whatsappText}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={result.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="send-whatsapp"
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-chip-success px-4 py-2 text-sm font-bold text-primary-foreground hover:opacity-90"
        >
          <MessageCircle className="size-5" />
          {t('whatsapp')}
        </a>
        <p data-testid="email-status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {result.emailSent ? <Check className="size-4 text-success" /> : <Mail className="size-4" />}
          {result.emailSent ? t('emailSent') : t('emailNotSent')}
        </p>
      </div>
    </section>
  );
}
