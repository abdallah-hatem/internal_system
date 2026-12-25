'use client';

import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { Clock, MessageCircle, Phone } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '@/lib/dates';
import { SHOP_ORDERS_KEY, askedState, markConfirmAsked, shopOrderKey } from '@/lib/shop-orders';
import { cn } from '@/lib/utils';
import { useMinuteClock } from './hold-left';

/** `*bold*` and `_italic_`, as WhatsApp draws them: a whole word or more, on one line. */
function WhatsAppText({ text }: { text: string }) {
  return text.split(/((?<![^\s])\*[^*\n]+\*(?![^\s])|(?<![^\s])_[^_\n]+_(?![^\s]))/).map((part, i) => {
    if (i % 2 === 0) return part;
    return part[0] === '*' ? <b key={i}>{part.slice(1, -1)}</b> : <i key={i}>{part.slice(1, -1)}</i>;
  });
}

/**
 * A cash order waiting for its buyer (§24, owner 2026-12-25): the message with their private link, one tap from being
 * sent, then when it went and whether they answered. The buyer presses Confirm there and the order moves by itself, so
 * nobody has to call. The Confirm button below stays for whoever answers by phone.
 */
export function AskToConfirm({
  order,
  loading,
  onStale,
}: {
  order: OfficeShopOrder;
  /** Only the list's row is here yet: the message comes with the whole order. */
  loading: boolean;
  onStale: (message: string) => void;
}) {
  const t = useTranslations('onlineOrders.ask');
  const qc = useQueryClient();
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const state = askedState(order, useMinuteClock());

  const asked = useMutation({
    mutationFn: () => markConfirmAsked(order.id),
    // The tap also opens WhatsApp, which can put this page to sleep before the answer: tried again when it wakes. A
    // refusal is an answer, and is not.
    retry: (failures, err) => failures < 4 && !(err as { response?: unknown }).response,
    onSuccess: (o) => {
      qc.setQueryData(shopOrderKey(order.id), o);
      void qc.invalidateQueries({ queryKey: [SHOP_ORDERS_KEY], refetchType: 'all' });
    },
    onError: (err) => {
      const message = apiError(err, t('notSaved'));
      if ((err as { response?: unknown }).response) onStale(message);
      else toast.error(message);
    },
  });

  if (order.status !== 'AWAITING_CONFIRMATION') return null;
  const ask = order.confirmAsk;
  const at = order.confirmAskedAt ? formatDate(order.confirmAskedAt, { includeTime: true }) : '';
  const call = (
    <a
      href={`tel:${order.buyerPhone.replace(/[^\d+]/g, '')}`}
      className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
    >
      <Phone className="size-4" />
      {t('call')}
    </a>
  );
  return (
    <section
      data-testid="ask-to-confirm"
      data-state={state ?? 'NOT_SENT'}
      aria-labelledby="ask-to-confirm-title"
      aria-busy={loading}
      className={cn(
        'space-y-3 rounded-xl border p-4',
        state === 'NO_REPLY' ? 'border-warning/50 bg-warning/10' : 'border-border bg-card',
      )}
    >
      <div className="space-y-1">
        <h3 id="ask-to-confirm-title" className="flex items-center gap-2 text-sm font-bold text-foreground">
          {state ? <Clock className={cn('size-5', state === 'NO_REPLY' ? 'text-warning' : 'text-info')} /> : <MessageCircle className="size-5 text-success" />}
          {t(state === 'NO_REPLY' ? 'noReplyTitle' : state ? 'sentTitle' : 'title')}
        </h3>
        <p className="text-sm text-muted-foreground" role="status">
          {state
            ? order.confirmAskedBy
              ? t.rich('sent', { time: at, name: order.confirmAskedBy, n: (c) => <bdi>{c}</bdi> })
              : t('sentNoName', { time: at })
            : t('hint')}
        </p>
      </div>
      {loading ? (
        <>
          <Skeleton className="h-11 w-44 rounded-lg" />
          {!state && <Skeleton className="h-36 rounded-lg" />}
        </>
      ) : ask ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {/* A real link, so an iPhone opens WhatsApp from the tap itself. */}
            <a
              href={ask.url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="ask-on-whatsapp"
              onClick={() => asked.mutate()}
              className={cn(
                'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold',
                state === 'SENT'
                  ? 'border border-border bg-card text-foreground hover:bg-muted'
                  : 'bg-chip-success text-primary-foreground hover:opacity-90',
              )}
            >
              <MessageCircle className="size-5" />
              {t(state ? 'again' : 'send')}
            </a>
            {state && call}
          </div>
          {!state && (
            // After the button, which on a phone must not wait below the message. In the buyer's language, not the reader's.
            <p
              dir="auto"
              data-testid="ask-text"
              className="whitespace-pre-line rounded-lg bg-muted/60 px-3 py-2 text-start text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]"
            >
              <WhatsAppText text={ask.text} />
            </p>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <p data-testid="ask-unavailable" className="text-sm text-foreground">
            {t('unavailable')}
          </p>
          {call}
        </div>
      )}
    </section>
  );
}

/** Beside the status in the list: the message went and nobody answered yet, or not for hours. */
export function AskedPill({ order }: { order: Pick<OfficeShopOrder, 'status' | 'confirmAskedAt'> }) {
  const t = useTranslations('onlineOrders.ask');
  const state = askedState(order, useMinuteClock());
  if (!state) return null;
  return (
    <span
      data-testid="asked-pill"
      data-state={state}
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        state === 'NO_REPLY' ? 'bg-destructive/12 text-destructive' : 'bg-info/12 text-info',
      )}
    >
      {t(state === 'NO_REPLY' ? 'pillNoReply' : 'pillSent')}
    </span>
  );
}
