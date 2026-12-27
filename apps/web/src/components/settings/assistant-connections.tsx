'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Loader2, Unplug } from '@/components/ui/icons';

import { api, MCP_SERVER_URL } from '../../lib/api';
import { useApiError } from '../../lib/api-error';
import { useDateFormat } from '../../lib/dates';
import { Button } from '../ui/button';
import { useToast } from '../ui/toast';
import { Skeleton, SkeletonRegion, SkeletonText } from '../ui/skeleton';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ROW_BUTTON, ROW_PANEL, SettingRow } from './setting-row';

/** One Claude app the partner has signed in, as the API lists it. */
interface Connection {
  /** The OAuth client's id: what DELETE takes. */
  id: string;
  clientName: string | null;
  connectedAt: string;
  lastRefreshedAt: string | null;
}

const CONNECTIONS_KEY = ['assistant-connections'];

/**
 * Settings → Claude connections (BUSINESS_LOGIC §16).
 *
 * Each Claude app a partner signs in — the phone, a laptop — is its own
 * connection, so each can be ended alone: a lost phone is disconnected without
 * touching the laptop and without a password change. Disconnect all asks first,
 * because it ends every app at once and each then has to be signed in again.
 *
 * One row of Settings (owner 2026-12-27): how many apps are connected, and a
 * button that opens the list, or how to connect the first one.
 *
 * Core partners only — the API refuses anyone else — so the page renders this
 * for them alone rather than showing a section that can only fail.
 *
 * The list is re-fetched after every disconnect, success or not. A 404 means
 * the app was already gone (disconnected on another tab, or lapsed), and the
 * list catching up is the right answer to that too.
 */
export function AssistantConnections() {
  const { formatDate } = useDateFormat();
  const t = useTranslations('claudeConnections');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmingAll, setConfirmingAll] = useState(false);

  const { data: connections, isLoading, isError } = useQuery({
    queryKey: CONNECTIONS_KEY,
    queryFn: () =>
      api.get('/auth/assistant-connections').then((r) => r.data.data as Connection[]),
  });

  const nameOf = (c: Connection) => c.clientName || t('unnamed');
  const refresh = () => queryClient.invalidateQueries({ queryKey: CONNECTIONS_KEY });

  const disconnectOne = useMutation({
    mutationFn: (c: Connection) => api.delete(`/auth/assistant-connections/${c.id}`),
    onSuccess: (_res, c) => toast.success(t('disconnected', { name: nameOf(c) })),
    onError: (err) => toast.error(apiError(err, t('failed'))),
    onSettled: refresh,
  });

  const disconnectAll = async () => {
    try {
      await api.delete('/auth/assistant-connections');
    } finally {
      void refresh();
    }
    setConfirmingAll(false);
    toast.success(t('allDisconnected'));
  };

  const list = connections ?? [];
  const busy = disconnectOne.isPending;

  return (
    <section data-testid="claude-connections" aria-labelledby="claude-connections-title">
      <SettingRow
        icon={Bot}
        title={t('title')}
        titleId="claude-connections-title"
        hint={
          isLoading ? (
            <SkeletonRegion>
              <SkeletonText size="xs" className="w-40" data-testid="skeleton-row" />
            </SkeletonRegion>
          ) : isError ? (
            <p role="alert" className="text-destructive">{t('loadFailed')}</p>
          ) : (
            <p>{list.length === 0 ? t('empty') : t('count', { count: list.length })}</p>
          )
        }
      >
        {isLoading ? (
          <Skeleton className="h-11 w-24 rounded-lg sm:h-9" />
        ) : isError ? null : (
          <button
            type="button"
            data-testid="claude-toggle"
            aria-expanded={open}
            aria-controls="claude-details"
            onClick={() => setOpen((now) => !now)}
            className={ROW_BUTTON}
          >
            {open ? tc('close') : list.length === 0 ? t('connect') : t('manage')}
          </button>
        )}
      </SettingRow>

      {open && !isLoading && !isError && (
        <div id="claude-details" className={`space-y-3 ${ROW_PANEL}`}>
          <p className="max-w-prose text-sm text-muted-foreground">{list.length === 0 ? t('howTo') : t('intro')}</p>
          {list.length === 0 ? (
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">{t('serverUrl')}</p>
              {/* A URL reads left to right in both languages. */}
              <code
                dir="ltr"
                className="block rounded-lg border border-border bg-muted px-3 py-2 text-start text-sm break-all text-foreground select-all"
              >
                {MCP_SERVER_URL}
              </code>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {list.map((c) => {
                  const ending = disconnectOne.isPending && disconnectOne.variables?.id === c.id;
                  return (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground break-words">{nameOf(c)}</p>
                        <p className="text-xs text-muted-foreground">
                          {t('connected', { date: formatDate(c.connectedAt, { includeTime: true }) })}
                          {' · '}
                          {c.lastRefreshedAt
                            ? t('lastRefreshed', {
                                date: formatDate(c.lastRefreshedAt, { includeTime: true }),
                              })
                            : t('neverRefreshed')}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => disconnectOne.mutate(c)}
                        disabled={busy}
                        aria-label={t('disconnectOne', { name: nameOf(c) })}
                        className="min-h-11 rounded-lg"
                      >
                        {ending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <Unplug className="h-4 w-4" aria-hidden />
                        )}
                        {t('disconnect')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setConfirmingAll(true)}
                disabled={busy}
                className="min-h-11 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                {t('disconnectAll')}
              </Button>
            </>
          )}
        </div>
      )}

      {confirmingAll && (
        <ConfirmDialog
          title={t('confirmAllTitle')}
          outcomes={[
            { kind: 'stops', what: t('confirmAllStops') },
            { kind: 'stays', what: t('confirmAllStays') },
          ]}
          confirmLabel={t('disconnectAll')}
          failed={t('failed')}
          refusalTestId="disconnect-refusal"
          onConfirm={disconnectAll}
          onClose={() => setConfirmingAll(false)}
        />
      )}
    </section>
  );
}
