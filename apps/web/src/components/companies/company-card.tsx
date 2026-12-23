'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Edit, Mail, MessageCircle, Phone, Trash2, type IconComponent } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { initials } from '@/lib/initials';
import { mailHref, telHref, whatsappHref } from '@/lib/reach';

/** How a company is reached. Every one of them is optional and typed freely. */
export interface CompanyReach {
  phone?: string | null;
  email?: string | null;
  whatsapp?: string | null;
  wechat?: string | null;
}

export interface CompanyCardData {
  name: string;
  /** Under the name: the country; a contact person and where they carry to. */
  line?: ReactNode;
  reach: CompanyReach;
}

/** What they were bought from, or paid: a figure per currency, and a line under it. */
export interface CompanyFigure {
  label: string;
  amounts: { currency: string; amount: string }[];
  /** Said instead of a figure when there is none. */
  none: string;
  history: ReactNode;
}

const SHELL = 'flex flex-col overflow-hidden rounded-xl border border-border bg-card';
const PILL =
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted sm:min-h-8';
const ICON_BUTTON =
  'inline-flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted sm:size-8';

/**
 * A supplier's or a shipping provider's card (owner 2026-12-24, design A for
 * both): who they are, what they were paid in all, and every way to reach them
 * one tap away. One definition, so the two pages and the forms that make them
 * agree.
 */
