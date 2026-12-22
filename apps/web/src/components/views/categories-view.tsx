'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';
import { LatinText } from '@/components/ui/latin-text';

import { useTranslations, useLocale } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { useState } from 'react';
import { Pagination, PAGE_SIZE } from '@/components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import { Tag, ChevronRight, Plus, Edit, Loader2, Trash2 } from '@/components/ui/icons';

import { useApiError } from '@/lib/api-error';
import { ENTITY_FORMS } from '@/components/entities/entity-forms';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { useCan } from '@/lib/can';
import { localName, otherName } from '@/lib/localized-name';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { ListToolbar } from '@/components/ui/list-toolbar';

// ─── Types ────────────────────────────────────────────────────────────
interface Category {
  id: string;
  name: string;
  nameAr?: string | null;
  parentId: string | null;
  parent?: { id: string; name: string; nameAr?: string | null } | null;
  children?: Category[];
  _count?: { products: number; children: number };
}

type CategoryRow = Category & { depth: number };

interface CategoryCardGroup {
  root: CategoryRow;
  children: CategoryRow[];
}

/**
 * Group flattened category rows into top-level category cards with their nested
 * subcategories. Any child row whose parent isn't on the current page (e.g. from
 * pagination or search) still renders cleanly as its own card with a parent badge.
 */
