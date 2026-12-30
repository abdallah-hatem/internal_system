'use client';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';

import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import {
  ArrowRight,
  Route,
  TrendingUp,
  Wallet,
  Clock,
  Hourglass,
  Download,
  Landmark,
  Users,
} from '@/components/ui/icons';
import { EqualSharesCard } from '@/components/partners/equal-shares-card';
import { RunningCostsSection } from '@/components/partners/running-costs-section';
import { PartnerAccountsSection, usePartnerAccounts } from '@/components/partners/partner-accounts-section';
import { PayoutHistory, payoutAmount, type PartnerPayout } from '@/components/partners/payout-history';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { downloadCsv, datedFilename } from '@/lib/export-csv';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { useDateFormat } from '@/lib/dates';
import { useListAddress } from '@/lib/list-address';
import { SummaryStrip, type SummaryCard } from '@/components/ui/summary-strip';
import { STAT_CURRENCY, signTone } from '@/components/ui/stat-head';
import { Money } from '@/components/ui/money';
import { cn } from '@/lib/utils';
import { ListToolbar } from '@/components/ui/list-toolbar';

// ─── Types ────────────────────────────────────────────────────────────
interface PartnerCycle {
  id: string;
  code: string;
  status: string;
  contributionEgp: number;
  /** Put in so far on this cycle: his contribution + his advances on it not yet drawn (§8). */
  putInEgp?: number;
  undrawnAdvancesEgp?: number;
  profitShareEgp: number;
  accruedProfitEgp: number;
  /** Paid out and taken off the cycle before it settled (§8, 2026-11-27). */
  exitedOn?: string | null;
  exitPaidEgp?: number | null;
}

interface Participation {
  id: string;
  email: string;
  role: string;
  status?: string;
  displayName: string | null;
  cycleCount: number;
  openCycleCount: number;
  contributedEgp: number;
  /** Put in so far, over his cycles: capital + advances paid for a cycle and not yet drawn (§8, 2026-10-28). */
  putInEgp?: number;
  undrawnAdvancesEgp?: number;
  returnedEgp: number;
  profitShareEgp: number;
  accruedProfitEgp: number;
  atRiskEgp: number;
  /** Running costs his payouts have taken (§8, L7). */
  runningCostsEgp?: number;
  /** Each payout, line by line (§8, L7). */
  payouts?: PartnerPayout[];
  cycles: PartnerCycle[];
}

function putInOf(x: { putInEgp?: number; contributedEgp?: number; contributionEgp?: number }) {
  return x.putInEgp ?? x.contributedEgp ?? x.contributionEgp ?? 0;
}

/** A money figure kept a left-to-right run inside a sentence in either language (§11). */
function isolate(money: string) {
  return `\u2066${money}\u2069`;
}

