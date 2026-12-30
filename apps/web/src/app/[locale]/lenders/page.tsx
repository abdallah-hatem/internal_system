'use client';

import { Suspense, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EntityDialog } from '@/components/entities/entity-dialog';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { LenderCard, LenderCardSkeleton, type LenderRow } from '@/components/lenders/lender-card';
import { RecordRepaymentDialog } from '@/components/lenders/lender-dialogs';
import {
  Amounts,
  FIGURES,
  FigureCard,
  FigureCardSkeleton,
  type CurrencyAmount,
  type NextDue,
} from '@/components/lenders/lender-standing';
import { EmptyState } from '@/components/ui/empty-state';
import { HandCoins, Plus } from '@/components/ui/icons';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { LoadingStatus, SkeletonGroup, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { useListAddress } from '@/lib/list-address';

/**
 * Friends who pay a supplier for us and are repaid in pounds (BUSINESS_LOGIC
 * §18), with what each is still owed in their own currency. Created through the
 * shared entity form, so the `+` beside a lender picker asks for the same.
 */
interface LenderFigures {
  owedEgp: string;
  overdueEgp: string;
  overdueAmounts: CurrencyAmount[];
  nextDue: NextDue | null;
  /** A currency owed has no rate on the Exchange rates page. */
  missingRate: boolean;
}

const GRID = 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3';
/** Lenders are a handful of friends: one row of cards. */
const LENDER_SKELETONS = 3;

/** The search is in the address, which needs a boundary to build. */
export default function LendersPage() {
  return (
    <Suspense fallback={null}>
      <Lenders />
    </Suspense>
  );
}

function Lenders() {
  const t = useTranslations('lenders');
  const apiError = useApiError();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const mayCreate = useCan('lender.create');
  const mayRepay = useCan('lender.repay');
  const { search, setSearch, clear } = useListAddress();
  const [creating, setCreating] = useState(false);
  const [repaying, setRepaying] = useState<LenderRow | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<{ data: LenderRow[]; meta?: LenderFigures }>({
    queryKey: ['lenders'],
    queryFn: () => api.get('/lenders').then((r) => r.data),
  });

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post('/lenders', body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lenders'] });
      setCreating(false);
      addToast(t('createSuccess'), 'success');
    },
    onError: (e) => addToast(apiError(e, t('createFailed')), 'error'),
  });

  const all = data?.data;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!all) return [];
    return q ? all.filter((l) => l.name.toLowerCase().includes(q) || (l.phone ?? '').includes(q)) : all;
  }, [all, search]);

  return (
    <div className="space-y-6">
      <PhoneCluster>
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 max-sm:flex-1">
            <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
            <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
          {mayCreate && (
            <button
              type="button"
              data-testid="create-action"
              onClick={() => setCreating(true)}
              className="main-button inline-flex cursor-pointer justify-center items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" /> {t('create')}
            </button>
          )}
        </div>
      </PhoneCluster>

      <PhoneSheet>
        {isLoading ? (
          <SkeletonGroup className={FIGURES}>
            {repeat(3, (i) => (
              <FigureCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        ) : (
          data?.meta && data.data.length > 0 && <Figures of={data.meta} />
        )}

        <ListToolbar search={{ value: search, onChange: setSearch, placeholder: t('search') }} />

        {isLoading ? (
          <>
            <LoadingStatus />
            <SkeletonGroup className={GRID}>
              {repeat(LENDER_SKELETONS, (i) => (
                <LenderCardSkeleton key={i} />
              ))}
            </SkeletonGroup>
          </>
        ) : isError && !all ? (
          <LoadError onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-border bg-card">
            {all?.length ? (
              <NoMatch onClear={clear} />
            ) : (
              <EmptyState
                icon={HandCoins}
                title={t('emptyTitle')}
                description={t('emptyHint')}
                action={mayCreate ? { label: t('create'), onClick: () => setCreating(true) } : undefined}
              />
            )}
          </div>
        ) : (
          <div className={GRID}>
            {rows.map((l) => (
              <LenderCard key={l.id} lender={l} onRepay={mayRepay ? () => setRepaying(l) : undefined} />
            ))}
          </div>
        )}
      </PhoneSheet>

      {repaying && <RecordRepaymentDialog among={repaying.open} onClose={() => setRepaying(null)} />}

      {creating && (
        <EntityDialog
          entity="lender"
          formId="lender-create-form"
          title={t('create')}
          submitLabel={t('create')}
          busy={create.isPending}
          onClose={() => setCreating(false)}
          onSave={(payload) => create.mutateAsync(payload)}
        />
      )}
    </div>
  );
}

/** What all of them are owed, what of it is late, and what is next. Over every friend, whatever is searched for. */
function Figures({ of }: { of: LenderFigures }) {
  const t = useTranslations('lenders');
  const { formatDate } = useDateFormat();
  const late = of.overdueAmounts.length > 0;
  const none = Number(of.owedEgp) === 0;
  return (
    <div className={FIGURES}>
      <FigureCard
        testId="figure-owed"
        label={t('owedInPounds')}
        hint={of.missingRate ? t('noRate') : undefined}
        tone={none ? 'quiet' : 'plain'}
      >
        {/* 0.00 beside a debt nobody can put in pounds would say nothing is owed. */}
        {!none ? <Money value={of.owedEgp} currency="EGP" /> : of.missingRate ? '—' : t('nothingOwed')}
      </FigureCard>
      <FigureCard testId="figure-overdue" label={t('overdue')} tone={late ? 'bad' : 'quiet'}>
        {late ? (
          // Late in a currency with no rate: said in that currency, not as fewer pounds.
          of.missingRate ? <Amounts of={of.overdueAmounts} /> : <Money value={of.overdueEgp} currency="EGP" />
        ) : (
          t('nothingOverdue')
        )}
      </FigureCard>
      <FigureCard
        testId="figure-next"
        label={of.nextDue ? t('dueNext', { date: formatDate(of.nextDue.dueOn) }) : t('dueNextNone')}
        tone={of.nextDue ? 'plain' : 'quiet'}
      >
        {of.nextDue ? <Amounts of={of.nextDue.amounts} /> : t('nothingPlanned')}
      </FigureCard>
    </div>
  );
}
