'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { useAllRecords } from '@/lib/list-all';
import { splitAcrossPartners } from '@/lib/funding-split';
import { useDialogSend } from '@/lib/use-dialog-send';
import { FundingTitle } from './funding-summary';
import { moneyPeople } from './money-people';
import { MAIN_BUTTON, MoneyPersonCard, MoneyPersonSkeleton, QUIET_BUTTON, peopleGrid } from './money-person-card';
import {
  ExitInvestorDialog, TakeMoneyDialog, TakeNotes, TakenCard, TakenCardSkeleton, useTakeMoney, type TakePerson,
} from './take-money-card';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/toast';
import { Money } from '@/components/ui/money';
import { ExchangeAmount } from '@/components/lenders/exchange-result';
import { MoneyInput } from '@/components/ui/money-input';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { BigAmountField, EffectBar, EffectPanel, QtyHeading, QtyList } from '@/components/ui/form-parts';
import { popupInputClass } from '@/components/ui/popup-fields';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { AlertTriangle, ChevronDown, History, Loader2, PencilLine, Plus, Scale, Wallet } from '@/components/ui/icons';
import { PartnerMoneyDialog } from '@/components/cycles/partner-money-dialog';
import { ExchangeBreakdownDialog, type ExchangeBreakdown } from '@/components/cycles/exchange-breakdown-dialog';
import {
  FundingTargetDialog,
  RecordAdvanceDialog,
  useRefreshAccounts,
  type AccountMovement,
} from '@/components/partners/account-dialogs';
import { useEqualAcross, type EqualAcrossCycle } from '@/components/partners/equal-shares-card';
import { AmountsDialog } from '@/components/cycles/amounts-form';
import { AddParticipantForm, type ParticipantCandidate } from '@/components/cycles/add-participant-form';
import { FundingNote, lenderList, type FundingTotals } from '@/components/cycles/funding-note';

