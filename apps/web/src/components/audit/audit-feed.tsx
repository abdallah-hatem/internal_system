'use client';

import type { MouseEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Eye, Settings } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { businessToday, formatLongDay, useDateFormat } from '@/lib/dates';
import { initials } from '@/lib/initials';
import { useCodeLabel } from '@/lib/labels';
import { auditChanges, leadChange, useAuditValues } from './audit-changes';
import { AuditRecord, type AuditRecordRef } from './audit-record';

export interface AuditLog extends AuditRecordRef {
  id: string;
  actorUserId?: string | null;
  actor?: { email: string; displayName?: string | null } | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  occurredAt: string;
}

/** The rows under the business day they happened on, both in the order given (newest first). */
export function byDay<T extends { occurredAt: string }>(logs: T[]): { day: string; logs: T[] }[] {
  const days: { day: string; logs: T[] }[] = [];
  for (const log of logs) {
    const day = businessToday(new Date(log.occurredAt));
    const last = days[days.length - 1];
    if (last?.day === day) last.logs.push(log);
    else days.push({ day, logs: [log] });
  }
  return days;
}

/** The audit log read as sentences, a card a day (owner 2026-12-22, Settings design B). */
export function AuditFeed({
  logs,
  nameOf,
  onOpen,
}: {
  logs: AuditLog[];
  nameOf: (log: AuditLog) => string;
  onOpen: (log: AuditLog) => void;
}) {
  const locale = useLocale();
  return (
    <div className="space-y-6">
      {byDay(logs).map(({ day, logs: rows }) => (
        <section key={day} data-testid="audit-day" data-day={day}>
          <h2 className="mb-2 text-sm font-bold text-muted-foreground">{formatLongDay(day, locale)}</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {rows.map((log) => (
              <AuditRow key={log.id} log={log} who={nameOf(log)} onOpen={() => onOpen(log)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function AuditRow({ log, who, onOpen }: { log: AuditLog; who: string; onOpen: () => void }) {
  const t = useTranslations('auditLogs');
  const tc = useTranslations('common');
  const codeLabel = useCodeLabel();
  const { formatTime } = useDateFormat();
  const { fieldName, show } = useAuditValues(log.entityType, log.beforeJson, log.afterJson);

  const lead = leadChange(log.beforeJson, log.afterJson);
  const more = lead ? auditChanges(log.beforeJson, log.afterJson).length - 1 : 0;
  // A record that is gone, or that the API cannot name, is only its noun: said once.
  const named = !!(log.entityLabel || log.entityAmount);
  const say = t.has(`says.${log.action}`) ? log.action : 'other';

  // The whole row opens the detail; a link inside it goes where it says. On a
  // phone the row is the button, and the eye is there only for a screen reader.
  const open = (e: MouseEvent<HTMLLIElement>) => {
    if (!(e.target as HTMLElement).closest('a, button')) onOpen();
  };

  return (
    <li
      data-testid="audit-row"
      data-action={log.action}
      onClick={open}
      className="flex cursor-pointer items-start gap-3 px-3 py-3 hover:bg-muted sm:px-4"
    >
      <span
        aria-hidden="true"
        className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
          log.actorUserId ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
        }`}
      >
        {log.actorUserId ? initials(who) : <Settings className="size-4" />}
      </span>
      <div className="min-w-0 flex-1 pt-1.5 text-sm">
        <p data-testid="audit-sentence" className="break-words text-foreground">
          {t.rich(`says.${say}`, {
            action: codeLabel('auditAction', log.action),
            noun: t.has(`nouns.${log.entityType}`) ? t(`nouns.${log.entityType}`) : codeLabel('entityType', log.entityType),
            who: () => (
              <strong key="who" data-testid="audit-actor">
                <LatinText>{who}</LatinText>
              </strong>
            ),
            rec: () => (named ? <AuditRecord key="rec" log={log} className="font-semibold" /> : null),
          })}
        </p>
        {lead && (
          <p data-testid="audit-lead" className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
            <span>{fieldName(lead.key)}:</span>
            <LatinText className="min-w-0 break-words text-destructive line-through">{show(lead.key, lead.from)}</LatinText>
            <ArrowRight className="size-3.5 shrink-0 rtl:rotate-180" aria-label={t('changedTo')} />
            <LatinText className="min-w-0 break-words text-success">{show(lead.key, lead.to)}</LatinText>
            {more > 0 && <span className="text-xs">{t('moreChanges', { count: more })}</span>}
          </p>
        )}
      </div>
      <time dateTime={log.occurredAt} className="shrink-0 whitespace-nowrap pt-2 text-xs text-muted-foreground">
        {formatTime(log.occurredAt)}
      </time>
      <button
        type="button"
        onClick={onOpen}
        title={tc('view')}
        aria-label={tc('view')}
        className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary max-sm:sr-only"
      >
        <Eye className="size-4" />
      </button>
    </li>
  );
}
