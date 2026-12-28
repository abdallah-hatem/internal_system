'use client';

import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { Scale } from '@/components/ui/icons';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { ShareBar } from '@/components/cycles/share-bar';
import { peopleGrid } from '@/components/cycles/money-person-card';

/**
 * The partners equal across their cycles (BUSINESS_LOGIC §8, owner
 * 2026-12-28): one may put less in one cycle and more in the next. Every
 * figure is the server's (`GET /partner-accounts/equal-shares`); nothing is
 * added up here.
 */
export interface EqualAcross {
  partners: {
    partnerUserId: string;
    name: string;
    totalEgp: string;
    behindEgp: string;
    nextEgp: string;
    afterEgp: string;
    byCycle: { cycleId: string; egp: string }[];
  }[];
  stillToPayEgp: string;
  cycles: EqualAcrossCycle[];
  leftOut: { cycleId: string; code: string; reason: 'REMAINDER' | 'NOT_ALL_PARTNERS' | 'NOT_EQUAL_SPLIT' }[];
}

export interface EqualAcrossCycle {
  cycleId: string;
  code: string;
  stillToPayEgp: string;
  evenUp: { participantId: string; partnerUserId: string; name: string; addEgp: string; contributionEgp: string }[];
}

/** Under `partner-accounts`, so whatever refreshes the accounts refreshes this; read again each time a screen opens. */
export function useEqualAcross() {
  const canRead = useCan('partnerAccount.read');
  const query = useQuery<EqualAcross>({
    queryKey: ['partner-accounts', 'equal-shares'],
    queryFn: () => api.get('/partner-accounts/equal-shares').then((r) => r.data.data ?? r.data),
    enabled: canRead,
    refetchOnMount: 'always',
  });
  return { ...query, canRead, data: canRead && query.data?.partners && query.data.cycles ? query.data : undefined };
}

export function EqualSharesCard() {
  const t = useTranslations('equalAcross');
  const { data, isLoading, isError, refetch, canRead } = useEqualAcross();
  if (!canRead) return null;
  if (isLoading) return <EqualSharesSkeleton />;
  if (isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('loadFailed')}{' '}
        <button type="button" onClick={() => void refetch()} className="cursor-pointer underline">
          {t('retry')}
        </button>
      </p>
    );
  if (!data || data.partners.length < 2 || data.cycles.length === 0) return null;

  const scale = Math.max(...data.partners.map((p) => Number(p.afterEgp)));
  const owing = data.cycles.filter((c) => Number(c.stillToPayEgp) > 0);
  const codeOf = new Map(data.cycles.map((c) => [c.cycleId, c.code]));

  return (
    <section data-testid="equal-across" className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <header>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <Scale aria-hidden="true" className="size-5 text-muted-foreground" />
          {t('title')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('hint')}</p>
      </header>

      <ul className={peopleGrid(data.partners.length)}>
        {data.partners.map((p) => {
          const behind = Number(p.behindEgp) > 0;
          return (
            <li key={p.partnerUserId} data-testid="equal-across-partner" className="flex min-w-0 flex-col gap-3 rounded-xl bg-muted/50 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <bdi className="font-semibold text-foreground [overflow-wrap:anywhere]">{p.name}</bdi>
                <span data-testid="equal-across-state" className={cn('text-sm', behind ? 'font-semibold text-warning' : 'text-muted-foreground')}>
                  {behind ? t.rich('behind', { amount: () => <Money value={p.behindEgp} /> }) : t('level')}
                </span>
              </div>
              <p className="font-display text-2xl leading-tight font-extrabold text-foreground tabular-nums">
                <Money value={p.totalEgp} />
              </p>
              <ShareBar share={Number(p.afterEgp)} put={Number(p.totalEgp)} scale={scale} state={Number(p.nextEgp) > 0 ? 'SHORT' : 'EVEN'} />
              <dl className="space-y-1 text-sm">
                {p.byCycle.map((c) => (
                  <div key={c.cycleId} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground"><bdi dir="ltr">{codeOf.get(c.cycleId)}</bdi></dt>
                    <dd className="tabular-nums"><Money value={c.egp} /></dd>
                  </div>
                ))}
                {owing.length > 0 && (
                  <div data-testid="equal-across-next" className="flex justify-between gap-3 border-t border-border pt-2 font-semibold text-foreground">
                    <dt>{t('paysNext')}</dt>
                    <dd className="tabular-nums"><Money value={p.nextEgp} /></dd>
                  </div>
                )}
              </dl>
            </li>
          );
        })}
      </ul>

      <div className="space-y-1 text-sm text-muted-foreground">
        {owing.length === 0 && <p data-testid="equal-across-paid">{t('nothingToPay')}</p>}
        {owing.map((c) => (
          <p key={c.cycleId} data-testid="equal-across-owing">
            {t.rich('stillToPay', {
              amount: () => <Money value={c.stillToPayEgp} className="font-semibold text-foreground" />,
              cycle: () => (
                <Link href={`/cycles/${c.cycleId}/details?tab=money`} className="font-semibold text-primary hover:underline">
                  <bdi dir="ltr">{c.code}</bdi>
                </Link>
              ),
            })}
          </p>
        ))}
        {data.leftOut.map((c) => (
          <p key={c.cycleId} data-testid="equal-across-left-out">
            {t.rich(`leftOut.${c.reason}`, { cycle: () => <bdi dir="ltr">{c.code}</bdi> })}
          </p>
        ))}
      </div>
    </section>
  );
}

function EqualSharesSkeleton() {
  return (
    <SkeletonRegion className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <SkeletonText size="lg" className="w-40" />
      <div className={peopleGrid(4)}>
        {repeat(4, (i) => (
          <div key={i} className="space-y-3 rounded-xl bg-muted/50 p-4">
            <SkeletonText className="w-28" />
            <SkeletonText size="2xl" className="w-36" />
            <Skeleton className="h-3 w-full" />
            <SkeletonText className="w-full" />
            <SkeletonText className="w-full" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
