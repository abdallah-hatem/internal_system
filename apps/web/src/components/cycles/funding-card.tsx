'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useAllRecords } from '@/lib/list-all';
import { splitAcrossPartners } from '@/lib/funding-split';
import { useDialogSend } from '@/lib/use-dialog-send';
import { FundingTitle, FundingProgress, SectionHeading } from './funding-summary';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/toast';
import { Money } from '@/components/ui/money';
import { ExchangeAmount } from '@/components/lenders/exchange-result';
import { MoneyInput } from '@/components/ui/money-input';
import { Dialog, DialogAlert, DialogCancel } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { BigAmountField, EffectBar, EffectPanel, QtyHeading, QtyList } from '@/components/ui/form-parts';
import { popupInputClass } from '@/components/ui/popup-fields';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { AlertTriangle, History, Loader2, PencilLine, Plus, Scale, Wallet } from '@/components/ui/icons';
import { PartnerMoneyDialog } from '@/components/cycles/partner-money-dialog';
import { ExchangeBreakdownDialog, type ExchangeBreakdown } from '@/components/cycles/exchange-breakdown-dialog';
import {
  FundingTargetDialog,
  RecordAdvanceDialog,
  useRefreshAccounts,
  type AccountMovement,
} from '@/components/partners/account-dialogs';
import { AmountsDialog } from '@/components/cycles/amounts-form';
import { AddParticipantForm, type ParticipantCandidate } from '@/components/cycles/add-participant-form';
import { FundingNote, lenderList, type FundingTotals } from '@/components/cycles/funding-note';

/**
 * The cycle page's money-in, in one card (BUSINESS_LOGIC §8, owner
 * 2026-10-26 from a rendered sample: "build it like this"). It replaced the
 * Participants card and the separate funding panel; every control in it is
 * one that already existed — this re-arranges them, it adds no money rule.
 *
 * Top to bottom:
 *
 * 1. **The target and put in so far** (owner 2026-10-26) — the target's
 *    progress, and per participant everything he has put into this cycle:
 *    his contribution plus his advances on it not yet drawn (`putIn`), what
 *    of it is capital, and how it came in — "repaid Ahmad Eraiby" for a
 *    contribution entered directly on a cycle a friend paid, "contributed"
 *    otherwise, "from his account", and an undrawn advance with its day;
 *    investors after the partners, "invested" (owner 2026-10-27); "Record
 *    what I paid".
 * 2. **Contributions** — each core partner's share: what he contributed when
 *    the partners' contributions make up their part ("as agreed", 2026-10-27),
 *    else an equal share (of the target, the cost to fund, or — on a cycle a
 *    friend paid, once he is repaid anything — what was repaid him or all
 *    that was put in: the server's `shares.basis`), what this cycle can draw
 *    for him, and "covered · N left over" or "N short".
 *    "Contribute equal thirds" draws from the accounts; "Enter amounts" and
 *    "Split equally" write contributions by hand, as before. Investors keep
 *    their own row. On a cycle with repayments to a friend, the exchange
 *    difference on them, as a cost (or a gain) taken from the profit, with
 *    each one's part by the profit split (`friends`).
 * 3. **The profit split and who is on the cycle** — "Change split" (the
 *    agreed percentages), "+ Add investor".
 *
 * Every figure is the server's (`GET /cycles/:id/account-funding`), one
 * definition each: put in by `putInSoFar`, shares by `contributionShares`,
 * the exchange difference by `exchangeDifferenceEgp` (the settlement's) and
 * its parts by `profitShareOf`, the split line from `profitSplitView`.
 */

export interface CardParticipant {
  id: string;
  participantType: string;
  contributionAmount: unknown;
  customProfitPct?: unknown;
  partner?: { email?: string; partner?: { displayName?: string } | null } | null;
  investor?: { email?: string; partner?: { displayName?: string } | null } | null;
}

export interface AccountFunding {
  cycleId: string;
  code: string;
  status: string;
  currency: string;
  fundingLock: string | null;
  closed: boolean;
  target: { amount: string; currency: string; fxRateToEgp: string; amountEgp: string } | null;
  /** Everything each partner has put into this cycle: contribution + undrawn advances (owner 2026-10-26). */
  putIn: {
    totalEgp: string;
    inTargetCurrency: string | null;
    /** The partners, then the investors, then anyone not on the cycle who paid for it (owner 2026-10-27). */
    byPartner: {
      partnerUserId: string;
      name: string;
      /** Null for someone not on the cycle who paid for it. */
      participantType?: 'CORE_PARTNER' | 'TEMP_INVESTOR' | null;
      totalEgp: string;
      inTargetCurrency: string | null;
      contributionEgp: string;
      enteredEgp: string;
      fromAccountEgp: string;
      undrawnAdvancesEgp: string;
      advances: AccountMovement[];
    }[];
  };
  /** Friends who paid the supplier (§18); null when none did. */
  friends: {
    names: string[];
    financedEgp: string;
    repaidEgp: string;
    /** + a cost (the rate rose since he paid), − a gain. */
    exchangeDifferenceEgp: string;
    exchangeSplit: { participantId: string; participantType: string; name: string; amountEgp: string }[] | null;
    /** Each friend's payment and every standing repayment on it; the rows sum to `exchangeDifferenceEgp` (owner 2026-11-14). */
    exchangeBreakdown?: ExchangeBreakdown[];
  } | null;
  paidSoFar: {
    totalEgp: string;
    inTargetCurrency: string | null;
    byPartner: {
      partnerUserId: string;
      name: string;
      totalEgp: string;
      inTargetCurrency: string | null;
      /** Of what he paid on this cycle, how much his contributions to it drew. */
      intoCapitalEgp: string;
      advances: AccountMovement[];
    }[];
  };
  partners: {
    partnerUserId: string;
    participantId: string;
    name: string;
    shareEgp: string;
    stillToGiveEgp: string;
    /** What this cycle can draw for him less what he still has to give: ≥ 0 covered, < 0 short. */
    coverEgp: string;
    availableEgp: string;
    ownAdvancesEgp: string;
    untiedEgp: string;
    elsewhereEgp: string;
    balanceEgp: string;
    contributionEgp: string;
    fromAccountEgp: string;
  }[];
  toFundEgp: string;
  investorsEgp: string;
  partnersContributedEgp: string;
  stillToContributeEgp: string;
  shares: {
    basis: 'TARGET' | 'COST_TO_FUND' | 'REPAID' | 'PUT_IN';
    ofEgp: string;
    partnersEgp: string;
    stillEgp: string;
    /** Every partner's share is his own contribution: all entered, and together the partners' part (owner 2026-10-27). */
    agreed?: boolean;
  };
  participants: {
    participantId: string;
    participantType: string;
    name: string;
    contributionEgp: string;
    customProfitPct: string | null;
    investorFeePct: string | null;
    profitPct: string | null;
    /** Paid out and taken off the cycle before it settled (§8, 2026-11-27); null while on it. */
    exit?: { exitedOn: string; paidEgp: string; capitalEgp: string; profitEgp: string } | null;
  }[];
  profitSplit: {
    basis: 'CUSTOM_SPLIT' | 'CONTRIBUTIONS' | 'NONE';
    equal: boolean;
    problem: 'PARTIAL_CUSTOM_SPLIT' | 'SPLIT_NOT_100' | null;
  };
  /**
   * The agreed split gives everyone the same share, investors too (owner
   * 2026-11-20): each one's equal share of what funds the cycle, what he
   * contributed, and the difference. Null otherwise; display only.
   */
  equalShares?: EqualShares | null;
}