function groupCategoryCards(rows: CategoryRow[]): CategoryCardGroup[] {
  const groups: CategoryCardGroup[] = [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const seen = new Set<string>();
  function append(node: Category, depth: number, group: CategoryCardGroup) {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    const child = byId.get(node.id) ?? node;
    group.children.push({ ...child, depth });
    for (const next of child.children ?? []) append(next, depth + 1, group);
  }
  const cards = new Map<string, CategoryCardGroup>();
  for (const row of rows) {
    const parent = row.parentId && cards.get(row.parentId);
    if (parent) {
      append(row, row.depth, parent);
      cards.set(row.id, parent);
    } else if (!seen.has(row.id)) {
      const group = { root: row, children: [] };
      groups.push(group);
      cards.set(row.id, group);
      seen.add(row.id);
      for (const child of row.children ?? []) append(child, 1, group);
    }
  }
  return groups;
}

// ─── Skeletons ────────────────────────────────────────────────────────
function CategoryCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col gap-4 rounded-[10px] border border-border border-t-[3px] border-t-primary/40 bg-card p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 shrink-0 rounded-[8px]" />
          <div className="space-y-0.5">
            <SkeletonText size="base" className="w-28" />
            <SkeletonText size="xs" className="w-20" />
          </div>
        </div>
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-[46px] w-full rounded-[7px]" />
        <Skeleton className="h-[46px] w-full rounded-[7px]" />
      </div>
      <div className="flex items-center justify-between border-t border-border/70 pt-3">
        <Skeleton className="h-[30px] w-16 rounded-[6px]" />
        <Skeleton className="size-8 rounded-[6px]" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function CategoriesPage() {
  const apiError = useApiError();
  const t = useTranslations('categories');
  const tc = useTranslations('common');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const may = {
    create: useCan('category.create'),
    edit: useCan('category.edit'),
    delete: useCan('category.delete'),
  };
  const mayRow = may.edit || may.delete;

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null);

  const [collapsed, setCollapsed] = useState<string[]>([]);
  const list = useServerList<CategoryRow>({
    queryKey: 'categories',
    path: '/categories',
    fixed: { roots: 'true', collapsed: collapsed.join(',') },
    pageSize: 9,
  });
  const { rows, isLoading, reloading } = list;

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/categories', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      setShowCreateModal(false);
      addToast(t('createSuccess'), 'success');
    },
    onError: (error: any) => {
      addToast(apiError(error, t('createFailed')), 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, ...data }: any) => api.put(`/categories/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      setEditingCategory(null);
      addToast(t('updateSuccess'), 'success');
    },
    onError: (error: any) => {
      addToast(apiError(error, t('updateFailed')), 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/categories/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      setDeletingCategory(null);
      addToast(t('deleteSuccess'), 'success');
    },
    onError: (error: any) => {
      addToast(apiError(error, t('deleteFailed')), 'error');
    },
  });

  const groups = groupCategoryCards(rows);
  const parents = (list.meta?.parentIds as string[] | undefined) ?? [];
  const searching = Boolean(list.search?.trim());
  const allClosed = parents.length > 0 && parents.every((id) => collapsed.includes(id));
  function toggle(row: CategoryRow) {
    if (searching || !parents.includes(row.id)) return null;
    const closed = collapsed.includes(row.id);
    return (
      <button
        type="button"
        data-testid="toggle-children"
        aria-expanded={!closed}
        aria-label={`${t(closed ? 'expand' : 'collapse')} ${localName(row, locale)}`}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-muted"
        onClick={() => setCollapsed((prev) => prev.includes(row.id)
          ? prev.filter((id) => id !== row.id) : [...prev, row.id])}
      >
        <ChevronRight aria-hidden="true" className={`size-4 ${closed ? 'rtl:rotate-180' : 'rotate-90'}`} />
      </button>
    );
  }

  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={may.create ? { label: t('create'), onClick: () => setShowCreateModal(true) } : undefined}
      />
    ) : (
      <NoMatch onClear={list.clear} />
    );

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createMutation.mutate(ENTITY_FORMS.category.toPayload(fd));
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingCategory) return;
    const fd = new FormData(e.currentTarget);
    updateMutation.mutate({
      ...ENTITY_FORMS.category.toPayload(fd),
      id: editingCategory.id,
      parentId: fd.get('parentId') || null,
    });
  };

  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{t('title')}</h1>
        {may.create && (
          <button
            type="button"
            data-testid="create-action"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </button>
        )}
      </div>
      </PhoneCluster>
      <PhoneSheet>
      {/* Search Toolbar */}
      <ListToolbar
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        onClear={list.filtered ? list.clear : undefined}
        className="flex-row items-center"
      >
        {!searching && parents.length > 0 && (
          <button type="button" data-testid="toggle-all"
            className="shrink-0 whitespace-nowrap rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold"
            onClick={() => setCollapsed(allClosed ? [] : parents)}>
            {t(allClosed ? 'expandAll' : 'collapseAll')}
          </button>
        )}
      </ListToolbar>

      {/* Loading */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(list.pageSize, (i) => (
              <CategoryCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* Category Cards Grid */}
      <div>
      {!isLoading &&
        (groups.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
        ) : (
          <div
            data-testid="categories-card-grid"
            aria-busy={reloading}
            className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
          >
            {groups.map(({ root, children }) => {
              const rootOther = otherName(root, locale);
              return (
                <article
                  key={root.id}
                  data-testid="category-card"
                  className="flex flex-col gap-4 rounded-[10px] border border-border border-t-[3px] border-t-primary bg-card p-5 transition-colors hover:border-primary/45"
                >
                  {/* Card Header */}
                  <div data-testid="category-row" className="flex items-start justify-between gap-3">
                    {toggle(root)}
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-primary/10 text-primary"
                      >
                        <Tag className="size-4" />
                      </span>
                      <div data-testid="category-text" className="min-w-0">
                        <LatinText className="break-words text-base font-extrabold leading-snug text-card-foreground">
                          {localName(root, locale)}
                        </LatinText>
                        {rootOther && (
                          <p
                            className="mt-0.5 truncate text-xs text-muted-foreground"
                            data-testid="category-other-name"
                          >
                            <bdi>{rootOther}</bdi>
                          </p>
                        )}
                        {root.parent && (
                          <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                            <bdi>{localName(root.parent, locale)}</bdi>
                          </span>
                        )}
                      </div>
                    </div>
                    {root._count && root._count.products > 0 && (
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-xs font-bold text-muted-foreground">
                        {t('productCount', { count: root._count.products })}
                      </span>
                    )}
                  </div>

                  {/* Nested Subcategories */}
                  <div className="flex flex-col gap-2">
                    {children.length > 0 ? (
                      children.map((ch) => {
                        const chOther = otherName(ch, locale);
                        return (
                          <div
                            key={ch.id}
                            data-testid="category-row"
                            style={{ marginInlineStart: Math.min(ch.depth - 1, 4) * 12 }}
                            className="flex items-center justify-between gap-2 rounded-[7px] border border-border/70 bg-background px-3 py-2"
                          >
                            {toggle(ch)}
                            <div data-testid="category-text" className="min-w-0">
                              <LatinText className="truncate text-sm font-bold text-foreground">
                                {localName(ch, locale)}
                              </LatinText>
                              {chOther && (
                                <p
                                  className="truncate text-[11.5px] text-muted-foreground"
                                  data-testid="category-other-name"
                                >
                                  <bdi>{chOther}</bdi>
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {ch._count && ch._count.products > 0 && (
                                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                                  {t('productCount', { count: ch._count.products })}
                                </span>
                              )}
                              {may.edit && (
                                <button
                                  type="button"
                                  data-testid="edit-action"
                                  onClick={() => setEditingCategory(ch)}
                                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-amber-500/10 hover:text-amber-600"
                                  title={tc('edit')}
                                >
                                  <Edit className="size-3.5" />
                                </button>
                              )}
                              {may.delete && (
                                <button
                                  type="button"
                                  data-testid="delete-action"
                                  onClick={() => setDeletingCategory(ch)}
                                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                                  title={tc('delete')}
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : parents.includes(root.id) ? null : (
                      <div className="rounded-[7px] border border-dashed border-border bg-background px-3 py-3 text-center text-xs font-medium text-muted-foreground">
                        {t('noSubcategories')}
                      </div>
                    )}
                  </div>

                  {/* Card Footer */}
                  {mayRow && (
                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                      {may.edit ? (
                        <button
                          type="button"
                          data-testid="edit-action"
                          onClick={() => setEditingCategory(root)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                          title={tc('edit')}
                        >
                          <Edit className="size-3.5" />
                          {tc('edit')}
                        </button>
                      ) : (
                        <span />
                      )}
                      {may.delete && (
                        <button
                          type="button"
                          data-testid="delete-action"
                          onClick={() => setDeletingCategory(root)}
                          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                          title={tc('delete')}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ))}
      </div>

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

      {/* Create Modal */}
      {showCreateModal && (
        <Dialog
          title={t('create')}
          onClose={() => setShowCreateModal(false)}
          footer={
            <>
              <button data-dialog-cancel=""
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                form="categories-1-form"
                disabled={createMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tc('create')}
              </button>
            </>
          }
        >
          <ValidatedForm id="categories-1-form" onSubmit={handleCreate} className="space-y-4">
            <ENTITY_FORMS.category.Fields />
          </ValidatedForm>
        </Dialog>
      )}

      {/* Edit Modal */}
      {editingCategory && (
        <Dialog
          title={t('edit')}
          onClose={() => setEditingCategory(null)}
          footer={
            <>
              <button data-dialog-cancel=""
                type="button"
                onClick={() => setEditingCategory(null)}
                className="rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                form="categories-2-form"
                disabled={updateMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {updateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tc('save')}
              </button>
            </>
          }
        >
          <ValidatedForm id="categories-2-form" onSubmit={handleUpdate} className="space-y-4">
            <ENTITY_FORMS.category.Fields record={editingCategory} />
            {editingCategory._count &&
              (editingCategory._count.products > 0 || editingCategory._count.children > 0) && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
                  {editingCategory._count.products > 0 && (
                    <p>{editingCategory._count.products} product(s) assigned to this category.</p>
                  )}
                  {editingCategory._count.children > 0 && (
                    <p>
                      {editingCategory._count.children} subcategor
                      {editingCategory._count.children === 1 ? 'y' : 'ies'} under this category.
                    </p>
                  )}
                </div>
              )}
          </ValidatedForm>
        </Dialog>
      )}

      {/* Delete Confirmation Modal */}
      {deletingCategory && (
        <Dialog
          title={t('delete')}
          onClose={() => setDeletingCategory(null)}
          footer={
            <>
              <button data-dialog-cancel=""
                type="button"
                onClick={() => setDeletingCategory(null)}
                className="rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                {tc('cancel')}
              </button>
              <button
                onClick={() => deleteMutation.mutate(deletingCategory.id)}
                disabled={
                  deleteMutation.isPending ||
                  (deletingCategory._count
                    ? deletingCategory._count.products > 0 || deletingCategory._count.children > 0
                    : false)
                }
                className="inline-flex items-center gap-2 rounded-lg bg-destructive px-4 py-2 text-sm font-bold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
              >
                {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tc('delete')}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('confirmDelete')}</p>
            <p className="text-sm font-bold text-foreground">{localName(deletingCategory, locale)}</p>
            {deletingCategory._count &&
              (deletingCategory._count.products > 0 || deletingCategory._count.children > 0) && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {deletingCategory._count.products > 0 && (
                    <p>{t('deleteHasProducts', { count: deletingCategory._count.products })}</p>
                  )}
                  {deletingCategory._count.children > 0 && (
                    <p>{t('deleteHasChildren', { count: deletingCategory._count.children })}</p>
                  )}
                  <p className="mt-1 font-medium">{t('deleteReassignFirst')}</p>
                </div>
              )}
          </div>
        </Dialog>
      )}
      </PhoneSheet>
    </div>
  );
}