export default function PartnersPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('partners');
  const tc = useTranslations('common');
  // The search and the partner open are in the address (owner 2026-12-30).
  const address = useListAddress({ filters: { partner: 'partner' } });
  const select = (id: string | null) => address.set('partner', id);
  const accounts = usePartnerAccounts();
  const balances = new Map(accounts.data?.map((a) => [a.partnerUserId, Number(a.balanceEgp)]));

  const { search, setSearch, clear } = address;

  /**
   * One call carrying the money, not the plain user list.
   *
   * The page used to read /users and count `cyclePartnerEntries`, a relation
   * that endpoint never includes — so every partner showed "0 Cycles" however
   * many they had funded. This endpoint does the aggregation server-side, where
   * the settlement lines are.
   */
  const {
    data: people = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['users', 'participation'],
    queryFn: () => api.get('/users/participation').then((r) => r.data.data ?? r.data),
  });

  // ── Derived ───────────────────────────────────────────────────────
  const list: Participation[] = Array.isArray(people) ? people : [];

  const filtered = list.filter((u) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      u.email?.toLowerCase().includes(q) ||
      u.displayName?.toLowerCase().includes(q) ||
      u.role?.toLowerCase().includes(q) ||
      codeLabel('role', u.role).toLowerCase().includes(q)
    );
  });

  const corePartners = filtered.filter((u) => u.role === 'CORE_PARTNER');
  const tempInvestors = filtered.filter((u) => u.role === 'TEMP_INVESTOR');

  const current = filtered.find((p) => p.id === address.get('partner'));
  const exported = current ? [current] : filtered;
  const change = (id: string | null) => {
    select(id);
    const picker = document.getElementById('partner-picker');
    picker?.scrollIntoView?.({ block: 'nearest' });
    const button = document.getElementById('partner-choice-' + (id ?? 'all'));
    (button ?? document.getElementById('partner-choice-all'))?.focus({ preventScroll: true });
  };
  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      <PhoneCluster className="space-y-5">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-extrabold text-foreground">{t('title')}</h1>
        {/* One row per participation rather than per person: a partner on four
            cycles is four lines, which is what anyone checking the figures
            against a cycle needs. The per-person totals are the sum. */}
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              datedFilename('partners'),
              exported.flatMap<{ person: Participation; cycle: PartnerCycle | null }>((p) =>
                p.cycles.length > 0 ? p.cycles.map((c) => ({ person: p, cycle: c })) : [{ person: p, cycle: null }],
              ),
              [
                { header: t('name'), value: (r) => r.person.displayName ?? r.person.email },
                { header: t('email'), value: (r) => r.person.email },
                { header: t('role'), value: (r) => codeLabel('role', r.person.role) },
                { header: t('cycleHistory'), value: (r) => r.cycle?.code ?? '' },
                {
                  header: t('status'),
                  value: (r) => (r.cycle?.status ? codeLabel('cycleStatus', r.cycle.status) : ''),
                },
                // Both: put in so far is what agrees with the Funding card,
                // capital is what settlement hands back.
                { header: t('putInSoFar'), value: (r) => (r.cycle ? putInOf(r.cycle) : putInOf(r.person)) },
                { header: t('capitalIn'), value: (r) => r.cycle?.contributionEgp ?? r.person.contributedEgp },
                { header: t('profitEarned'), value: (r) => r.cycle?.profitShareEgp ?? r.person.profitShareEgp },
                { header: t('accrued'), value: (r) => r.cycle?.accruedProfitEgp ?? r.person.accruedProfitEgp },
              ],
            )
          }
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {tc('export')}
        </button>
      </div>
      </PhoneCluster>
      <PhoneSheet className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          id="partner-picker"
          role="group"
          aria-label={t('title')}
          className="flex min-w-0 flex-auto flex-wrap gap-2 lg:flex-1"
        >
          <button
            type="button"
            className={chip}
            id="partner-choice-all"
            onClick={() => change(null)}
            aria-pressed={!current}
          >
            <Users className="size-4" />
            {t('all')}
          </button>
          {isLoading && <SkeletonGroup className="flex flex-wrap gap-2">
            {repeat(3, (i) => <Skeleton key={i} className="h-10 w-28 rounded-full" />)}
          </SkeletonGroup>}
          {corePartners.map((p) => (
            <button
              key={p.id}
              type="button"
              id={'partner-choice-' + p.id}
              className={chip}
              onClick={() => change(p.id)}
              aria-pressed={current?.id === p.id}
            >
              <Avatar person={p} small />
              <bdi className="truncate">{nameOf(p)}</bdi>
            </button>
          ))}
        </div>
        <div className="w-full lg:w-72">
          <ListToolbar
            search={{
              value: search,
              onChange: (value) => {
                setSearch(value);
                select(null);
              },
              placeholder: t('search'),
            }}
          />
        </div>
      </div>
      {isError && (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          {t('loadFailed')}
          <button type="button" className="font-bold underline" onClick={() => void refetch()}>
            {t('retry')}
          </button>
        </div>
      )}
      {accounts.isError && accounts.canRead && !current && (
        <p role="alert" className="text-sm text-destructive">
          {tc('error')}{' '}
          <button type="button" className="underline" onClick={() => void accounts.refetch()}>
            {t('retry')}
          </button>
        </p>
      )}
      {isLoading && (
        <>
          <SummaryStrip
            isLoading
            max={4}
            skeletonCount={4}
            skeletonSubject={false}
            cards={[]}
            label={t('totalsTitle')}
          />
          <SkeletonGroup className="space-y-3">
            <SkeletonText size="lg" className="w-32" />
            <div className={grid}>
              {repeat(3, (i) => (
                <div key={i} data-testid="skeleton-row" className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                  <div className="flex items-center gap-3 border-b border-border p-4">
                    <Skeleton className="size-10 rounded-full" />
                    <div><SkeletonText className="w-28" /><SkeletonText size="xs" className="w-36" /></div>
                  </div>
                  <div className="space-y-3 p-4">
                    {repeat(4, (j) => (
                      <div key={j} className="flex justify-between gap-2">
                        <SkeletonText className="w-24" />
                        <SkeletonText className={j === 3 ? 'w-7' : 'w-16'} />
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between border-t border-border bg-muted/40 px-4 py-3">
                    <SkeletonText className="w-20" /><SkeletonText className="w-16" />
                  </div>
                </div>
              ))}
            </div>
          </SkeletonGroup>
        </>
      )}
      {!isLoading &&
        !isError &&
        (current ? (
          <Profile key={current.id} person={current} balance={balances.get(current.id)} />
        ) : filtered.length === 0 && search ? (
          <NoMatch onClear={clear} />
        ) : (
          <>
            {filtered.length > 0 && (
              <Position
                people={filtered}
                balance={
                  corePartners.length && corePartners.every((p) => balances.has(p.id))
                    ? corePartners.reduce((sum, p) => sum + balances.get(p.id)!, 0)
                    : undefined
                }
              />
            )}
            {!search && <EqualSharesCard />}
            {[corePartners, tempInvestors].map((group, i) =>
              group.length || !search ? (
                <section key={i} className="space-y-3">
                  <h2 className="flex items-center gap-2 text-lg font-bold">
                    {i ? t('investors') : t('partners')}
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                      {group.length}
                    </span>
                  </h2>
                  {group.length ? (
                    <div className={grid}>
                      {group.map((p) => (
                        <PersonCard key={p.id} person={p} balance={balances.get(p.id)} onOpen={() => change(p.id)} />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border bg-card">
                      <EmptyState
                        title={i ? t('noInvestors') : t('noPartners')}
                        description={i ? t('noInvestorsHint') : t('noPartnersHint')}
                      />
                    </div>
                  )}
                </section>
              ) : null,
            )}
          </>
        ))}
      {/* Keep the same instance while participation loads so an open period picker stays open. */}
      {!current && !isError && (isLoading || corePartners.length > 0) && <RunningCostsSection />}
      </PhoneSheet>
    </div>
  );
}

const grid = 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3';
const chip =
  'inline-flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary';
const nameOf = (p: Participation) => p.displayName || p.email;

function Avatar({ person, small = false }: { person: Participation; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full font-bold',
        small ? 'size-6 text-xs' : 'size-11 text-lg',
        person.role === 'CORE_PARTNER' ? 'bg-primary/10 text-primary' : 'bg-stock/10 text-stock',
      )}
    >
      {nameOf(person)[0]?.toUpperCase()}
    </span>
  );
}

function Identity({ person, profile = false }: { person: Participation; profile?: boolean }) {
  const t = useTranslations('partners');
  const core = person.role === 'CORE_PARTNER';
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar person={person} />
      <span className="flex min-w-0 flex-col items-start gap-1">
        <bdi className={cn('max-w-full break-words font-bold', profile ? 'text-xl' : 'text-base')}>
          {nameOf(person)}
        </bdi>
        <span className="flex flex-wrap items-center gap-2">
          {profile && person.displayName && (
            <bdi dir="ltr" className="break-all text-sm text-muted-foreground">
              {person.email}
            </bdi>
          )}
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs font-medium',
              core ? 'bg-primary/10 text-primary' : 'bg-stock/10 text-stock',
            )}
          >
            {core ? t('corePartner') : t('tempInvestor')}
          </span>
        </span>
      </span>
    </span>
  );
}