export interface EqualShares {
  basis: 'TARGET' | 'COST_TO_FUND' | 'REPAID' | 'PUT_IN';
  ofEgp: string;
  lines: {
    participantId: string;
    participantType: string;
    name: string;
    shareEgp: string;
    contributedEgp: string;
    /** Contributed less share: + over, − short. */
    differenceEgp: string;
    state: 'OVER' | 'SHORT' | 'EVEN';
  }[];
  /** Handover freight still to pay (owner 2026-11-27): per currency, and in pounds at the rate it is counted at. */
  freightToPay?: { egp: string; byCurrency: { currency: string; amount: string; amountEgp: string }[] };
  /**
   * Who pays whom to make it equal (`equalShareSettleUp`, owner 2026-11-27):
   * toward the freight still to pay, into the cycle, to a participant who is
   * over, or, for one over with nobody left to pay him, taken back.
   */
  settleUp?: SettleUpLine[];
}

export interface SettleUpLine {
  fromParticipantId: string;
  fromParticipantType: string;
  fromName: string;
  toKind: 'PARTICIPANT' | 'FREIGHT' | 'COST' | 'TAKE_BACK';
  toParticipantId: string | null;
  toName: string | null;
  amountEgp: string;
}

const num = (v: unknown) => Number(v ?? 0);

/** `partner` here is the User; the display name hangs off their partner record. */
export const participantName = (p: CardParticipant): string =>
  p.partner?.partner?.displayName ??
  p.investor?.partner?.displayName ??
  p.partner?.email ??
  p.investor?.email ??
  '—';

const linkButton =
  'inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 hover:text-primary-700 disabled:cursor-not-allowed disabled:opacity-50';
const quietButton =
  'inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground shadow-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
const primaryButton =
  'inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50';

/** Section rows: on a phone the name and the last value, then the two middle ones; on a computer one line. */
const ROW = 'grid grid-cols-2 items-center gap-x-3 gap-y-0.5 px-3.5 py-2.5 md:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_14rem]';
/** "Put in so far" rows: name, put in (= into capital), how it came in. */
const PUT_IN_ROW = 'grid grid-cols-2 items-center gap-x-3 gap-y-0.5 px-3.5 py-2.5 md:grid-cols-[minmax(0,1fr)_9.5rem_14rem]';