/**
 * The cycle's Money tab — "One card per partner" (owner 2026-12-27, from a
 * mockup). Funding, equal shares and taking money were three long cards that
 * each listed the same people; now each person has one card with all of it
 * (BUSINESS_LOGIC §8). It re-arranges what was there and adds no money rule.
 *
 * Top to bottom:
 *
 * 1. **Put in so far** — everything put into the cycle, against the target
 *    when one is set, else against the cost to fund, and what records more.
 * 2. **A card per person** (`MoneyPersonCard`) — the partners, then the
 *    investors, then anyone else who paid: put in against their share, and
 *    what they can take now. How the shares are worked out is under a "how".
 * 3. **Payments to make it equal**, when the split is equal and the money is not.
 * 4. **The exchange difference** on repaying a friend, and why.
 * 5. **The profit split and who is on the cycle.**
 * 6. **What has been taken** (`TakenCard`), with its undo.
 *
 * Every figure is the server's (`GET /cycles/:id/account-funding` and
 * `/take`), one definition each: put in by `putInSoFar`, shares by
 * `contributionShares`, the exchange difference by `exchangeDifferenceEgp`
 * (the settlement's) and its parts by `profitShareOf`, the split line from
 * `profitSplitView`.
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
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50 sm:min-h-0';
const CARD = 'rounded-xl border border-border bg-card p-4 sm:p-5';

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
  const tacross = useTranslations('equalAcross');
  const tcy = useTranslations('cycles');
  const tc = useTranslations('common');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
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
  /** What Even up filled in, taken when it was pressed so a refetch never moves it. */
  const [evening, setEvening] = useState<Record<string, string> | null>(null);
  const [changingSplit, setChangingSplit] = useState(false);
  const [adding, setAdding] = useState(false);
  /** The partner whose Details are open (owner 2026-11-14), with their equal share when there is one. */
  const [details, setDetails] = useState<{ partnerUserId: string; name: string; shareEgp?: string } | null>(null);
  const [taking, setTaking] = useState<TakePerson | null>(null);
  const [exiting, setExiting] = useState<TakePerson | null>(null);

  const funding = useQuery<AccountFunding>({
    queryKey: ['account-funding', cycle.id],
    queryFn: () => api.get(`/cycles/${cycle.id}/account-funding`).then((r) => r.data.data ?? r.data),
    enabled: canRead,
  });
  const take = useTakeMoney(cycle.id);
  const across = useEqualAcross();
  const canTake = useCan('takeMoney.take');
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
    void queryClient.invalidateQueries({ queryKey: ['partner-accounts'] });
    // The same card says what each one can take, by the split and the contributions just changed.
    void queryClient.invalidateQueries({ queryKey: ['take-money', cycle.id] });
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
    setEvening(null);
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

  if (!canRead && !take.canRead) return null;
  if (funding.isLoading) return <FundingCardSkeleton />;
  const data = !funding.isError && funding.data?.putIn && funding.data.shares ? funding.data : undefined;

  const people = moneyPeople(data, take.view);
  // One scale for every bar: the largest of anyone's share or what they put in.
  const scale = Math.max(
    0,
    ...people.map((p) =>
      Math.max(
        num(p.equal?.shareEgp ?? p.partner?.shareEgp),
        num(p.equal?.contributedEgp ?? p.putIn?.contributionEgp ?? p.participant?.contributionEgp),
      ),
    ),
  );
  const friends = data?.friends ?? null;
  const friendNames = friends ? lenderList(friends.names, locale) : '';
  const nothingToShare = num(data?.shares.partnersEgp) <= 0;
  const cards = people.length > 0 && (
    <ul data-testid="money-people" className={peopleGrid(people.length)}>
      {people.map((p) => (
        <MoneyPersonCard
          key={p.key}
          person={p}
          scale={scale}
          shareless={nothingToShare}
          friends={friendNames}
          takeLoading={take.isLoading}
          locked={!!take.view?.locked}
          canTake={canTake && !!take.view && !take.view.locked}
          onDetails={() => setDetails({ partnerUserId: p.userId!, name: p.name, shareEgp: p.equal?.shareEgp })}
          onTake={setTaking}
          onExit={setExiting}
        />
      ))}
    </ul>
  );
  const takeParts = (
    <>
      {taking && take.view && (
        <TakeMoneyDialog
          cycleId={cycle.id}
          code={take.view.cycleCode}
          // Someone paid out and removed takes nothing more (§8, 2026-11-27).
          people={take.view.people.filter((p) => !p.exit)}
          defaultPerson={taking.userId}
          onClose={() => setTaking(null)}
        />
      )}
      {exiting?.participantId && (
        <ExitInvestorDialog cycleId={cycle.id} participantId={exiting.participantId} name={exiting.name} onClose={() => setExiting(null)} />
      )}
    </>
  );

  if (!data) {
    return (
      <div className="space-y-4">
        {canRead && (
          <section data-testid="funding-card-error" className={CARD}>
            <FundingTitle />
            <EmptyState
              size="compact"
              icon={AlertTriangle}
              title={ta('fundingLoadFailed')}
              action={{ label: ta('retry'), onClick: () => void funding.refetch() }}
              className="text-destructive"
            />
          </section>
        )}
        <TakeNotes view={take.view} />
        {cards}
        <TakenCard cycleId={cycle.id} take={take} />
        {takeParts}
      </div>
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

  // ── 1. Put in so far ──────────────────────────────────────────────────
  const target = data.target;
  // "Put in" on each card is what went into this cycle's capital (owner 2026-12-02); money still in a
  // running account is a line of its own there. The figure on top counts what is tied to this cycle too.
  const capitalIn = Math.round(data.putIn.byPartner.reduce((sum, r) => sum + num(r.contributionEgp), 0) * 100) / 100;
  const leftForCycle = Math.round(data.putIn.byPartner.reduce((sum, r) => sum + num(r.undrawnAdvancesEgp), 0) * 100) / 100;

  // ── 2. Contributions ──────────────────────────────────────────────────
  const count = data.partners.length;
  // Nothing for "Contribute equal thirds" to do (owner 2026-10-27): the shares are
  // as agreed, or there is a share to give and every partner has already given it.
  // With nothing to share yet it stays — advances can still be drawn in.
  const contributeDone = !!data.shares.agreed || (!nothingToShare && num(data.shares.stillEgp) <= 0);
  const hasInvestors = data.participants.some((p) => p.participantType !== 'CORE_PARTNER');
  const canSplit =
    partners.length > 0 &&
    num(totals?.cycleCostEgp ?? totals?.landedEgp) + num(totals?.transferredInEgp) + num(totals?.carriedInEgp) > 0;
  // A friend paid towards it and the partners entered their shares: say that
  // those shares are what each repays him (owner 2026-10-19).
  const lenderPaid = num(totals?.lenderFinancedEgp);
  // What the money is measured against: the target, else what the cycle costs to fund. On a cycle a
  // friend paid for neither is what the partners still owe it, so the figure stands alone.
  const paid = num(target ? data.putIn.inTargetCurrency : data.putIn.totalEgp);
  const needed = target
    ? num(target.amount)
    : data.shares.basis === 'COST_TO_FUND' && !friends && lenderPaid <= 0
      ? num(data.shares.ofEgp)
      : 0;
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

  const equal = data.equalShares ?? null;
  // Counted with other cycles, the partners level over all of them, not inside this one (owner 2026-12-28).
  const acrossCycle =
    across.data && across.data.cycles.length > 1 ? across.data.cycles.find((c) => c.cycleId === cycle.id) : undefined;
  const canEvenUp = canEdit && !!acrossCycle && num(acrossCycle.stillToPayEgp) > 0;
  const agreedHeading = nothingToShare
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
        );

  return (
    <section data-testid="funding-card" aria-label={ta('fundingTitle')} className="space-y-4">
      {/* ── 1. Put in so far ──────────────────────────────────────────── */}
      <div data-testid="funding-paid" className={cn(CARD, 'space-y-4')}>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div>
            <h2 className="text-sm font-semibold text-muted-foreground">{t('card.soFar')}</h2>
            <p
              data-testid={target ? 'paid-of-target' : 'paid-so-far'}
              className="font-display text-4xl leading-tight font-extrabold tabular-nums text-foreground sm:text-[2.75rem]"
            >
              <Money value={paid} currency={target?.currency} currencyClassName={STAT_CURRENCY} />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canContribute && !contributeDone && (
              <button
                type="button"
                onClick={() => setContributing(true)}
                disabled={!!accountsReason || count === 0}
                title={accountsReason}
                data-testid="contribute-thirds"
                className={QUIET_BUTTON}
              >
                <Wallet aria-hidden="true" className="size-4" /> {t('contributeThirds', { count })}
              </button>
            )}
            {canEdit && participants.length > 0 && (
              <button
                type="button"
                onClick={() => setEnteringAmounts(true)}
                disabled={!!lockReason}
                title={lockReason}
                data-testid="enter-amounts"
                className={QUIET_BUTTON}
              >
                <PencilLine aria-hidden="true" className="size-4" /> {tcy('fundingEnterAmounts')}
              </button>
            )}
            {canEdit && canSplit && (
              <button
                type="button"
                onClick={() => splitEqually.mutate()}
                disabled={splitEqually.isPending || !!lockReason}
                title={lockReason ?? t('splitByHandHint')}
                data-testid="split-equally"
                className={QUIET_BUTTON}
              >
                {splitEqually.isPending ? <Loader2 className="size-4 animate-spin" /> : <Scale aria-hidden="true" className="size-4" />}
                {tcy('splitEqually')}
              </button>
            )}
            {canEvenUp && (
              <button
                type="button"
                onClick={() => setEvening(Object.fromEntries(acrossCycle!.evenUp.map((l) => [l.participantId, l.contributionEgp])))}
                disabled={!!lockReason}
                title={lockReason ?? tacross('evenUpHint')}
                data-testid="even-up"
                className={QUIET_BUTTON}
              >
                <Scale aria-hidden="true" className="size-4" /> {tacross('evenUp')}
              </button>
            )}
            {canAdvance && (
              <button
                type="button"
                onClick={() => setAdvancing(true)}
                disabled={!!accountsReason}
                title={accountsReason}
                data-testid="record-advance"
                className={MAIN_BUTTON}
              >
                <Plus aria-hidden="true" className="size-4" /> {t('recordWhatIPaid')}
              </button>
            )}
          </div>
        </div>

        {needed > 0 && <Needed paid={paid} needed={needed} currency={target?.currency ?? 'EGP'} target={!!target} />}
        {leftForCycle > 0 && (
          <p data-testid="paid-breakdown" className="text-xs text-muted-foreground">
            {t.rich('putInBreakdown', {
              capital: () => <Money value={capitalIn} className="font-medium text-foreground" />,
              left: () => <Money value={leftForCycle} className="font-medium text-foreground" />,
            })}
          </p>
        )}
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
        <div
          data-testid="funding-target"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-3 text-sm text-muted-foreground"
        >
          <span className="flex flex-wrap gap-x-2">
            {target
              ? ta.rich('target', { amount: () => <Money value={target.amount} currency={target.currency} className="font-semibold text-foreground" /> })
              : ta('noTarget')}
            {target && target.currency !== 'EGP' && (
              <span>{ta.rich('targetEgp', { rate: Number(target.fxRateToEgp), egp: () => <Money value={target.amountEgp} /> })}</span>
            )}
          </span>
          {canTarget && (
            <button
              type="button"
              onClick={() => setTargeting(true)}
              disabled={!!accountsReason}
              title={accountsReason}
              data-testid="edit-funding-target"
              className={linkButton}
            >
              <PencilLine aria-hidden="true" className="size-4" /> {target ? ta('changeTarget') : ta('setTarget')}
            </button>
          )}
        </div>
      </div>

      {/* ── 2. A card per person ──────────────────────────────────────── */}
      <div data-testid="funding-contributions" className="space-y-4">
        <div data-testid={equal ? 'equal-shares' : undefined} className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1">
            <h3 className="text-sm font-bold text-foreground">{equal ? t('equal.title') : agreedHeading}</h3>
            {equal && (
              <span data-testid="equal-basis" className="text-xs text-muted-foreground tabular-nums">
                {t.rich(EQUAL_BASIS[equal.basis], {
                  count: equal.lines.length,
                  n: String(equal.lines.length),
                  friends: friendNames || tcy('fundingNoteSomeLender'),
                  share: () => <Money value={equal.lines[0]?.shareEgp ?? '0'} />,
                  amount: () => <Money value={equal.ofEgp} />,
                })}
              </span>
            )}
          </div>
          <TakeNotes view={take.view} />
          {count === 0 && <p className={cn(CARD, 'text-sm text-warning')}>{tcy('noParticipantsYet')}</p>}
          {cards}
          <HowWorkedOut>
            {equal && <p data-testid="equal-legend">{t('equal.legend')}</p>}
            <p>{equal ? t('equal.hint') : t('sharesHint')}</p>
          </HowWorkedOut>
        </div>
        {equal && (acrossCycle ? <AcrossPayments cycle={acrossCycle} /> : <EqualPayments gap={equal} />)}

        {/* Each one's share of the cycle (owner 2026-10-27): everyone on it, investors too, at the
            profit split's own percentages (`profitSplitView`) — never a second sum over the partners. */}
        {/* Not beside the equal shares (owner 2026-12-01: "this looks kinda wrong or confusing"):
            each card already shows the share, what they put in and the gap, and here unequal
            amounts each read "25%". */}
        {lenderPaid > 0 && coreTotal > 0 && !equal && (
          <div data-testid="repay-shares" className={cn(CARD, 'text-xs text-muted-foreground')}>
            <p className="text-sm font-semibold text-foreground">
              {hasInvestors
                ? t('sharesOfCycle', { lenders: lenderList(lenderNames, locale) || tcy('fundingNoteSomeLender') })
                : tcy(fullyLent ? 'repayShares' : 'repaySharesPartial', {
                    lenders: lenderList(lenderNames, locale) || tcy('fundingNoteSomeLender'),
                  })}
            </p>
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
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
      </div>

      {/* ── 3. Profit split and who is on the cycle ───────────────────── */}
      <div data-testid="funding-split" className={CARD}>
        <h3 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{t('profitHeading')}</h3>
        <div className="mt-2 divide-y divide-border">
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
                <PencilLine aria-hidden="true" className="size-4" /> {t('changeSplit')}
              </button>
            )}
          </div>
          {data.profitSplit.problem && (
            <p data-testid="profit-split-problem" className="py-2 text-xs text-destructive">{t('splitProblem')}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-2.5">
            <p data-testid="on-cycle" className="min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">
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
                <Plus aria-hidden="true" className="size-4" /> {t('addInvestor')}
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

      {/* ── 4. What has been taken ────────────────────────────────────── */}
      <TakenCard cycleId={cycle.id} take={take} />

      {takeParts}
      {details && (
        <PartnerMoneyDialog
          cycleId={data.cycleId}
          cycleCode={data.code}
          partnerUserId={details.partnerUserId}
          name={details.name}
          shareEgp={details.shareEgp}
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
      {(enteringAmounts || evening) && (
        <AmountsDialog
          start={evening ?? undefined}
          hint={evening ? tacross('evenUpHint') : undefined}
          code={data.code}
          participants={participants}
          toFund={toFund}
          nameOf={participantName}
          roleOf={(p: CardParticipant) => codeLabel('role', p.participantType)}
          onClose={() => {
            setEnteringAmounts(false);
            setEvening(null);
          }}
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
    <div className={cn(CARD, 'text-sm text-muted-foreground')}>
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
          className="inline-flex cursor-pointer items-center gap-1 align-bottom font-semibold whitespace-nowrap text-primary hover:underline"
        >
          <History aria-hidden="true" className="size-4" /> {t('exchangeDetails.how')}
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

const EQUAL_BASIS = {
  TARGET: 'equal.basisTarget',
  REPAID: 'equal.basisRepaid',
  PUT_IN: 'equal.basisPutIn',
  COST_TO_FUND: 'equal.basisCost',
} as const;

/** How much of what the cycle needs is in: the bar, and what is still to go. */
function Needed({ paid, needed, currency, target }: { paid: number; needed: number; currency: string; target: boolean }) {
  const t = useTranslations('fundingCard');
  const { formatNumber } = useNumberFormat();
  // Rounded down, so it never reads 100% with a piastre to go.
  const pct = Math.min(100, Math.max(0, Math.floor((paid / needed) * 1000) / 10));
  const need = () => <Money value={needed} currency={currency} className="text-foreground" />;
  return (
    <div className="space-y-2">
      <div
        data-testid="funding-progress"
        className="h-3 overflow-hidden rounded-md bg-muted"
        role="progressbar"
        aria-label={t('card.soFar')}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={cn('h-full', paid >= needed ? 'bg-success' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </div>
      <p data-testid="funding-needed" className="text-sm text-muted-foreground tabular-nums">
        {paid >= needed
          ? t.rich(target ? 'card.targetIn' : 'card.needIn', { need })
          : t.rich(target ? 'card.ofTarget' : 'card.ofNeed', {
              pct: () => <bdi dir="ltr">{formatNumber(pct, { maximumFractionDigits: 1 })}%</bdi>,
              need,
              left: () => <Money value={needed - paid} currency={currency} className="text-foreground" />,
            })}
      </p>
    </div>
  );
}

/** The long explanations, one tap away. */
function HowWorkedOut({ children }: { children: ReactNode }) {
  const t = useTranslations('fundingCard');
  return (
    <Collapsible className="px-1">
      <CollapsibleTrigger
        data-testid="shares-how"
        className="group inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground sm:min-h-0"
      >
        {t('card.how')}
        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-1.5 pt-1.5 text-xs text-muted-foreground">{children}</CollapsibleContent>
    </Collapsible>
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
      <div data-testid="equal-settle">
        <p data-testid="equal-all-even" className="px-1 text-sm text-muted-foreground">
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
    <div data-testid="equal-settle" className={CARD}>
      <h3 className="apex-heading mb-3 text-xl leading-tight font-extrabold text-foreground">{t('equal.settleTitle')}</h3>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2.5">
        {payers.map(({ p, out }) => (
          <div
            key={`pays-${p.participantId}`}
            data-testid="payer-card"
            data-participant={p.participantId}
            className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-muted p-3"
          >
            <bdi className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{t('equal.pays', { name: p.name })}</bdi>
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
            className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-over-soft/60 p-3"
          >
            <bdi className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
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

/** Who pays what this cycle still needs, so all are level over every cycle they share (§8, owner 2026-12-28). */
function AcrossPayments({ cycle }: { cycle: EqualAcrossCycle }) {
  const t = useTranslations('equalAcross');
  if (num(cycle.stillToPayEgp) <= 0)
    return (
      <p data-testid="across-paid" className="px-1 text-sm text-muted-foreground">
        {t('cyclePaid')}
      </p>
    );
  return (
    <div data-testid="across-payments" className={CARD}>
      <h3 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{t('payTitle')}</h3>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">
        {t.rich('payHint', { amount: () => <Money value={cycle.stillToPayEgp} className="font-semibold text-foreground" /> })}
      </p>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2.5">
        {cycle.evenUp.map((l) => (
          <div key={l.participantId} data-testid="across-payer" className="min-w-0 rounded-xl bg-muted p-3">
            <dt className="text-sm text-muted-foreground [overflow-wrap:anywhere]"><bdi>{l.name}</bdi></dt>
            <dd className="mt-1 font-semibold text-foreground tabular-nums"><Money value={l.addEgp} /></dd>
          </div>
        ))}
      </dl>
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
          <DialogPrimary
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
          <DialogPrimary disabled={!valid} pending={pending} label={tc('save')} />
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

/** The tab before its figures arrive: the figure on top with its bar, three people's cards, the profit split and what was taken. */
export function FundingCardSkeleton() {
  return (
    <section data-testid="funding-card-loading">
      <SkeletonRegion testId="funding-card-skeleton" className="space-y-4">
        <div className={cn(CARD, 'space-y-4')}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-2">
              <SkeletonText className="w-24" />
              <Skeleton className="h-10 w-56 max-w-full" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-10 w-32 rounded-lg" />
              <Skeleton className="h-10 w-32 rounded-lg" />
              <Skeleton className="h-10 w-40 rounded-lg" />
            </div>
          </div>
          <Skeleton className="h-3 w-full rounded-md" />
          <SkeletonText className="w-64 max-w-full" />
        </div>
        <div className={peopleGrid(3)}>
          {repeat(3, (i) => (
            <MoneyPersonSkeleton key={i} />
          ))}
        </div>
        <div className={cn(CARD, 'space-y-3')}>
          <SkeletonText className="w-28" />
          <SkeletonText className="w-64 max-w-full" />
          <SkeletonText className="w-56 max-w-full" />
        </div>
        <TakenCardSkeleton />
      </SkeletonRegion>
    </section>
  );
}
