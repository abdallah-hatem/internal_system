'use client';

import type { ReactNode } from 'react';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { ConfirmDialog, type Confirmation } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Plus } from '@/components/ui/icons';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { LoadError } from '@/components/ui/load-error';
import { NoMatch } from '@/components/ui/no-match';
import { ViewPanel, ViewTabs } from '@/components/ui/page-views';
import { Pagination } from '@/components/ui/pagination';
import { LoadingStatus, SkeletonGroup, repeat } from '@/components/ui/skeleton';
import type { useServerList } from '@/lib/server-list';
import { CompanyCardSkeleton } from './company-card';

const GRID = 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3';

/**
 * The Suppliers page and the Shipping providers page (owner 2026-12-24, design
 * A for both): the title, the switch between the two, a search and the cards.
 * Each hands over its words, its cards and what may be done; how the page is
 * laid out is here once.
 */
export function CompanyPage<T extends { id: string }>({
  list,
  title,
  subtitle,
  search,
  createLabel,
  onCreate,
  emptyTitle,
  emptyHint,
  actions,
  card,
  deletion,
}: {
  list: ReturnType<typeof useServerList<T>>;
  title: string;
  subtitle: string;
  search: string;
  createLabel: string;
  /** Left out for a reader who may not. */
  onCreate?: () => void;
  emptyTitle: string;
  emptyHint: string;
  /** The icon buttons a card carries, for its skeleton. */
  actions: number;
  card: (row: T) => ReactNode;
  deletion: Confirmation | null;
}) {
  return (
    <div className="space-y-6">
      <PhoneCluster>
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 max-sm:flex-1">
            <h1 className="text-2xl font-bold text-foreground">{title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
          {onCreate && (
            <button
              type="button"
              data-testid="create-action"
              onClick={onCreate}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:min-h-10"
            >
              <Plus className="h-4 w-4" />
              {createLabel}
            </button>
          )}
        </div>
      </PhoneCluster>
      <PhoneSheet>
        <ViewTabs />
        <ViewPanel className="space-y-6">
          <ListToolbar search={{ value: list.search, onChange: list.setSearch, placeholder: search }} />

          {list.isLoading ? (
            <>
              <LoadingStatus />
              <SkeletonGroup className={GRID}>
                {repeat(list.pageSize, (i) => (
                  <CompanyCardSkeleton key={i} actions={actions} />
                ))}
              </SkeletonGroup>
            </>
          ) : list.error && list.rows.length === 0 ? (
            <LoadError onRetry={() => void list.refetch()} />
          ) : list.rows.length === 0 ? (
            <div className="rounded-xl border border-border bg-card">
              {/* Nothing at all says what goes here and offers the first one;
                  nothing for this search says only that (UX #12). */}
              {list.total === 0 && !list.filtered ? (
                <EmptyState
                  title={emptyTitle}
                  description={emptyHint}
                  action={onCreate ? { label: createLabel, onClick: onCreate } : undefined}
                />
              ) : (
                <NoMatch onClear={list.clear} />
              )}
            </div>
          ) : (
            <div data-testid="company-grid" aria-busy={list.reloading} className={GRID}>
              {list.rows.map(card)}
            </div>
          )}

          {!list.isLoading && list.total > 0 && (
            <Pagination
              page={list.page}
              totalPages={list.totalPages}
              onPageChange={list.setPage}
              totalItems={list.total}
              pageSize={list.pageSize}
            />
          )}
        </ViewPanel>
      </PhoneSheet>
      {deletion && <ConfirmDialog {...deletion} />}
    </div>
  );
}