function Position({
  people,
  balance,
  profile = false,
}: {
  people: Participation[];
  balance?: number;
  profile?: boolean;
}) {
  const t = useTranslations('partners');
  const { formatMoney: egp, formatNumber } = useNumberFormat();
  const sum = (read: (p: Participation) => number) => people.reduce((n, p) => n + read(p), 0);
  const capital = sum((p) => p.contributedEgp);
  const put = sum(putInOf);
  const profit = sum((p) => p.profitShareEgp);
  const accrued = sum((p) => p.accruedProfitEgp);
  const tile = (
    key: string,
    label: string,
    amount: number | undefined,
    icon: SummaryCard['icon'],
    tone: SummaryCard['tone'],
    sub?: string,
  ): SummaryCard => ({
    key,
    label,
    icon,
    tone,
    sub,
    value: amount == null ? '—' : <Money value={amount} currencyClassName={STAT_CURRENCY} />,
    fit:
      amount == null
        ? undefined
        : { text: formatNumber(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), currency: true },
  });
  const cards = [
    tile('capital', profile ? t('putInSoFar') : t('capitalInvested'), profile ? put : capital, Wallet, 'cycle'),
    tile('profit', t('profitEarned'), profit, TrendingUp, signTone(profit)),
    profile
      ? tile('accrued', t('accrued'), accrued, Hourglass, signTone(accrued, 'stock'), t('accruedHint'))
      : tile('balances', t('balances'), balance, Landmark, 'owed'),
    tile(
      'risk',
      t('atRisk'),
      sum((p) => p.atRiskEgp),
      Clock,
      'warning',
      profile ? t('atRiskHint') : undefined,
    ),
  ];
  return (
    <div className="space-y-2">
      <SummaryStrip max={4} cards={cards} label={profile ? nameOf(people[0]) : t('totalsTitle')} />
      {put !== capital && (
        <p data-testid="position-breakdown" className="text-xs text-muted-foreground">
          <strong className="text-foreground">
            {t('putInSoFar')} <Money value={put} />
          </strong>{' '}
          ·{' '}
          {t('putInBreakdown', {
            capital: isolate(egp(capital)),
            undrawn: isolate(egp(sum((p) => p.undrawnAdvancesEgp ?? 0))),
          })}
        </p>
      )}
    </div>
  );
}

