'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useDialogSend } from '@/lib/use-dialog-send';
import { Dialog, DialogAlert, DialogCancel } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { EffectPanel, EffectRow, QtyList } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Segmented } from '@/components/ui/segmented';
import type { PayoutBreakdown } from './payout-breakdown';
import { participantRows, type SettlementLine } from './settlement-participants';

/**
 * Mark a settlement paid with some core partners leaving their payout in
 * their running account (BUSINESS_LOGIC §8, owner 2026-10-25, phase 2). The
 * plain Mark paid stays one click; this is the way to leave some in. The
 * server decides who may (`PAYOUT_LEFT_IN_NOT_A_PARTNER`).
 *
 * Each payout is the server's own figure (`breakdown`: what they are handed,
 * after what their share of a remainder keeps), so what leaves the business
 * and what stays adds up to what Mark paid records. Without a breakdown no
 * figure is shown.
 */

interface Payee {
  /** The participant's id. */
  key: string;
  name: string;
  /** The core partner's login, who may leave it in; an investor has no running account. */
  userId?: string;
  handed: number | null;
}

/** Everyone this settlement pays, each once, partners before investors. */
export function payeesOf(lines: SettlementLine[], breakdown?: PayoutBreakdown): Payee[] {
  const handed = new Map((breakdown?.participants ?? []).map((p) => [p.participantId, Number(p.handedEgp ?? p.paidEgp)]));
  const userOf = new Map(
    lines
      .filter((l) => l.participant?.participantType === 'CORE_PARTNER' && l.participant.partner?.id)
      .map((l) => [l.participant.id, l.participant.partner!.id!]),
  );
  return participantRows(lines)
    .filter((r) => !r.exited)
    .map((r) => ({ key: r.key, name: r.name ?? '', userId: userOf.get(r.key), handed: handed.get(r.key) ?? null }))
    .sort((a, b) => Number(!a.userId) - Number(!b.userId));
}

const cents = (v: number) => Math.round(v * 100);

export function LeaveInDialog({
  cycleCode,
  lines,
  breakdown,
  onPay,
  onClose,
}: {
  cycleCode: string;
  lines: SettlementLine[];
  breakdown?: PayoutBreakdown;
  /** Marks it paid and closes this; what it throws is said here. */
  onPay: (leaveInPartnerUserIds: string[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useTranslations('accounts');
  const ts = useTranslations('settlementsPage');
  const tc = useTranslations('common');
  const [leaving, setLeaving] = useState<string[]>([]);
  const { pending, refusal, setRefusal, send } = useDialogSend(tc('operationFailed'));

  const payees = payeesOf(lines, breakdown);
  /** Nothing is handed over at zero or below, so there is nothing to leave. */
  const mayLeave = (p: Payee) => !!p.userId && (p.handed === null || p.handed > 0);
  const leaves = (p: Payee) => mayLeave(p) && leaving.includes(p.userId!);
  const known = payees.length > 0 && payees.every((p) => p.handed !== null);
  const sum = (of: Payee[]) => of.reduce((s, p) => s + Math.max(0, cents(p.handed ?? 0)), 0) / 100;
  const inRemainder =
    (breakdown?.participants ?? []).reduce((s, p) => s + cents(-Number(p.leftInRemainderEgp ?? 0)), 0) / 100;

  return (
    <Dialog
      title={t('leaveInTitle')}
      subtitle={cycleCode}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'leave-in-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogSave
            type="button"
            testId="leave-in-pay"
            pending={pending}
            label={t('payNow')}
            onClick={() => void send(() => onPay(payees.filter(leaves).map((p) => p.userId!)))}
          />
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-semibold text-foreground">{t('leaveInAsk')}</p>
          <QtyList>
            {payees.map((p) => (
              <li
                key={p.key}
                data-testid="leave-in-row"
                data-partner={p.userId}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3.5 py-3"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                    <LatinText>{p.name || ts('unknownParticipant')}</LatinText>
                  </span>
                  {p.handed !== null && (
                    <span className="block text-xs text-muted-foreground">
                      <Money value={p.handed} />
                    </span>
                  )}
                </span>
                {mayLeave(p) ? (
                  <Segmented
                    label={t('leaveInLabel', { name: p.name })}
                    value={leaves(p) ? 'leave' : 'take'}
                    options={[
                      { value: 'take', label: t('takesIt') },
                      { value: 'leave', label: t('leavesIt') },
                    ]}
                    onChange={(v) => {
                      setLeaving((was) => (v === 'leave' ? [...was.filter((x) => x !== p.userId), p.userId!] : was.filter((x) => x !== p.userId)));
                      setRefusal(null);
                    }}
                    className="[&_button]:min-h-11 sm:[&_button]:min-h-9"
                  />
                ) : (
                  !p.userId && (
                    <span className="text-xs text-muted-foreground">
                      {ts('investor')} · {t('takesIt')}
                    </span>
                  )
                )}
              </li>
            ))}
          </QtyList>
        </div>
        <EffectPanel testId="leave-in-effect" className="sm:min-h-0">
          {known && (
            <>
              <EffectRow testId="leave-in-out" label={t('leavesBusiness')} value={<Money value={sum(payees.filter((p) => !leaves(p)))} />} />
              <EffectRow testId="leave-in-stays" label={t('staysInAccounts')} value={<Money value={sum(payees.filter(leaves))} />} />
              {inRemainder > 0 && (
                <EffectRow
                  testId="leave-in-remainder"
                  label={
                    breakdown?.remainderCode
                      ? ts('leftInRemainder', { code: breakdown.remainderCode })
                      : ts('leftInRemainderNoCode')
                  }
                  value={<Money value={inRemainder} />}
                />
              )}
            </>
          )}
          <p className="text-xs text-muted-foreground">{t('leaveInHint')}</p>
        </EffectPanel>
        <DialogAlert message={refusal} testId="leave-in-refusal" />
      </div>
    </Dialog>
  );
}
