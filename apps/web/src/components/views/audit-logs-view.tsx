'use client';
import { NoMatch } from '@/components/ui/no-match';
import { useServerList } from '@/lib/server-list';
import { searchFinds } from '@/lib/localized-name';

import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useDateFormat } from '@/lib/dates';
import { useState, type ReactNode } from 'react';
import { Pagination, PAGE_SIZE } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { FilterGroup, ListToolbar } from '@/components/ui/list-toolbar';
import { useCodeLabel } from '@/lib/labels';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { AuditChanges, auditChanges } from '@/components/audit/audit-changes';
import { AuditRecord } from '@/components/audit/audit-record';
import { AuditFeed, type AuditLog } from '@/components/audit/audit-feed';
import { AUDIT_ACTIONS } from '@/components/audit/audit-actions';
import { AUDIT_ENTITY_TYPES } from '@/components/audit/audit-entity-types';
import { EVERYONE, useAuditActors } from '@/components/audit/audit-actors';
import { useSearchParams } from 'next/navigation';

// ─── Skeleton ─────────────────────────────────────────────────────────
/** A day's card before it arrives, traced from audit-feed.tsx: change one, change the other. */
function FeedSkeleton() {
  return (
    <SkeletonGroup>
      <SkeletonText className="w-48" lineClassName="mb-2" />
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {repeat(PAGE_SIZE, (i) => (
          <div key={i} data-testid="skeleton-row" className="flex items-start gap-3 px-3 py-3 sm:px-4">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 pt-1.5">
              <SkeletonText className="w-3/4" />
            </div>
            <SkeletonText size="xs" className="w-14" lineClassName="pt-2" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function AuditLogsPage() {
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const t = useTranslations('auditLogs');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');

  // Who did it: kept in the address beside the view (`?view=audit-logs&actor=<id>`),
  // so a refresh or a shared link keeps the person chosen.
  const searchParams = useSearchParams();
  const { options: actorOptions, actor, nameOf, loading: actorsLoading } = useAuditActors(
    searchParams.get('actor') ?? '',
  );
  const [viewingLog, setViewingLog] = useState<AuditLog | null>(null);
  // ── Queries ───────────────────────────────────────────────────────
  // One page, searched, filtered and paged by the API (owner 2026-10-25).
  // The search is sent with the action and record-type codes whose names in
  // the reader's language contain it — the API knows the codes, not the
  // words. A person named in the address waits for the list of people, so a
  // stale link asks for everyone instead of failing.
  const typed = (searchParams.get('q') ?? '').trim();
  const labels = typed
    ? [
        ...AUDIT_ACTIONS.filter((a) => searchFinds(codeLabel('auditAction', a), typed)),
        ...AUDIT_ENTITY_TYPES.filter((e) => searchFinds(codeLabel('entityType', e), typed)),
      ].join(',')
    : '';
  const list = useServerList<AuditLog>({
    queryKey: 'audit-logs',
    path: '/audit-logs',
    filters: { entity: 'entityType', action: 'action' },
    fixed: {
      ...(actor ? { actorUserId: actor } : {}),
      ...(labels ? { labels } : {}),
    },
    enabled: !actor || !actorsLoading,
  });
  const { rows: logs, isLoading, reloading } = list;
  const entityFilter = list.get('entity');
  const actionFilter = list.get('action');

  const { data: logDetail } = useQuery({
    queryKey: ['audit-log', viewingLog?.id],
    queryFn: () =>
      api.get(`/audit-logs/${viewingLog!.id}`).then((r) => r.data.data ?? r.data),
    enabled: !!viewingLog,
  });

  // ── Derived ───────────────────────────────────────────────────────

  // Nothing at all says what goes here and offers the first one; nothing for
  // this search or filter says only that (UX #12).
  const emptyList =
    list.total === 0 && !list.filtered && !actor ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
      />
    ) : (
      <NoMatch
        filtered={!!entityFilter || !!actionFilter || !!actor}
        // The person too, in the same write as the search, the action and the type.
        onClear={() => list.clearWith(['actor'])}
      />
    );

  const detail = (logDetail as AuditLog) ?? viewingLog;

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>

      <ListToolbar
        {...list.toolbar}
        // The person is this page's own parameter, beside the list's filters.
        activeFilters={list.toolbar.activeFilters + (actor ? 1 : 0)}
        onClear={actor || list.toolbar.onClear ? () => list.clearWith(['actor']) : undefined}
        onClearFilters={
          actor || list.toolbar.onClearFilters
            ? () => list.setMany({ action: null, entity: null, actor: null })
            : undefined
        }
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        filters={
          <>
            <FilterGroup label={tc('filterBy.action')} testId="audit-action-filter">
              <Select
                className="w-full"
                value={actionFilter}
                onChange={(v) => list.set('action', v || null)}
                clearable
                placeholder={t('allActions')}
                searchPlaceholder={t('searchActions')}
                options={AUDIT_ACTIONS.map((a) => ({ value: a, label: codeLabel('auditAction', a) }))}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.record')} testId="audit-type-filter">
              <Select
                className="w-full"
                value={entityFilter}
                onChange={(v) => list.set('entity', v || null)}
                clearable
                placeholder={tph('allRecordTypes')}
                searchPlaceholder={tph('searchTypes')}
                options={AUDIT_ENTITY_TYPES.map((type) => ({ value: type, label: codeLabel('entityType', type) }))}
              />
            </FilterGroup>
            {/* Who did it: the office's people by name, not by email. */}
            <FilterGroup label={tc('filterBy.person')} testId="audit-actor-filter">
              <Select
                className="w-full"
                value={actor || EVERYONE}
                onChange={(next) => list.set('actor', next === EVERYONE ? null : next)}
                placeholder={t('everyone')}
                options={actorOptions}
              />
            </FilterGroup>
          </>
        }
      />

      {isLoading ? (
        <>
          <LoadingStatus />
          <FeedSkeleton />
        </>
      ) : logs.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">{emptyList}</div>
      ) : (
        <div aria-busy={reloading}>
          <AuditFeed logs={logs} nameOf={nameOf} onOpen={setViewingLog} />
        </div>
      )}

      {/* Pagination */}
      {!isLoading && list.total > 0 && (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.setPage}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}

      {/* ─── View Log Detail ─────────────────────────────────────── */}
      {viewingLog && detail && (
        <Dialog title={`${t('action')}: ${codeLabel('auditAction', detail.action)}`} onClose={() => setViewingLog(null)}>
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <Detail label={t('timestamp')} value={formatDate(detail.occurredAt, { includeTime: true })} />
              <Detail label={t('actor')} value={<span data-testid="audit-detail-actor">{nameOf(detail)}</span>} />
              <Detail label={t('action')} value={codeLabel('auditAction', detail.action)} />
              <Detail label={t('entity')} value={codeLabel('entityType', detail.entityType)} />
              <Detail label={t('record')} value={<AuditRecord log={detail} />} />
              <Detail label={t('ipAddress')} value={detail.ipAddress ?? '—'} />
            </div>

            {/* What changed, field by field — not the raw before/after JSON. */}
            {auditChanges(detail.beforeJson, detail.afterJson).length > 0 && (
              <div>
                <h4 className="text-sm font-medium text-foreground mb-2">
                  {detail.beforeJson && detail.afterJson
                    ? t('changes')
                    : detail.afterJson
                      ? t('valuesSet')
                      : t('valuesRemoved')}
                </h4>
                <AuditChanges entityType={detail.entityType} before={detail.beforeJson} after={detail.afterJson} />
              </div>
            )}

            {detail.userAgent && (
              <div>
                <h4 className="text-sm font-medium text-foreground mb-1">{t('userAgent')}</h4>
                <p className="text-xs text-muted-foreground break-all">{detail.userAgent}</p>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground text-xs">{label}</span>
      <p className="font-medium text-foreground">{value}</p>
    </div>
  );
}