export function FundingCard({
  cycle,
  totals,
  lenderNames,
  canFinance,
  onPaidByLender,
}: {
  cycle: {
    id: string;
    code: string;
    status: string;
    currency: string;
    fundingLock?: string | null;
    participants?: CardParticipant[];
  };
  totals: FundingTotals | undefined;
  /** The friends who paid towards the cycle (§18) — the note names them. */
  lenderNames: string[];
  /** May record a friend's payment here: an order to pay, and the cycle open to it. */
  canFinance: boolean;
  onPaidByLender: () => void;
}) {
  const t = useTranslations('fundingCard');
  const ta = useTranslations('accounts');
  const tcy = useTranslations('cycles');
  const tc = useTranslations('common');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const apiError = useApiError();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const refreshAccounts = useRefreshAccounts();

  const canRead = useCan('partnerAccount.read');
  const canAdvance = useCan('partnerAccount.advance');
  const canContribute = useCan('partnerAccount.contribute');
  const canTarget = useCan('partnerAccount.target');
  const canEdit = useCan('cycle.editParticipant');
  const canSaveSplit = useCan('cycle.saveSplit');
  const canAdd = useCan('cycle.addParticipant');
  const canListUsers = useCan('users.list');

  const [advancing, setAdvancing] = useState(false);
  const [targeting, setTargeting] = useState(false);
  const [contributing, setContributing] = useState(false);
  const [enteringAmounts, setEnteringAmounts] = useState(false);
  const [changingSplit, setChangingSplit] = useState(false);
  const [adding, setAdding] = useState(false);
  /** The partner whose Details are open (owner 2026-11-14). */
  const [details, setDetails] = useState<{ partnerUserId: string; name: string } | null>(null);

  const funding = useQuery<AccountFunding>({
    queryKey: ['account-funding', cycle.id],
    queryFn: () => api.get(`/cycles/${cycle.id}/account-funding`).then((r) => r.data.data ?? r.data),
    enabled: canRead,
  });
  // The people list only feeds Add investor's picker: asked for when it opens.
  const { items: users } = useAllRecords<ParticipantCandidate>(['users'], '/users', undefined, {
    enabled: canListUsers && canAdd && adding,
  });

  const participants = cycle.participants ?? [];
  const partners = participants.filter((p) => p.participantType === 'CORE_PARTNER');
  const toFund = num(totals?.toFundEgp ?? totals?.landedEgp);

  /** The cycle, its costing and this card's figures: whatever a funding change moves. */
  function refreshFunding() {
    void queryClient.invalidateQueries({ queryKey: ['cycle', cycle.id] });
    void queryClient.invalidateQueries({ queryKey: ['cycles'] });
    void queryClient.invalidateQueries({ queryKey: ['landedCost', cycle.id] });
    void queryClient.invalidateQueries({ queryKey: ['account-funding', cycle.id] });
    void queryClient.invalidateQueries({ queryKey: ['partner-money', cycle.id] });
  }

  /**
   * Each partner an equal share of what the cycle costs, written by hand —
   * the old Participants card's Split equally, unchanged (§8, §18: on a cycle
   * a friend paid for, each one's share of repaying him). To the piastre, the
   * last partner taking the residual; investors untouched.
   */
  const splitEqually = useMutation({
    mutationFn: async () => {
      if (partners.length === 0) throw new Error('no partners on this cycle');
      const investors = participants
        .filter((p) => p.participantType !== 'CORE_PARTNER')
        .reduce((sum, p) => sum + num(p.contributionAmount), 0);
      const { total, shares } = splitAcrossPartners(toFund, investors, partners.length);
      for (let i = 0; i < partners.length; i++) {
        await api.put(`/cycles/participants/${partners[i].id}`, { contributionAmount: shares[i] });
      }
      return total;
    },
    onSuccess: (total) => {
      refreshFunding();
      addToast(tcy('splitDone', { total: formatNumber(total, { maximumFractionDigits: 2 }) }), 'success');
    },
    onError: (e: unknown) => {
      refreshFunding();
      addToast(apiError(e, tc('error')), 'error');
    },
  });

  /** Every contribution that differs from what is recorded, one by one. */
  const saveAmounts = async (amounts: Record<string, string>) => {
    try {
      for (const p of participants) {
        if (!(p.id in amounts)) continue;
        const next = num(amounts[p.id] || 0);
        if (next === num(p.contributionAmount)) continue;
        await api.put(`/cycles/participants/${p.id}`, { contributionAmount: next });
      }
    } finally {
      // Also after a refusal: the ones before it are saved.
      refreshFunding();
    }
    setEnteringAmounts(false);
    addToast(tcy('amountsSaved'), 'success');
  };

  const addParticipant = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/cycles/${cycle.id}/participants`, body),
    onSuccess: () => {
      refreshFunding();
      setAdding(false);
      addToast(tcy('participantAdded'), 'success');
    },
    onError: (e: unknown) => addToast(apiError(e, tc('error')), 'error'),
  });

  if (!canRead) return null;
  if (funding.isLoading) return <FundingCardSkeleton />;
  const data = funding.data;
  if (funding.isError || !data?.putIn || !data.shares) {
    return (
      <section data-testid="funding-card-error" className="rounded-xl border border-border bg-card p-5">
        <FundingTitle />
        <EmptyState
          size="compact"
          icon={AlertTriangle}
          title={ta('fundingLoadFailed')}
          action={{ label: ta('retry'), onClick: () => void funding.refetch() }}
          className="text-destructive"
        />
      </section>
    );
  }

  // ── Locks ─────────────────────────────────────────────────────────────
  // Approved, paid or closed (§8, 2026-10-18): everything off, the reason
  // beside it. A cycle being settled, closed or cancelled also takes nothing
  // from the accounts (2026-10-25) — those controls go off with that reason.
  const fundingLock = data.fundingLock ?? cycle.fundingLock ?? null;
  const lockReason = fundingLock
    ? tcy('fundingLocked', { reason: codeLabel('fundingLock', fundingLock) })
    : undefined;
  const accountsReason = lockReason ?? (data.closed ? ta('closed', { status: codeLabel('cycleStatus', data.status) }) : undefined);

  // ── 1. Target and put in so far ───────────────────────────────────────
  const target = data.target;
  const paidInTarget = num(data.putIn.inTargetCurrency);
  // The server lists the cycle's partners first, then its investors, then anyone else who paid for it.
  const putInRows = data.putIn.byPartner;
  // Every row reads the same (owner 2026-12-02): "Put in" is what went into this cycle's capital;
  // money still sitting in his running account is a line under his name, tied to this cycle or not.
  const capitalIn = Math.round(putInRows.reduce((sum, r) => sum + num(r.contributionEgp), 0) * 100) / 100;
  const leftForCycle = Math.round(putInRows.reduce((sum, r) => sum + num(r.undrawnAdvancesEgp), 0) * 100) / 100;
  const untiedOf = (partnerUserId: string) => num(data.partners.find((p) => p.partnerUserId === partnerUserId)?.untiedEgp);
  const friends = data.friends;
  const friendNames = friends ? lenderList(friends.names, locale) : '';

  /** How what he put in came in, each part with its amount (shown when there is more than one). */
  function howParts(r: AccountFunding['putIn']['byPartner'][number]) {
    const parts: { key: string; label: ReactNode; amount: string }[] = [];
    if (num(r.enteredEgp) > 0) {
      parts.push({
        key: 'entered',
        label:
          r.participantType === 'TEMP_INVESTOR'
            ? t('howInvested')
            : friends
              ? t('howRepaid', { friends: friendNames })
              : t('howContributed'),
        amount: r.enteredEgp,
      });
    }
    if (num(r.fromAccountEgp) > 0) parts.push({ key: 'account', label: t('howFromAccount'), amount: r.fromAccountEgp });
    return parts;
  }

  // ── 2. Contributions ──────────────────────────────────────────────────
  const count = data.partners.length;
  const nothingToShare = num(data.shares.partnersEgp) <= 0;
  // Nothing for "Contribute equal thirds" to do (owner 2026-10-27): the shares are
  // as agreed, or there is a share to give and every partner has already given it.
  // With nothing to share yet it stays — advances can still be drawn in.
  const contributeDone = !!data.shares.agreed || (!nothingToShare && num(data.shares.stillEgp) <= 0);
  const investors = data.participants.filter((p) => p.participantType !== 'CORE_PARTNER');
  const canSplit =
    partners.length > 0 &&
    num(totals?.cycleCostEgp ?? totals?.landedEgp) + num(totals?.transferredInEgp) + num(totals?.carriedInEgp) > 0;
  // A friend paid towards it and the partners entered their shares: say that
  // those shares are what each repays him (owner 2026-10-19).
  const lenderPaid = num(totals?.lenderFinancedEgp);
  const coreTotal = data.participants
    .filter((p) => p.participantType === 'CORE_PARTNER')
    .reduce((s, p) => s + num(p.contributionEgp), 0);
  const fullyLent =
    lenderPaid >= num(totals?.cycleCostEgp ?? totals?.landedEgp) + num(totals?.transferredInEgp) + num(totals?.carriedInEgp);

  // ── 3. Profit split ───────────────────────────────────────────────────
  const pcts = data.participants
    .map((p) => (p.profitPct === null ? null : formatNumber(num(p.profitPct), { maximumFractionDigits: 2 })))
    .filter((p): p is string => p !== null)
    .join(' / ');
  const pctsNode = <bdi>{pcts}</bdi>;
  const splitLine =
    data.profitSplit.basis === 'NONE'
      ? t('splitNone')
      : data.profitSplit.basis === 'CUSTOM_SPLIT'
        ? t.rich('splitCustom', { pcts: () => pctsNode })
        : data.profitSplit.equal
          ? t.rich('splitEqual', { count: data.participants.length, pcts: () => pctsNode })
          : t.rich('splitByContribution', { pcts: () => pctsNode });
  const names = lenderList(data.participants.map((p) => p.name), locale);

  return (
    <section data-testid="funding-card" className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-info bg-card">
      <div className="px-5 pb-5 pt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <FundingTitle />
          <span
            data-testid="funding-target"
            className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-border/80 bg-background/60 px-3 py-1.5 text-xs text-muted-foreground"
          >
            {target ? (
              <>
                {ta.rich('target', { amount: () => <Money value={target.amount} currency={target.currency} className="font-semibold text-foreground" /> })}
                {target.currency !== 'EGP' && (
                  <span>
                    {ta.rich('targetEgp', { rate: Number(target.fxRateToEgp), egp: () => <Money value={target.amountEgp} /> })}
                  </span>
                )}
              </>
            ) : (
              ta('noTarget')
            )}
            {canTarget && (
              <button
                type="button"
                onClick={() => setTargeting(true)}
                disabled={!!accountsReason}
                title={accountsReason}
                data-testid="edit-funding-target"
                className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-foreground hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PencilLine className="h-3.5 w-3.5" /> {target ? ta('changeTarget') : ta('setTarget')}
              </button>
            )}
          </span>
        </div>

        <div className="space-y-2">
          <FundingNote
            cycle={{ status: cycle.status, fundingLock }}
            totals={totals}
            lenders={lenderNames}
            canFinance={canFinance}
            onPaidByLender={onPaidByLender}
          />
          {accountsReason && (
            <p data-testid="funding-locked" className="text-xs text-muted-foreground">
              {accountsReason}
            </p>
          )}
        </div>

        {/* ── 1. Target and put in so far ───────────────────────────────── */}
        <div data-testid="funding-paid" className="mt-4">
          <div className="rounded-xl border border-border/80 bg-background/60 p-4">
            {target ? (
              <FundingProgress paid={paidInTarget} target={num(target.amount)} currency={target.currency} />
            ) : (
              <p data-testid="paid-so-far" className="text-lg font-bold tabular-nums text-foreground">
                {t.rich('putInSoFar', { paid: () => <Money value={data.putIn.totalEgp} /> })}
              </p>
            )}

            {leftForCycle > 0 && (
              <p data-testid="paid-breakdown" className="mt-1.5 text-xs text-muted-foreground">
                {t.rich('putInBreakdown', {
                  capital: () => <Money value={capitalIn} className="font-medium text-foreground" />,
                  left: () => <Money value={leftForCycle} className="font-medium text-foreground" />,
                })}
              </p>
            )}
          </div>

          <SectionHeading>{t('putInHeading')}</SectionHeading>
          <div className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border/80 bg-card">
            <ColumnHeads cols={[t('colName'), t('colPutIn'), t('colHow')]} rowClass={PUT_IN_ROW} />
            {putInRows.length === 0 && <p className="px-3.5 py-3 text-sm text-muted-foreground">{ta('nothingPaid')}</p>}
            {putInRows.map((r) => {
              const parts = howParts(r);
              const tied = num(r.undrawnAdvancesEgp);
              const untied = untiedOf(r.partnerUserId);
              return (
                <div key={r.partnerUserId} data-testid="paid-row" className={PUT_IN_ROW}>
                  <span className="min-w-0">
                    <bdi className="block truncate font-medium text-foreground">{r.name}</bdi>
                    {(tied > 0 || untied > 0) && (
                      <span data-testid="paid-leftover" className="block text-xs text-muted-foreground">
                        {tied > 0 && (
                          <span data-testid="paid-leftover-tied" className="block">
                            {t.rich('leftForCycle', { amount: () => <Money value={tied} className="text-foreground" /> })}
                          </span>
                        )}
                        {untied > 0 && (
                          <span data-testid="paid-leftover-free" className="block">
                            {t.rich('leftFree', { amount: () => <Money value={untied} className="text-foreground" /> })}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                  <span data-testid="paid-amount" className="text-end text-sm font-medium tabular-nums md:text-start">
                    {num(r.contributionEgp) > 0 ? <Money value={r.contributionEgp} /> : '—'}
                  </span>
                  <span className="text-end text-xs text-muted-foreground md:text-start">
                    <span data-testid="paid-how">
                      {parts.map((part, i) => (
                        <span key={part.key} className="block md:inline">
                          {i > 0 && <span className="hidden md:inline"> · </span>}
                          {part.label}
                          {parts.length > 1 && (
                            <>
                              {' '}
                              <Money value={part.amount} className="text-foreground" />
                            </>
                          )}
                        </span>
                      ))}
                    </span>
                    {/* An investor has no account: only a partner's money has Details (owner 2026-11-14). */}
                    {r.participantType !== 'TEMP_INVESTOR' && (
                      <button
                        type="button"
                        onClick={() => setDetails({ partnerUserId: r.partnerUserId, name: r.name })}
                        data-testid="paid-details"
                        aria-label={t('details.linkLabel', { name: r.name })}
                        className="mt-0.5 inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-xs font-medium text-primary-600 hover:text-primary-700 md:mt-0 md:ms-2"
                      >
                        <History className="h-3.5 w-3.5" /> {t('details.link')}
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {canAdvance && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setAdvancing(true)}
                disabled={!!accountsReason}
                title={accountsReason}
                data-testid="record-advance"
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
              >
                <Plus className="h-3.5 w-3.5" /> {t('recordWhatIPaid')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── 2. Contributions ──────────────────────────────────────────── */}
      <div data-testid="funding-contributions" className="border-t border-border bg-background/40 px-5 py-5">
        {data.equalShares ? (
          <div className="rounded-xl border border-border/80 bg-card p-4">
            <EqualSharesRows gap={data.equalShares} friends={friendNames} />
          </div>
        ) : (
        <>
        <SectionHeading first>
          {nothingToShare
            ? t('contributionsNothing')
            : data.shares.agreed
              ? t.rich('contributionsAgreed', { amount: () => <Money value={data.shares.partnersEgp} /> })
              : t.rich(
                  data.shares.basis === 'TARGET'
                    ? 'contributionsTarget'
                    : data.shares.basis === 'REPAID'
                      ? 'contributionsRepaid'
                      : data.shares.basis === 'PUT_IN'
                        ? 'contributionsPutIn'
                        : 'contributionsCost',
                  {
                    count,
                    friends: friendNames || tcy('fundingNoteSomeLender'),
                    amount: () => <Money value={data.shares.ofEgp} />,
                  },
                )}
        </SectionHeading>
        <div className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border/80 bg-card">
          <ColumnHeads cols={[t('colName'), t('colShare'), t('colFromAdvances'), t('colStatus')]} />
          {count === 0 && <p className="px-3.5 py-3 text-sm text-warning">{tcy('noParticipantsYet')}</p>}
          {data.partners.map((p) => {
            const cover = num(p.coverEgp);
            return (
              <div key={p.partnerUserId} data-testid="share-row" className={ROW}>
                <span className="min-w-0">
                  <bdi className="block truncate font-medium text-foreground">{p.name}</bdi>
                  {num(p.contributionEgp) > 0 && (
                    <span data-testid="share-put-in" className="block text-[11px] text-muted-foreground">
                      {t.rich('putIn', { amount: () => <Money value={p.contributionEgp} /> })}
                    </span>
                  )}
                </span>
                <span data-testid="share-amount" className="hidden text-sm tabular-nums md:block">
                  <Money value={p.shareEgp} />
                </span>
                <span data-testid="share-available" className="hidden text-sm tabular-nums md:block">
                  <Money value={p.availableEgp} />
                  {num(p.untiedEgp) > 0 && (
                    <span data-testid="available-split" className="block text-[11px] text-muted-foreground" title={t('untiedTitle')}>
                      {t.rich(num(p.ownAdvancesEgp) > 0 ? 'availableSplit' : 'availableSplitUntied', {
                        own: () => <Money value={p.ownAdvancesEgp} />,
                        untied: () => <span className="underline decoration-dotted underline-offset-2"><Money value={p.untiedEgp} /></span>,
                      })}
                    </span>
                  )}
                  {num(p.elsewhereEgp) > 0 && (
                    <span data-testid="held-elsewhere" className="block text-[11px] text-muted-foreground">
                      {ta.rich('heldElsewhere', { amount: () => <Money value={p.elsewhereEgp} /> })}
                    </span>
                  )}
                </span>
                {/* A phone gives the pill a line of its own (UI audit M11, 2026-11-06):
                    in half the row at 320, "covered · 3,150.00 EGP left over" sat on
                    top of "Contributed". */}
                <span data-testid="share-status-cell" className="col-span-2 justify-self-start md:col-span-1">
                  {!nothingToShare && (
                    <StatusPill short={cover < 0}>
                      {cover < 0
                        ? t.rich('short', { amount: () => <Money value={-cover} /> })
                        : cover > 0
                          ? t.rich('coveredLeft', { amount: () => <Money value={cover} /> })
                          : t('covered')}
                    </StatusPill>
                  )}
                </span>
                {/* A phone has no column titles: the two figures, labelled, on their own line. */}
                <span className="col-span-2 flex flex-wrap gap-x-4 text-xs text-muted-foreground md:hidden" aria-hidden="true">
                  <span className="tabular-nums">{t('colShare')} <Money value={p.shareEgp} className="text-foreground" /></span>
                  <span className="tabular-nums">{t('colFromAdvances')} <Money value={p.availableEgp} className="text-foreground" /></span>
                  {num(p.untiedEgp) > 0 && (
                    <span className="basis-full tabular-nums">
                      {t.rich(num(p.ownAdvancesEgp) > 0 ? 'availableSplit' : 'availableSplitUntied', {
                        own: () => <Money value={p.ownAdvancesEgp} />,
                        untied: () => <Money value={p.untiedEgp} />,
                      })}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
          {investors.map((p) => (
            <div key={p.participantId} data-testid="investor-row" data-exited={p.exit ? 'true' : undefined} className={cn(ROW, p.exit && 'opacity-70')}>
              <span className="min-w-0">
                <bdi className="block truncate font-medium text-foreground">{p.name}</bdi>
                <span className="block text-[11px] text-muted-foreground">
                  {codeLabel('role', p.participantType)}
                  {p.investorFeePct ? ` · ${tcy('fee')} ${formatNumber(num(p.investorFeePct), { maximumFractionDigits: 2 })}%` : ''}
                </span>
              </span>
              <span className="text-end text-sm tabular-nums md:text-start">
                <Money value={p.contributionEgp} />
              </span>
              <span data-testid={p.exit ? 'investor-exited' : undefined} className="col-span-2 text-xs text-muted-foreground md:col-span-2">
                {p.exit
                  ? t.rich('investorExited', { day: formatDate(p.exit.exitedOn), paid: () => <Money value={p.exit!.paidEgp} /> })
                  : t('investorOwnMoney')}
              </span>
            </div>
          ))}
        </div>
        </>
        )}

        {/* Each one's share of the cycle (owner 2026-10-27): everyone on it, investors too, at the
            profit split's own percentages (`profitSplitView`) — never a second sum over the partners. */}
        {/* Not beside the equal-shares section (owner 2026-12-01: "this looks kinda wrong or confusing"):
            that section already shows each one's share, what he put in and the gap, and here unequal
            amounts each read "25%". */}
        {lenderPaid > 0 && coreTotal > 0 && !data.equalShares && (
          <div data-testid="repay-shares" className="mt-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">
              {investors.length > 0
                ? t('sharesOfCycle', { lenders: lenderList(lenderNames, locale) || tcy('fundingNoteSomeLender') })
                : tcy(fullyLent ? 'repayShares' : 'repaySharesPartial', {
                    lenders: lenderList(lenderNames, locale) || tcy('fundingNoteSomeLender'),
                  })}
            </p>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
              {data.participants.map((p) => (
                <li key={p.participantId} data-testid={`repay-share-${p.participantId}`}>
                  <bdi>{p.name}</bdi> <Money value={p.contributionEgp} />
                  {p.profitPct !== null && (
                    <>
                      {' · '}
                      {t.rich('pctOfProfit', {
                        pct: () => (
                          <span dir="ltr">{formatNumber(num(p.profitPct!), { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%</span>
                        ),
                      })}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {friends && num(friends.repaidEgp) > 0 && num(friends.exchangeDifferenceEgp) !== 0 && (
          <ExchangeLine friends={friends} names={friendNames} />
        )}

        <p className="mt-3 text-xs text-muted-foreground">{data.equalShares ? t('equal.hint') : t('sharesHint')}</p>
        {(canContribute || canEdit) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {canContribute && !contributeDone && (
              <button
                type="button"
                onClick={() => setContributing(true)}
                disabled={!!accountsReason || count === 0}
                title={accountsReason}
                data-testid="contribute-thirds"
                className={primaryButton}
              >
                <Wallet className="h-4 w-4" /> {t('contributeThirds', { count })}
              </button>
            )}
            {canEdit && participants.length > 0 && (
              <button
                type="button"
                onClick={() => setEnteringAmounts(true)}
                disabled={!!lockReason}
                title={lockReason}
                data-testid="enter-amounts"
                className={quietButton}
              >
                <PencilLine className="h-4 w-4" /> {tcy('fundingEnterAmounts')}
              </button>
            )}
            {canEdit && canSplit && (
              <button
                type="button"
                onClick={() => splitEqually.mutate()}
                disabled={splitEqually.isPending || !!lockReason}
                title={lockReason ?? t('splitByHandHint')}
                data-testid="split-equally"
                className={quietButton}
              >
                {splitEqually.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scale className="h-4 w-4" />}
                {tcy('splitEqually')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── 3. Profit split and who is on the cycle ───────────────────── */}
      <div data-testid="funding-split" className="border-t border-border px-5 py-4">
        <SectionHeading first>{t('profitHeading')}</SectionHeading>
        <div className="mt-2 divide-y divide-border/80 rounded-lg border border-border/80 bg-background/50 px-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
            <p data-testid="profit-split-line" className="text-sm text-foreground">{splitLine}</p>
            {canSaveSplit && data.participants.length > 0 && (
              <button
                type="button"
                onClick={() => setChangingSplit(true)}
                disabled={!!lockReason}
                title={lockReason}
                data-testid="change-split"
                className={linkButton}
              >
                <PencilLine className="h-4 w-4" /> {t('changeSplit')}
              </button>
            )}
          </div>
          {data.profitSplit.problem && (
            <p data-testid="profit-split-problem" className="py-2 text-xs text-destructive">{t('splitProblem')}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
            <p data-testid="on-cycle" className="text-sm text-foreground">
              {data.participants.length > 0 ? t('onCycle', { names }) : tcy('noParticipantsYet')}
            </p>
            {canAdd && !adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                disabled={!!lockReason}
                title={lockReason}
                data-testid="add-investor"
                className={linkButton}
              >
                <Plus className="h-4 w-4" /> {t('addInvestor')}
              </button>
            )}
          </div>
        </div>
        {adding && !lockReason && (
          <div className="mt-3">
            <AddParticipantForm
              users={users}
              pending={addParticipant.isPending}
              onCancel={() => setAdding(false)}
              onSubmit={(body) => addParticipant.mutate(body)}
            />
          </div>
        )}
      </div>

      {details && (
        <PartnerMoneyDialog
          cycleId={data.cycleId}
          cycleCode={data.code}
          partnerUserId={details.partnerUserId}
          name={details.name}
          onClose={() => setDetails(null)}
        />
      )}
      {advancing && (
        <RecordAdvanceDialog
          partners={data.partners.map((p) => ({ partnerUserId: p.partnerUserId, name: p.name, balanceEgp: p.balanceEgp }))}
          cycles={[{ id: data.cycleId, code: data.code, currency: data.currency }]}
          cycleId={data.cycleId}
          onClose={() => setAdvancing(false)}
        />
      )}
      {targeting && (
        <FundingTargetDialog
          cycleId={data.cycleId}
          code={data.code}
          cycleCurrency={data.currency}
          target={target}
          putIn={data.putIn}
          onClose={() => setTargeting(false)}
        />
      )}
      {contributing && (
        <ContributeDialog
          data={data}
          onClose={() => setContributing(false)}
          onDone={() => {
            refreshAccounts();
            setContributing(false);
          }}
        />
      )}
      {enteringAmounts && (
        <AmountsDialog
          code={data.code}
          participants={participants}
          toFund={toFund}
          nameOf={participantName}
          roleOf={(p: CardParticipant) => codeLabel('role', p.participantType)}
          onClose={() => setEnteringAmounts(false)}
          onSubmit={saveAmounts}
        />
      )}
      {changingSplit && (
        <SplitDialog
          cycleId={data.cycleId}
          code={data.code}
          participants={data.participants}
          onClose={() => setChangingSplit(false)}
          onSaved={() => {
            refreshFunding();
            setChangingSplit(false);
          }}
        />
      )}
    </section>
  );
}

/**
 * The exchange difference on repaying a friend (owner 2026-10-26: "it should
 * state as well, the exchange difference"): the settlement's own figure, a
 * cost when positive (the rate rose since he paid), a gain when negative —
 * and each one's part of it by the profit split, "each" when the parts are
 * equal. A contribution is still handed back whole as capital; this comes off
 * the profit.
 */
function ExchangeLine({ friends, names }: { friends: NonNullable<AccountFunding['friends']>; names: string }) {
  const t = useTranslations('fundingCard');
  const [open, setOpen] = useState(false);
  const diff = num(friends.exchangeDifferenceEgp);
  const split = friends.exchangeSplit;
  const equal = !!split && split.length > 0 && split.every((p) => p.amountEgp === split[0].amountEgp);
  const parts = () =>
    !split || split.length === 0 ? null : equal ? (
      <> {t.rich('exchangeEach', { amount: () => <Money value={Math.abs(num(split[0].amountEgp))} /> })}</>
    ) : (
      <>
        {' ('}
        {split.map((p, i) => (
          <span key={p.participantId} data-testid="exchange-part">
            {i > 0 && ' · '}
            <bdi>{p.name}</bdi> <Money value={Math.abs(num(p.amountEgp))} />
          </span>
        ))}
        {')'}
      </>
    );
  return (
    <div className="mt-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
      <p data-testid="exchange-difference" data-gain={diff < 0 ? 'true' : 'false'} className="inline">
        {t.rich(diff < 0 ? 'exchangeGain' : 'exchangeCost', {
          friends: names,
          // Signed and coloured as every exchange line is: −red a loss, +green a
          // gain (owner 2026-11-06, `lenders/exchange-result.tsx`).
          amount: () => <ExchangeAmount diffEgp={diff} className="font-medium" />,
          parts,
          // "On net, you paid X less/more than it cost the cycle" (owner 2026-11-14):
          // only true on net, so it says so, unsigned.
          net: () => <Money value={Math.abs(diff)} className="text-foreground" />,
        })}
      </p>{' '}
      {/* Why it is that figure, repayment by repayment (owner 2026-11-14: "must explain WHY"). */}
      {friends.exchangeBreakdown && friends.exchangeBreakdown.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="exchange-how"
          aria-label={t('exchangeDetails.howLabel')}
          className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-primary-600 hover:text-primary-700"
        >
          <History className="h-3.5 w-3.5" /> {t('exchangeDetails.how')}
        </button>
      )}
      {open && (
        <ExchangeBreakdownDialog
          friends={names}
          totalEgp={friends.exchangeDifferenceEgp}
          breakdown={friends.exchangeBreakdown ?? []}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * Everyone shares equally by the agreed split, investors too (owner
 * 2026-11-20: "we 4 share everything equally so 25% contribution each" —
 * "this must be shown"). Redesigned 2026-12-01 (owner picked option A, "bars
 * to the line, then each person's payments"): one bar per participant against
 * a line at his equal share — what he put in, what is missing up to the line,
 * what is over it — then one card per person saying what he pays and to whom,
 * or what he gets.
 *
 * Every amount is the server's (`equalShareGap`, `equalShareSettleUp`); the
 * browser only scales the bars and groups the server's payment lines by
 * person. Nothing is recorded.
 */
function EqualSharesRows({ gap, friends }: { gap: EqualShares; friends: string }) {
  const t = useTranslations('fundingCard');
  const tcy = useTranslations('cycles');
  const abs = (v: string) => Math.abs(num(v));
  const amount = (v: string | number) =>
    function EqualAmount() {
      return <Money value={v} />;
    };
  const basisKey =
    gap.basis === 'TARGET'
      ? 'equal.basisTarget'
      : gap.basis === 'REPAID'
        ? 'equal.basisRepaid'
        : gap.basis === 'PUT_IN'
          ? 'equal.basisPutIn'
          : 'equal.basisCost';
  // The bars share one scale: the largest of anyone's share or what he put in.
  const scale = Math.max(...gap.lines.flatMap((l) => [num(l.shareEgp), num(l.contributedEgp)]), 0);
  const pct = (v: number) => `${scale > 0 ? ((Math.max(v, 0) / scale) * 100).toFixed(2) : '0.00'}%`;
  return (
    <div data-testid="equal-shares" className="@container">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-foreground">{t('equal.title')}</h3>
        <span data-testid="equal-basis" className="text-xs text-muted-foreground tabular-nums">
          {t.rich(basisKey, {
            count: gap.lines.length,
            n: String(gap.lines.length),
            friends: friends || tcy('fundingNoteSomeLender'),
            share: amount(gap.lines[0]?.shareEgp ?? '0'),
            amount: amount(gap.ofEgp),
          })}
        </span>
      </div>
      <div className="space-y-3.5">
        {gap.lines.map((l) => {
          const share = num(l.shareEgp);
          const put = num(l.contributedEgp);
          const diff = abs(l.differenceEgp);
          return (
            <div
              key={l.participantId}
              data-testid="equal-row"
              data-state={l.state}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1.5 @xl:grid-cols-[8.5rem_minmax(0,1fr)_11rem]"
            >
              <span className="col-start-1 row-start-1 min-w-0">
                <bdi className="block truncate text-sm font-medium text-foreground">{l.name}</bdi>
                <span data-testid="equal-put-in" className="block text-xs text-muted-foreground tabular-nums">
                  {t.rich('equal.putIn', { amount: amount(l.contributedEgp) })}
                </span>
                {l.participantType === 'TEMP_INVESTOR' && (
                  <span data-testid="equal-investor" className="block text-[11px] text-muted-foreground">
                    {t('equal.investor')}
                  </span>
                )}
              </span>
              <span
                data-testid="equal-bar"
                aria-hidden="true"
                className="relative col-span-2 row-start-2 h-4 rounded-full bg-muted @xl:col-span-1 @xl:col-start-2 @xl:row-start-1"
              >
                <span
                  data-testid="bar-put-in"
                  className={cn(
                    'absolute inset-y-0 start-0 w-(--w) bg-primary',
                    l.state === 'OVER' ? 'rounded-s-full' : 'rounded-full',
                  )}
                  style={{ '--w': pct(Math.min(put, share)) } as CSSProperties}
                />
                {l.state === 'SHORT' && (
                  <span
                    data-testid="bar-missing"
                    className="bar-missing absolute inset-y-0 start-(--at) w-(--w) rounded-full border border-dashed border-short"
                    style={{ '--at': pct(put), '--w': pct(diff) } as CSSProperties}
                  />
                )}
                {l.state === 'OVER' && (
                  <span
                    data-testid="bar-over"
                    className="absolute inset-y-0 start-(--at) w-(--w) rounded-e-full bg-over"
                    style={{ '--at': pct(share), '--w': pct(diff) } as CSSProperties}
                  />
                )}
                <span
                  data-testid="bar-share"
                  className="absolute -inset-y-1.5 start-(--at) -ms-px w-0.5 rounded-sm bg-foreground"
                  style={{ '--at': pct(share) } as CSSProperties}
                />
              </span>
              <span className="col-start-2 row-start-1 justify-self-end @xl:col-start-3">
                <EqualPill state={l.state}>
                  {l.state === 'SHORT'
                    ? t.rich('short', { amount: amount(diff) })
                    : l.state === 'OVER'
                      ? t.rich('equal.over', { amount: amount(diff) })
                      : t('equal.even')}
                </EqualPill>
              </span>
            </div>
          );
        })}
      </div>
      <p data-testid="equal-legend" className="mt-3 text-xs text-muted-foreground">
        {t('equal.legend')}
      </p>
      <EqualPayments gap={gap} />
    </div>
  );
}

function EqualPill({ state, children }: { state: EqualShares['lines'][number]['state']; children: ReactNode }) {
  return (
    <span
      data-testid="equal-pill"
      data-state={state}
      className={cn(
        'inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
        state === 'SHORT' ? 'bg-short-soft text-short' : state === 'OVER' ? 'bg-over-soft text-over' : 'bg-success/10 text-success',
      )}
    >
      {children}
    </span>
  );
}

/**
 * Who pays whom to make everyone's share equal (owner 2026-11-27: "beside
 * showing short we should show also, pay for who to be equal"), as the server
 * planned it (`equalShareSettleUp`), one card a person: what each one short
 * pays — toward the freight still to pay, into the cycle, to a person over —
 * with his shortfall as the total (the server's lines add up to it, to the
 * piastre); and what each one over gets, from whom, or takes back.
 */
function EqualPayments({ gap }: { gap: EqualShares }) {
  const t = useTranslations('fundingCard');
  const lines = gap.settleUp ?? [];
  const owed = gap.freightToPay?.byCurrency ?? [];
  const owedTag = () =>
    owed.map((o, i) => (
      <span key={o.currency}>
        {i > 0 && ' + '}
        <Money value={num(o.amount)} currency={o.currency} />
      </span>
    ));

  if (lines.length === 0) {
    return (
      <div data-testid="equal-settle" className="mt-4">
        <p data-testid="equal-all-even" className="rounded-lg bg-muted/50 px-3 py-2 text-sm text-foreground">
          {t('equal.allEven')}
        </p>
      </div>
    );
  }

  const payers = gap.lines
    .map((p) => ({ p, out: lines.filter((l) => l.fromParticipantId === p.participantId && l.toKind !== 'TAKE_BACK') }))
    .filter((x) => x.out.length > 0);
  const receivers = gap.lines
    .map((p) => ({
      p,
      in: lines.filter((l) => l.toKind === 'PARTICIPANT' && l.toParticipantId === p.participantId),
      back: lines.filter((l) => l.toKind === 'TAKE_BACK' && l.fromParticipantId === p.participantId),
    }))
    .filter((x) => x.in.length > 0 || x.back.length > 0);

  return (
    <div data-testid="equal-settle" className="mt-4">
      <h3 className="mb-2 text-sm font-semibold text-foreground">{t('equal.settleTitle')}</h3>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2.5">
        {payers.map(({ p, out }) => (
          <div
            key={`pays-${p.participantId}`}
            data-testid="payer-card"
            data-participant={p.participantId}
            className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-muted p-3"
          >
            <bdi className="truncate text-sm font-semibold text-foreground">{t('equal.pays', { name: p.name })}</bdi>
            {out.map((l, i) => (
              <PaymentLine key={i} testId="payer-line" kind={l.toKind} value={l.amountEgp}>
                {l.toKind === 'FREIGHT'
                  ? t.rich('equal.lineFreight', { owed: owedTag })
                  : l.toKind === 'COST'
                    ? t('equal.lineCost')
                    : t('equal.lineTo', { name: l.toName ?? '' })}
              </PaymentLine>
            ))}
            <div
              data-testid="payer-total"
              className="flex justify-between gap-2 border-t border-border pt-1.5 text-sm font-semibold text-foreground"
            >
              <span>{t('equal.total')}</span>
              <Money value={Math.abs(num(p.differenceEgp))} className="tabular-nums" />
            </div>
          </div>
        ))}
        {receivers.map(({ p, in: from, back }) => (
          <div
            key={`gets-${p.participantId}`}
            data-testid="receiver-card"
            data-participant={p.participantId}
            className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-over-soft/60 p-3"
          >
            <bdi className="truncate text-sm font-semibold text-foreground">
              {from.length > 0 ? t('equal.gets', { name: p.name }) : t('equal.takesBackTitle', { name: p.name })}
            </bdi>
            {from.map((l, i) => (
              <PaymentLine key={i} testId="receiver-line" kind={l.toKind} value={l.amountEgp}>
                {t('equal.lineFrom', { name: l.fromName })}
              </PaymentLine>
            ))}
            {back.map((l, i) => (
              <PaymentLine key={`b${i}`} testId="receiver-line" kind={l.toKind} value={l.amountEgp}>
                {l.fromParticipantType === 'CORE_PARTNER' ? t('equal.lineBackToAccount') : t('equal.lineTakeBack')}
              </PaymentLine>
            ))}
            <div className="flex justify-between gap-2 border-t border-border pt-1.5 text-sm text-foreground">
              <span className="text-muted-foreground">{t('equal.thenEven')}</span>
              <Money value={p.shareEgp} className="tabular-nums" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PaymentLine({
  testId,
  kind,
  value,
  children,
}: {
  testId: string;
  kind: SettleUpLine['toKind'];
  value: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} data-kind={kind} className="flex justify-between gap-2 text-sm">
      <span className="min-w-0 text-muted-foreground">{children}</span>
      <Money value={value} className="shrink-0 tabular-nums text-foreground" />
    </div>
  );
}

/** Column titles over a section's rows — on a computer; a phone labels each value instead. */
function ColumnHeads({ cols, rowClass = ROW }: { cols: string[]; rowClass?: string }) {
  return (
    <div className={cn(rowClass, 'hidden bg-muted/50 py-2 text-xs font-medium text-muted-foreground md:grid')} aria-hidden="true">
      {cols.map((c) => (
        <span key={c}>{c}</span>
      ))}
    </div>
  );
}

function StatusPill({ short, children }: { short: boolean; children: ReactNode }) {
  return (
    <span
      data-testid="share-status"
      data-short={short ? 'true' : 'false'}
      className={cn(
        'inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        short ? 'bg-destructive/10 text-destructive' : 'bg-success/10 text-success',
      )}
    >
      {children}
    </span>
  );
}

/**
 * Equal shares drawn from the accounts — the old panel's Contribute box, in a
 * dialog. The total starts at what the partners still have to give of their
 * shares; once typed, a refetch never overwrites it (CLAUDE.md §0). A partner
 * this cycle cannot draw enough for stops it; the server decides anyway.
 */
function ContributeDialog({ data, onClose, onDone }: { data: AccountFunding; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('fundingCard');
  const ta = useTranslations('accounts');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { formatNumber, formatMoney } = useNumberFormat();
  const { addToast } = useToast();
  const [typedTotal, setTypedTotal] = useState<string | null>(null);
  const total = typedTotal ?? (num(data.shares.stillEgp) > 0 ? data.shares.stillEgp : '');
  const { shares } = splitAcrossPartners(num(total), 0, data.partners.length);
  const rows = data.partners.map((p, i) => {
    const share = shares[i] ?? 0;
    return { ...p, share, after: Math.round((num(p.availableEgp) - share) * 100) / 100 };
  });
  const someoneShort = rows.some((r) => r.after < 0);

  const { pending, refusal, setRefusal, send } = useDialogSend(ta('contributeFailed'));
  const canSubmit = num(total) > 0 && rows.length > 0 && !someoneShort && !pending;

  return (
    <Dialog
      title={t('contributeThirds', { count: data.partners.length })}
      subtitle={data.code}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'contribute-dialog' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        void send(async () => {
          const res: { totalEgp: string } = await api
            .post(`/cycles/${data.cycleId}/account-contributions`, { totalEgp: num(total) })
            .then((r) => r.data.data ?? r.data);
          addToast(ta('contributed', { total: formatNumber(num(res.totalEgp), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }), 'success');
          onDone();
        });
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogSave
            disabled={!canSubmit}
            pending={pending}
            label={num(total) > 0 ? `${ta('contribute')} ${formatMoney(num(total))}` : ta('contribute')}
          />
        </>
      }
      bodyClassName="space-y-4"
    >
      <BigAmountField
        id="contribute-total"
        name="totalEgp"
        label={ta('totalToContribute')}
        value={total}
        onChange={(v) => {
          setTypedTotal(v);
          setRefusal(null);
        }}
        currency="EGP"
        placeholder={tph('money')}
      />
      <div>
        <QtyHeading label={ta('eachShare')} />
        <QtyList>
          {rows.map((r) => (
            <li key={r.partnerUserId} data-testid="contribute-row" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3.5 py-3">
              <span className="min-w-0">
                <bdi className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{r.name}</bdi>
                <span className="block text-xs text-muted-foreground">
                  {ta('colAvailable')}:{' '}
                  <span data-testid="contribute-available" className="tabular-nums">
                    <Money value={r.availableEgp} />
                    {num(r.elsewhereEgp) > 0 && (
                      <span className="block">{ta.rich('heldElsewhere', { amount: () => <Money value={r.elsewhereEgp} /> })}</span>
                    )}
                  </span>
                </span>
              </span>
              <span className="ms-auto text-end">
                <span data-testid="contribute-share" className="block text-sm font-semibold tabular-nums text-foreground">
                  <Money value={r.share} />
                </span>
                {r.after < 0 ? (
                  <span data-testid="contribute-short" className="block text-xs text-destructive">
                    {ta.rich('short', { amount: () => <Money value={-r.after} /> })}
                  </span>
                ) : (
                  <span data-testid="contribute-after" className="block text-xs text-muted-foreground">
                    {ta('colAfter')} <Money value={r.after} className="tabular-nums text-success" />
                  </span>
                )}
              </span>
            </li>
          ))}
        </QtyList>
      </div>
      <EffectPanel className="sm:min-h-0">
        {someoneShort && <p className="font-medium text-destructive">{ta('someoneShort')}</p>}
        <p className="text-xs text-muted-foreground">{ta('noNegative')}</p>
      </EffectPanel>
      <DialogAlert message={refusal} />
    </Dialog>
  );
}

/**
 * The agreed profit split (§8): a percentage for every participant, adding
 * up to 100, or none — then profit follows the contributions. Settling
 * refuses a partial one or one off 100 (`PARTIAL_CUSTOM_SPLIT`,
 * `SPLIT_NOT_100`), so Save waits for one of the two. It opens on what is
 * recorded; saved whole through `PUT /cycles/:id/split`, which refuses the
 * same two at save time and writes all of it or none (2026-10-27).
 */
function SplitDialog({
  cycleId,
  code,
  participants,
  onClose,
  onSaved,
}: {
  cycleId: string;
  code: string;
  participants: AccountFunding['participants'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('fundingCard');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const codeLabel = useCodeLabel();
  const { formatNumber } = useNumberFormat();
  const { addToast } = useToast();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(participants.map((p) => [p.participantId, p.customProfitPct === null ? '' : String(num(p.customProfitPct))])),
  );
  const filled = participants.filter((p) => values[p.participantId]?.trim());
  const totalCents = filled.reduce((s, p) => s + Math.round(num(values[p.participantId]) * 100), 0);
  const cleared = filled.length === 0;
  const valid = cleared || (filled.length === participants.length && totalCents === 10000);

  const { pending, refusal, setRefusal, send } = useDialogSend(t('splitFailed'));

  return (
    <Dialog
      title={t('changeSplit')}
      subtitle={code}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'split-dialog' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        void send(async () => {
          // The whole split in one request (§8, 2026-10-27): the server checks it
          // adds to 100, or is none, and saves all of it or nothing.
          await api.put(`/cycles/${cycleId}/split`, {
            split: participants.map((p) => {
              const raw = values[p.participantId]?.trim() ?? '';
              return { participantId: p.participantId, customProfitPct: raw === '' ? null : num(raw) };
            }),
          });
          addToast(t('splitSaved'), 'success');
          onSaved();
        });
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogSave disabled={!valid} pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <div>
        <QtyHeading
          label={t('splitEach')}
          action={{
            label: t('splitByContributionAction'),
            testId: 'split-clear',
            onClick: () => {
              setValues(Object.fromEntries(participants.map((p) => [p.participantId, ''])));
              setRefusal(null);
            },
          }}
        />
        <QtyList>
          {participants.map((p) => (
            <li key={p.participantId} className="flex items-center justify-between gap-3 px-3.5 py-3">
              <label htmlFor={`split-${p.participantId}`} className="min-w-0 flex-1">
                <bdi className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{p.name}</bdi>
                <span className="block text-xs text-muted-foreground">{codeLabel('role', p.participantType)}</span>
              </label>
              <span className="inline-flex shrink-0 items-center gap-1.5">
                <span className="w-24">
                  <MoneyInput
                    id={`split-${p.participantId}`}
                    data-field={`split-${p.participantId}`}
                    value={values[p.participantId] ?? ''}
                    placeholder={p.profitPct === null ? tph('percent') : formatNumber(num(p.profitPct), { maximumFractionDigits: 2 })}
                    onChange={(raw) => {
                      setValues((prev) => (prev[p.participantId] === raw ? prev : { ...prev, [p.participantId]: raw }));
                      setRefusal(null);
                    }}
                    className={popupInputClass}
                  />
                </span>
                <span className="text-xs text-muted-foreground" aria-hidden="true">%</span>
              </span>
            </li>
          ))}
        </QtyList>
      </div>
      <EffectPanel className="sm:min-h-0">
        {!cleared && <EffectBar parts={[{ value: totalCents, tone: valid ? 'good' : 'bad' }]} total={10000} />}
        <p data-testid="split-total" className={valid ? 'text-foreground' : 'text-destructive'}>
          {cleared ? t('splitWillFollow') : t('splitTotal', { total: formatNumber(totalCents / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}
        </p>
        <p className="text-xs text-muted-foreground">{t('splitDialogHint')}</p>
      </EffectPanel>
      <DialogAlert message={refusal} />
    </Dialog>
  );
}

/**
 * The card before its figures arrive, traced from it (LEARNINGS "Loading
 * states"): the title and target, the put-in-so-far line and its bar, three
 * partner rows, the contributions heading with three rows and the buttons,
 * then the split's two lines.
 */
/** The column titles' place, on a computer, as the real rows have it. */
function HeadsSkeleton() {
  return (
    <div className={cn(ROW, 'hidden py-1.5 md:grid')}>
      {repeat(4, (i) => (
        <SkeletonText key={i} size="xs" className="w-16" />
      ))}
    </div>
  );
}

export function FundingCardSkeleton() {
  return (
    <section data-testid="funding-card-loading" className="overflow-hidden rounded-xl border border-t-[3px] border-border bg-card">
      <SkeletonRegion testId="funding-card-skeleton">
        <div className="px-5 pb-5 pt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <FundingTitle />
            <SkeletonText size="sm" className="w-44" />
          </div>
          <div className="mt-4 space-y-2 rounded-xl border border-border/80 bg-background/60 p-4">
            <SkeletonText size="base" className="w-64 max-w-full" />
            <Skeleton className="h-2.5 w-full rounded-full" />
          </div>
          <SkeletonText size="xs" className="mt-4 mb-2 w-40" />
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border/80 bg-card">
            <HeadsSkeleton />
            {repeat(3, (i) => (
              <div key={i} data-testid="skeleton-row" className={ROW}>
                <SkeletonText size="base" className="w-20" />
                <SkeletonText size="sm" className="w-24 justify-self-end md:justify-self-start" />
                <SkeletonText size="xs" className="w-20" />
                <SkeletonText size="xs" className="w-16 justify-self-end md:justify-self-start" />
              </div>
            ))}
          </div>
          <SkeletonText size="sm" className="mt-3 w-32" />
        </div>
        <div className="border-t border-border bg-background/40 px-5 py-5">
          <SkeletonText size="xs" className="mb-2 w-72 max-w-full" />
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border/80 bg-card">
            <HeadsSkeleton />
            {repeat(3, (i) => (
              <div key={i} data-testid="skeleton-row" className={ROW}>
                <SkeletonText size="base" className="w-20" />
                <SkeletonText size="sm" className="w-24 justify-self-end md:justify-self-start" />
                <SkeletonText size="sm" className="hidden w-24 md:block" />
                <Skeleton className="col-span-2 h-5 w-32 justify-self-start rounded-full md:col-span-1" />
              </div>
            ))}
          </div>
          <SkeletonText size="xs" className="mt-3 w-3/4" />
          <div className="mt-3 flex flex-wrap gap-2">
            <Skeleton className="h-8 w-48 rounded-lg" />
            <Skeleton className="h-8 w-36 rounded-lg" />
            <Skeleton className="h-8 w-32 rounded-lg" />
          </div>
        </div>
        <div className="space-y-3 border-t border-border px-5 py-4">
          <SkeletonText size="xs" className="w-24" />
          <SkeletonText size="sm" className="w-64 max-w-full" />
          <SkeletonText size="sm" className="w-56 max-w-full" />
        </div>
      </SkeletonRegion>
    </section>
  );
}
