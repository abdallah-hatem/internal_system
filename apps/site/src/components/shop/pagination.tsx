import type { PaginatedMeta } from '@sf/shared';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';

/** Always shown, even when everything fits on one page: the summary and first / previous / pages / next / last. */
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
      <Link href={href(p)} scroll={false} aria-label={label}>
        {icon}
      </Link>
    );
  return (
    <div className="pager">
      <span className="sumtxt">{meta.total === 0 ? t('summaryNone') : t('summary', { from, to, total: meta.total })}</span>
      <nav aria-label={t('pagination')}>
        {step(1, t('first'), <><Icon name="caretLeft" weight="bold" className="flip-r" /><Icon name="caretLeft" weight="bold" className="flip-r -ms-2.5" /></>, page <= 1)}
        {step(page - 1, t('prev'), <Icon name="caretLeft" weight="bold" className="flip-r" />, page <= 1)}
        {pages.map((p) => (
          <Link key={p} href={href(p)} scroll={false} aria-label={t('page', { n: p })} aria-current={p === page ? 'page' : undefined}>
            {p}
          </Link>
        ))}
        {step(page + 1, t('next'), <Icon name="caretRight" weight="bold" className="flip-r" />, page >= last)}
        {step(last, t('last'), <><Icon name="caretRight" weight="bold" className="flip-r" /><Icon name="caretRight" weight="bold" className="flip-r -ms-2.5" /></>, page >= last)}
      </nav>
    </div>
  );
}