export function CompanyCard({
  company,
  figure,
  onEdit,
  onDelete,
  testId,
}: {
  company: CompanyCardData;
  figure: CompanyFigure;
  /** Left out for a reader who may not. */
  onEdit?: () => void;
  onDelete?: () => void;
  testId: string;
}) {
  const tc = useTranslations('common');
  const ways = useWays(company.reach);
  const { phone, email, whatsapp } = company.reach;
  // The numbers themselves, for a desk with no phone to dial from. A WhatsApp
  // number nothing can open is written here too, or it would be nowhere.
  const written = [
    { value: phone, ltr: true },
    { value: whatsapp && !whatsappHref(whatsapp) ? whatsapp : null, ltr: true },
    { value: email, ltr: false },
  ].filter((w) => w.value);

  return (
    <article data-testid={testId} className={SHELL}>
      <div className="flex-1 space-y-3 p-4">
        <Identity company={company} />
        <div>
          <p className="text-xs text-muted-foreground">{figure.label}</p>
          <div data-testid="company-figure" className="flex flex-wrap items-baseline gap-x-4">
            {figure.amounts.length === 0 ? (
              <p className="text-base font-semibold text-muted-foreground">{figure.none}</p>
            ) : (
              figure.amounts.map((a) => (
                <Money
                  key={a.currency}
                  value={a.amount}
                  currency={a.currency}
                  className="font-display text-2xl leading-tight font-extrabold tabular-nums text-foreground"
                />
              ))
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{figure.history}</p>
        </div>
        {written.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {written.map((w) => (
              <LatinText key={w.value} truncate dir={w.ltr ? 'ltr' : 'auto'}>
                {w.value}
              </LatinText>
            ))}
          </p>
        )}
      </div>
      {(ways.length > 0 || onEdit || onDelete) && (
        <div className="flex items-center gap-2 border-t border-border px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap gap-2">
            {ways.map((w) => (
              <Way key={w.key} way={w} />
            ))}
          </div>
          <div className="flex shrink-0 items-center">
            {onEdit && (
              <button type="button" data-testid="edit-action" title={tc('edit')} aria-label={`${tc('edit')}: ${company.name}`} onClick={onEdit} className={`${ICON_BUTTON} hover:text-foreground`}>
                <Edit className="size-4.5" />
              </button>
            )}
            {onDelete && (
              <button type="button" data-testid="delete-action" title={tc('delete')} aria-label={`${tc('delete')}: ${company.name}`} onClick={onDelete} className={`${ICON_BUTTON} hover:text-destructive`}>
                <Trash2 className="size-4.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

/** The card beside the form that makes it, building as it is typed. Nothing on it to press. */
export function CompanyCardPreview({ company, noName, hint }: { company: CompanyCardData; noName: string; hint?: string }) {
  const t = useTranslations('companyCard');
  const ways = useWays(company.reach);
  return (
    // The fields say all of it already; a screen reader need not hear it twice.
    <div aria-hidden="true" data-testid="company-preview" className="space-y-2.5 rounded-xl bg-muted p-4 sm:min-h-full">
      <p className="text-xs text-muted-foreground">{t('previewTitle')}</p>
      <div className={`${SHELL} gap-3 p-4`}>
        <Identity company={company} noName={noName} />
        {ways.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {ways.map((w) => (
              <span key={w.key} className={`${PILL} cursor-default! hover:bg-card!`}>
                <w.icon className="size-4 text-muted-foreground" />
                {w.label}
              </span>
            ))}
          </div>
        )}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Identity({ company, noName }: { company: CompanyCardData; noName?: string }) {
  const named = company.name.trim();
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="flex size-[42px] shrink-0 items-center justify-center rounded-lg bg-primary/12 font-display text-lg font-extrabold text-primary"
      >
        {initials(company.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-sm leading-snug font-bold [overflow-wrap:anywhere] ${named ? 'text-foreground' : 'text-muted-foreground'}`}>
          {named ? <LatinText>{named}</LatinText> : noName}
        </p>
        {company.line && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{company.line}</p>}
      </div>
    </div>
  );
}

interface WayToReach {
  key: 'call' | 'whatsapp' | 'wechat' | 'email';
  icon: IconComponent;
  label: string;
  value: string;
  /** Null for WeChat: it has no link, so its button copies the ID. */
  href: string | null;
}

/** The ways that really work: a field left empty, or holding no number, makes no button. */
function useWays(reach: CompanyReach): WayToReach[] {
  const t = useTranslations('companyCard');
  const ways: (WayToReach | null)[] = [
    way('call', Phone, t('call'), reach.phone, telHref(reach.phone)),
    way('wechat', MessageCircle, t('wechat'), reach.wechat, null),
    way('whatsapp', MessageCircle, t('whatsapp'), reach.whatsapp, whatsappHref(reach.whatsapp)),
    way('email', Mail, t('email'), reach.email, mailHref(reach.email)),
  ];
  return ways.filter((w) => w !== null);
}

function way(
  key: WayToReach['key'],
  icon: IconComponent,
  label: string,
  raw: string | null | undefined,
  href: string | null,
): WayToReach | null {
  const value = raw?.trim();
  if (!value || (key !== 'wechat' && !href)) return null;
  return { key, icon, label, value, href };
}

function Way({ way: { key, icon: Icon, label, value, href } }: { way: WayToReach }) {
  const t = useTranslations('companyCard');
  const { addToast } = useToast();
  const name = `${label}: ${value}`;
  const inside = (
    <>
      <Icon className="size-4 text-muted-foreground" />
      {label}
    </>
  );
  if (href) {
    return (
      <a
        href={href}
        data-testid={`reach-${key}`}
        aria-label={name}
        title={value}
        {...(key === 'whatsapp' && { target: '_blank', rel: 'noopener noreferrer' })}
        className={PILL}
      >
        {inside}
      </a>
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      addToast(t('wechatCopied', { id: value }), 'success');
    } catch {
      // Not allowed to copy: the ID is said, so it can still be typed.
      addToast(t('wechatIs', { id: value }), 'info');
    }
  };
  return (
    <button type="button" data-testid={`reach-${key}`} aria-label={name} title={value} onClick={() => void copy()} className={PILL}>
      {inside}
    </button>
  );
}

/** Traced from the card above: change one, change the other. */
export function CompanyCardSkeleton({ actions }: { actions: number }) {
  return (
    <div data-testid="skeleton-row" className={SHELL}>
      <div className="flex-1 space-y-3 p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="size-[42px] shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <SkeletonText className="w-3/5" />
            <SkeletonText size="xs" className="w-1/3" />
          </div>
        </div>
        <div>
          <SkeletonText size="xs" className="w-20" />
          <Skeleton className="h-[30px] w-36 rounded" />
          <SkeletonText size="xs" className="mt-1.5 w-40" />
        </div>
        <SkeletonText size="xs" className="w-28" />
      </div>
      <div className="flex items-center gap-2 border-t border-border px-4 py-2.5">
        <div className="flex flex-1 gap-2">
          <Skeleton className="h-11 w-18 rounded-lg sm:h-8" />
          <Skeleton className="h-11 w-22 rounded-lg sm:h-8" />
        </div>
        {repeat(actions, (i) => (
          <Skeleton key={i} className="size-11 rounded-lg sm:size-8" />
        ))}
      </div>
    </div>
  );
}