function PersonCard({ person: p, balance, onOpen }: { person: Participation; balance?: number; onOpen: () => void }) {
  const t = useTranslations('partners');
  const { formatMoney: egp } = useNumberFormat();
  const { formatDate } = useDateFormat();
  const payout = p.payouts?.[0];
  const core = p.role === 'CORE_PARTNER';
  const line = (label: string, value: React.ReactNode) => (
    <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {value}
    </span>
  );
  return (
    <button
      type="button"
      data-testid="partner-card"
      data-email={p.email}
      onClick={onOpen}
      className={cn(
        'group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border border-border bg-card text-start shadow-xs transition-colors focus-visible:ring-2 focus-visible:ring-primary',
        core ? 'hover:border-primary' : 'hover:border-stock',
      )}
    >
      <span className="flex w-full items-center justify-between gap-2 border-b border-border p-4">
        <Identity person={p} />
        <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
      </span>
      <span className="flex w-full flex-1 flex-col gap-3 p-4 font-semibold tabular-nums">
        {line(t('putInSoFar'), <Money value={putInOf(p)} />)}
        {putInOf(p) !== p.contributedEgp && (
          <span className="-mt-2 text-xs font-normal text-muted-foreground" data-testid="put-in-breakdown">
            {t('putInBreakdown', {
              capital: isolate(egp(p.contributedEgp)),
              undrawn: isolate(egp(p.undrawnAdvancesEgp ?? 0)),
            })}
          </span>
        )}
        {line(
          t('profitEarned'),
          <Money value={p.profitShareEgp} className={p.profitShareEgp < 0 ? 'text-destructive' : 'text-success'} />,
        )}
        {line(
          t('balance'),
          core ? (
            balance == null ? (
              '—'
            ) : (
              <Money value={balance} />
            )
          ) : (
            <span className="text-xs font-normal text-muted-foreground">{t('noAccount')}</span>
          ),
        )}
        {line(
          t('activeCycles'),
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs',
              p.openCycleCount ? 'bg-stock/10 text-stock' : 'bg-muted text-muted-foreground',
            )}
          >
            {p.openCycleCount}
          </span>,
        )}
      </span>
      <span className="flex w-full flex-wrap items-center justify-between gap-1 border-t border-border bg-muted/40 px-4 py-3 text-sm">
        <span>
          {t('latest')}
          {payout?.paidAt && <span className="block text-xs text-muted-foreground">{formatDate(payout.paidAt)}</span>}
        </span>
        {payout ? (
          <Money value={payoutAmount(payout)} className="font-semibold tabular-nums" />
        ) : (
          <span className="text-xs text-muted-foreground">{t('noPayouts')}</span>
        )}
      </span>
    </button>
  );
}

