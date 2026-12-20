import type { PaginatedMeta } from '@sf/shared';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icons';
import { PageLink } from './page-link';

/**
 * The summary and previous / pages / next. Nothing at all when there are no results (the empty state
 * says so), and the summary alone when everything fits on one page.
 */
export async function Pagination({
  meta,
  basePath,
  query,
}: {
  meta: PaginatedMeta;
  basePath: string;
  query: (over: Record<string, string | number | undefined>) => Record<string, string>;
}) {
  const t = await getTranslations('products');
  if (meta.total === 0) return null;
  const last = Math.max(1, meta.totalPages);
  const page = Math.min(meta.page, last);
  const from = meta.total === 0 ? 0 : (page - 1) * meta.pageSize + 1;
  const to = Math.min(meta.total, page * meta.pageSize);
  const pages: number[] = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(last, page + 2); p++) pages.push(p);
  const href = (p: number) => ({ pathname: basePath, query: query({ page: p }) });
  const step = (p: number, label: string, icon: ReactNode, disabled: boolean) =>
    disabled ? (
      <span className="pg" aria-hidden="true">
        {icon}
      </span>
    ) : (
      <PageLink href={href(p)} aria-label={label}>
        {icon}
      </PageLink>
    );
  return (
    <div className="pager">
      <span className="sumtxt">{t('summary', { from, to, total: meta.total })}</span>
      {last > 1 && (
        <nav aria-label={t('pagination')}>
          {step(page - 1, t('prev'), <Icon name="caretLeft" weight="bold" className="flip-r" />, page <= 1)}
          {pages.map((p) => (
            <PageLink key={p} href={href(p)} aria-label={t('page', { n: p })} aria-current={p === page ? 'page' : undefined}>
              {p}
            </PageLink>
          ))}
          {step(page + 1, t('next'), <Icon name="caretRight" weight="bold" className="flip-r" />, page >= last)}
        </nav>
      )}
    </div>
  );
}
