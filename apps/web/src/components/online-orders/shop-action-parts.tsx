'use client';

import { useId, useRef, useState, type ComponentProps } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { OfficeShopActionResult, OfficeShopOrder } from '@/shared-contract/shop';
import { Dialog } from '@/components/ui/dialog';
import { apiErrorCode, useApiError } from '@/lib/api-error';
import { runShopAction, type ShopAction, type ShopActionBody } from '@/lib/shop-orders';

/** What the pop-ups over an online order share: sending the action once, the reason, and how they sit over its drawer. */

/**
 * Refusals that mean the order on screen is no longer the order on the server
 * — someone else moved it, its sale changed, or its hold ran out. The screen reads it again
 * rather than leaving a button that will only be refused once more.
 */
export const REFETCH_ON: ReadonlySet<string> = new Set([
  'STALE_VERSION',
  'SHOP_ORDER_WRONG_STATUS',
  'SHOP_ORDER_EXPIRED',
  // Its sale changed on the Sales page: another amount to take, or none.
  'SHOP_CASH_CHANGED',
  'SHOP_SALE_RETURNED',
  'SHOP_SALE_ALREADY_PAID',
  // The same for a return: other units out, another amount to send, or no fee left to give back.
  'SHOP_REFUND_CHANGED',
  'SHOP_RETURN_WHOLE',
  'SHOP_FEE_NOT_WITH_US',
  'SHOP_SALE_STILL_OWES',
  'RETURN_EXCEEDS_RETURNABLE',
  'ONLY_CONFIRMED_RETURNABLE',
]);

export interface ShopActionProps {
  order: OfficeShopOrder;
  onClose: () => void;
  onDone: (result: OfficeShopActionResult) => void;
  /** The order changed under us: the caller reads it again and says why. */
  onStale: (message: string) => void;
}

/** A Latin figure inside an Arabic sentence stays one left-to-right run. */
export const isolate = (s: string) => `\u2066${s}\u2069`;

/** Sends what a pop-up asks for once, however often it is pressed, and says why it was refused. */
export function useSendOnce<Body, Result>(
  save: (body: Body) => Promise<Result>,
  { onDone, onStale }: { onDone: (result: Result) => void; onStale: (message: string) => void },
) {
  const t = useTranslations('onlineOrders');
  const apiError = useApiError();
  const [problem, setProblem] = useState<string | null>(null);
  // Held from the press, not from the re-render: a second click in the same
  // frame sees `isPending` still false and would send the action twice.
  const sending = useRef(false);
  const run = useMutation({
    mutationFn: save,
    onSuccess: onDone,
    onSettled: () => {
      sending.current = false;
    },
    onError: (err) => {
      const message = apiError(err, t('actionFailed'));
      const code = apiErrorCode(err);
      if (code && REFETCH_ON.has(code)) onStale(message);
      else setProblem(message);
    },
  });
  return {
    pending: run.isPending,
    busy: () => sending.current,
    problem,
    setProblem,
    send: (body: Body) => {
      setProblem(null);
      sending.current = true;
      run.mutate(body);
    },
  };
}

/** An action, with the version the screen showed. */
export const useShopAction = (action: ShopAction, { order, onDone, onStale }: Omit<ShopActionProps, 'onClose'>) =>
  useSendOnce(
    (body: Omit<ShopActionBody, 'version'>) => runShopAction(order.id, action, { version: order.version, ...body }),
    { onDone, onStale },
  );

const REASON_MAX = 300;

/** The reason the buyer is told. Read by its `name` from the form. */
export function ReasonField({ action }: { action: ShopAction }) {
  const t = useTranslations('onlineOrders');
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {t('reasonLabel')}
        <span aria-hidden="true" className="ms-1 text-destructive">
          *
        </span>
      </label>
      <textarea
        id={id}
        name="reason"
        required
        rows={3}
        maxLength={REASON_MAX}
        placeholder={t(`reasonPh.${action as 'cancel'}`)}
        dir="auto"
        className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-base leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
      />
    </div>
  );
}

/** What was typed there, or null when it is too short to tell anybody. */
export function readReason(data: FormData): string | null {
  const reason = String(data.get('reason') ?? '').trim();
  return reason.length < 2 ? null : reason;
}

/**
 * A pop-up over the order's drawer, which is as wide on a phone: inset further,
 * outlined and over a deeper shade, so the drawer underneath reads as set back
 * rather than as the same card going on (UI audit 2026-12-17, 28).
 */
export function OverOrderDialog(props: ComponentProps<typeof Dialog>) {
  return (
    <Dialog
      size="sm"
      className="px-6 sm:px-4"
      // A shade added to the scrim's, black in either theme as the scrim is.
      style={{ backgroundColor: 'rgb(0 0 0 / 0.3)' }}
      {...props}
      cardProps={{ className: 'border border-border', ...props.cardProps }}
    />
  );
}