function Profile({ person: p, balance }: { person: Participation; balance?: number }) {
  const t = useTranslations('partners');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const { formatMoney } = useNumberFormat();
  const { formatDate } = useDateFormat();
  const core = p.role === 'CORE_PARTNER';
  return (
    <section data-testid="partner-profile" data-email={p.email} className="space-y-5">
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-4 rounded-xl border border-t-[3px] border-border bg-card p-5',
          core ? 'border-t-chip-primary' : 'border-t-chip-stock',
        )}
      >
        <Identity person={p} profile />
        {core && balance != null && (
          <div className="text-end">
            <p className="text-xs text-muted-foreground">{t('balance')}</p>
            <Money className="text-xl font-bold tabular-nums" value={balance} />
          </div>
        )}
      </div>
      <Position people={[p]} profile />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className={cn('min-w-0 space-y-5', core && 'order-last xl:order-first')}>
          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <h2 className="flex flex-wrap items-center gap-2 border-b border-border p-4 text-base font-bold">
              <Route className="size-4 text-primary" />
              {t('cycleCount', { count: p.cycleCount })}
              <span className="ms-auto text-xs font-medium text-muted-foreground">
                {t('openCycles', { count: p.openCycleCount })}
              </span>
            </h2>
            {!p.cycles.length && <p className="p-4 text-sm text-muted-foreground">{t('noCyclesYet')}</p>}
            <ul className="divide-y divide-border">
              {p.cycles.map((c) => (
                <li key={c.id} className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/${locale}/cycles/${c.id}/details`}
                      className="font-mono font-bold text-primary hover:underline"
                    >
                      <bdi dir="ltr">{c.code}</bdi>
                    </Link>
                    <span className="rounded-full bg-muted px-2 py-1 text-xs">
                      {codeLabel('cycleStatus', c.status)}
                    </span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {t('putInSoFar')} <Money value={putInOf(c)} className="font-semibold text-foreground" />
                    </span>
                    {c.profitShareEgp !== 0 ? (
                      <span>
                        {t('profitEarned')}{' '}
                        <Money
                          value={c.profitShareEgp}
                          className={c.profitShareEgp < 0 ? 'text-destructive' : 'text-success'}
                        />
                      </span>
                    ) : (
                      c.accruedProfitEgp !== 0 && (
                        <span>
                          {t('accrued')} <Money value={c.accruedProfitEgp} className="text-stock" />
                        </span>
                      )
                    )}
                  </div>
                  {c.exitedOn && (
                    <p data-testid="partner-cycle-exited" className="text-xs text-muted-foreground">
                      {t('exitedOn', { day: formatDate(c.exitedOn), paid: isolate(formatMoney(c.exitPaidEgp ?? 0)) })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <PayoutHistory payouts={p.payouts ?? []} name={nameOf(p)} runningCosts={p.runningCostsEgp} />
        </div>
        {core ? (
          <PartnerAccountsSection partnerId={p.id} />
        ) : (
          <div className="rounded-xl border border-border bg-card">
            <EmptyState icon={Landmark} title={t('noAccount')} />
          </div>
        )}
      </div>
    </section>
  );
}
