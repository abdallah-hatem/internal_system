'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Edit, Info, Plus, TrendingDown, TrendingUp } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { selectOnFocus } from '@/lib/select-on-focus';
import { useDialogSend } from '@/lib/use-dialog-send';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/toast';
import { EmptyState } from '@/components/ui/empty-state';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { EffectPanel, EffectRow } from '@/components/ui/form-parts';
import { popupInputClass } from '@/components/ui/popup-fields';
import { FieldMark } from '@/components/ui/fields';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';

/**
 * The exchange-rate page (BUSINESS_LOGIC §22, owner 2026-10-16): every
 * currency with its rate to EGP and its last move, a card each (owner
 * 2026-12-22, Settings design B). A core partner
 * changes a rate or adds a currency; everyone else reads.
 *
 * These rates only prefill forms — a purchase order, a shipping leg, a ledger
 * entry or a friend's payment keeps the rate it was recorded at — and the page
 * says so, so nobody edits one expecting history to move with it.
 *
 * The rules (above zero, at most four decimals, EGP fixed at 1, a new code is
 * three letters and not already here) are the server's; refusals come back
 * coded and are shown in the dialog, translated.
 */
export interface RateRow {
  code: string;
  rateToEgp: string | number | null;
  updatedAt: string;
  /** The server brings it up to date every day (§22, owner 2026-12-28). */
  daily?: boolean;
  /** What it was before its last change, and when that was. Null when no such change is on record. */
  lastMove?: { from: string | number | null; at: string } | null;
}

const BASE = 'EGP';

/** The currencies a business like this deals in are a handful. */
const RATE_SKELETONS = 4;

/** What a person typed as a rate, cleaned the way the other rate fields are. */
const rateText = (value: string) => value.replace(/[^\d.]/g, '');

/** At least two decimals, as money reads; up to the four a rate may have. */
const FIGURE = { minimumFractionDigits: 2, maximumFractionDigits: 4 };

const CARD = 'rounded-xl border border-t-[3px] border-border bg-card p-4';

export function ExchangeRates() {
  const t = useTranslations('fxRates');
  const mayEdit = useCan('fxRate.edit');
  const mayAdd = useCan('fxRate.add');
  const [editing, setEditing] = useState<RateRow | null>(null);
  const [adding, setAdding] = useState(false);

  const { data = [], isLoading } = useQuery<RateRow[]>({
    queryKey: ['currency-rates', 'list'],
    queryFn: () => api.get('/currency-rates').then((r) => r.data.data ?? r.data),
  });
  // The pound first: it is what every other card is counted in.
  const rows = [...data].sort((a, b) => Number(b.code === BASE) - Number(a.code === BASE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        {mayAdd && (
          <button
            type="button"
            data-testid="add-currency"
            onClick={() => setAdding(true)}
            className="main-button inline-flex cursor-pointer justify-center items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> {t('add')}
          </button>
        )}
      </div>

      <p data-testid="prefill-only" className="flex items-start gap-2 rounded-lg border border-info/30 bg-info/10 px-3 py-2.5 text-sm text-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />
        {t('prefillOnly')}
      </p>

      {isLoading ? (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {repeat(RATE_SKELETONS, (i) => (
              <div key={i} data-testid="skeleton-row" className={CARD}>
                <div className="min-h-11">
                  <SkeletonText size="lg" className="w-12" />
                  <SkeletonText size="xs" className="w-24" />
                </div>
                <Skeleton className="mt-2 h-10 w-28 rounded" />
                <SkeletonText size="xs" className="w-32" lineClassName="mt-1" />
              </div>
            ))}
          </SkeletonGroup>
        </>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          <EmptyState
            icon={ArrowLeftRight}
            title={t('emptyTitle')}
            description={t('emptyHint')}
            action={mayAdd ? { label: t('add'), onClick: () => setAdding(true) } : undefined}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <RateCard key={r.code} row={r} onEdit={mayEdit && r.code !== BASE ? () => setEditing(r) : undefined} />
          ))}
          {mayAdd && (
            <button
              type="button"
              data-testid="add-currency-tile"
              onClick={() => setAdding(true)}
              className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-input bg-card p-4 text-sm font-medium text-muted-foreground hover:border-primary hover:text-primary"
            >
              <Plus className="size-6" />
              {t('add')}
            </button>
          )}
        </div>
      )}

      {/* The free source asks for this link on the page that shows its rates. */}
      {rows.some((r) => r.daily) && (
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" dir="ltr" className="inline-block text-xs text-muted-foreground hover:underline">
          {t('sourceLink')}
        </a>
      )}

      {editing && <EditRateDialog row={editing} onClose={() => setEditing(null)} />}
      {adding && <AddCurrencyDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

/** One currency: its code and name, its rate large, and how it last moved. */
function RateCard({ row, onEdit }: { row: RateRow; onEdit?: () => void }) {
  const t = useTranslations('fxRates');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  const base = row.code === BASE;
  const none = row.rateToEgp === null;
  const name = currencyName(row.code, locale);
  return (
    <div
      data-testid="rate-row"
      data-code={row.code}
      className={`${CARD} ${base ? 'border-t-chip-primary' : none ? 'border-t-chip-warning' : 'border-t-chip-info'}`}
    >
      <div className="flex min-h-11 items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground"><bdi>{row.code}</bdi></h2>
          {name && <p className="text-xs text-muted-foreground">{name}</p>}
        </div>
        {base && (
          <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{t('base')}</span>
        )}
        {onEdit && (
          <button
            type="button"
            data-testid="edit-rate"
            aria-label={t('editTitle', { currency: row.code })}
            title={t('editTitle', { currency: row.code })}
            onClick={onEdit}
            className="-me-2 -mt-2 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary"
          >
            <Edit className="size-4" />
          </button>
        )}
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 text-foreground">
        <span data-testid="rate-value" dir="ltr" className="font-display text-4xl font-bold tabular-nums">
          {none ? '—' : formatNumber(row.rateToEgp, FIGURE)}
        </span>
        <span className="text-sm text-muted-foreground">{BASE}</span>
      </p>
      <p data-testid="rate-move" className="mt-1 text-xs text-muted-foreground">
        {base ? t('baseNote') : none ? <span className="text-warning">{t('noRateNote')}</span> : <Move row={row} />}
      </p>
      {row.daily && (
        <p data-testid="rate-daily" className="mt-1 text-xs text-muted-foreground">{t('dailyNote')}</p>
      )}
    </div>
  );
}

/** "▲ 0.07 since Dec 14": a rate that rose costs more pounds, so it reads as the bad news it is. */
function Move({ row }: { row: RateRow }) {
  const t = useTranslations('fxRates');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const move = row.lastMove;
  if (!move) return t('changedOn', { date: formatDate(row.updatedAt) });
  if (move.from === null) return t('firstSet', { date: formatDate(move.at) });
  const by = Number(row.rateToEgp) - Number(move.from);
  const rose = by > 0;
  const Icon = rose ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span data-move={rose ? 'rose' : 'fell'} className={`inline-flex items-center gap-1 font-semibold ${rose ? 'text-destructive' : 'text-success'}`}>
        <Icon className="size-3.5" aria-hidden="true" />
        <span className="sr-only">{rose ? t('rose') : t('fell')}</span>
        <span dir="ltr">{formatNumber(Math.abs(by), FIGURE)}</span>
      </span>
      {t('since', { date: formatDate(move.at) })}
    </span>
  );
}

/** "Chinese yuan" / "يوان صيني"; nothing for a code nobody has named. */
function currencyName(code: string, locale: string): string | null {
  try {
    const name = new Intl.DisplayNames(locale, { type: 'currency' }).of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}

/** After any change: this list, and the map every money form prefills from. */
function useRefreshRates() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['currency-rates'] });
    void qc.invalidateQueries({ queryKey: ['currencyRates'] });
  };
}

function RateField({
  id,
  currency,
  value,
  onChange,
}: {
  id: string;
  currency: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('fxRates');
  const tph = useTranslations('placeholders');
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {t('rateFor', { currency: currency || '—' })}
        <FieldMark required />
      </label>
      <input
        id={id}
        name="rateToEgp"
        data-testid="rate-input"
        inputMode="decimal"
        autoComplete="off"
        required
        placeholder={tph('fxRate')}
        value={value}
        onChange={(e) => onChange(rateText(e.target.value))}
        {...selectOnFocus}
        dir="ltr"
        className={cn(popupInputClass, 'tabular-nums')}
      />
      <p className="mt-1 text-xs text-muted-foreground">{t('rateHint')}</p>
    </div>
  );
}

function EditRateDialog({ row, onClose }: { row: RateRow; onClose: () => void }) {
  const t = useTranslations('fxRates');
  const tc = useTranslations('common');
  const { formatNumber } = useNumberFormat();
  const { addToast } = useToast();
  const refresh = useRefreshRates();
  const [rate, setRate] = useState(row.rateToEgp === null ? '' : String(Number(row.rateToEgp)));
  const { pending, refusal, setRefusal, send } = useDialogSend(t('saveFailed'));

  const by = Number(rate) - Number(row.rateToEgp);
  const figure = (value: number) => (
    <span dir="ltr">
      {formatNumber(value, FIGURE)} {BASE}
    </span>
  );

  return (
    <Dialog
      data-fx-dialog="edit"
      size="sm"
      title={t('editTitle', { currency: row.code })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (!rate) return;
        void send(async () => {
          await api.put(`/currency-rates/${row.code}`, { rateToEgp: Number(rate) });
          refresh();
          addToast(t('saved', { currency: row.code }), 'success');
          onClose();
        });
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <RateField id="fx-edit-rate" currency={row.code} value={rate} onChange={(v) => { setRate(v); setRefusal(null); }} />
      {row.rateToEgp !== null && (
        <EffectPanel testId="fx-edit-effect" className="sm:min-h-0">
          <EffectRow label={t('rateNow')} value={figure(Number(row.rateToEgp))} />
          {/* A currency that rose costs more pounds: the same colours as the card. */}
          {Number(rate) > 0 && Math.abs(by) >= 0.00005 && (
            <EffectRow testId="fx-edit-move" label={by > 0 ? t('rose') : t('fell')} tone={by > 0 ? 'bad' : 'good'} value={figure(Math.abs(by))} />
          )}
        </EffectPanel>
      )}
      {row.daily && <p data-testid="fx-daily-hint" className="text-xs text-muted-foreground">{t('dailyHint')}</p>}
      <DialogAlert message={refusal} testId="fx-refusal" />
    </Dialog>
  );
}

function AddCurrencyDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('fxRates');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { addToast } = useToast();
  const refresh = useRefreshRates();
  const [code, setCode] = useState('');
  const [rate, setRate] = useState('');
  const { pending, refusal, setRefusal, send } = useDialogSend(t('saveFailed'));

  return (
    <Dialog
      data-fx-dialog="add"
      size="sm"
      title={t('addTitle')}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (!code || !rate) return;
        void send(async () => {
          await api.post('/currency-rates', { code, rateToEgp: Number(rate) });
          refresh();
          addToast(t('added', { currency: code }), 'success');
          onClose();
        });
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={t('add')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <div>
        <label htmlFor="fx-add-code" className="mb-1 block text-sm font-medium text-foreground">
          {t('code')}
          <FieldMark required />
        </label>
        <input
          id="fx-add-code"
          name="code"
          data-testid="code-input"
          autoComplete="off"
          required
          maxLength={3}
          placeholder={tph('currencyCode')}
          value={code}
          onChange={(e) => {
            // Letters only, upper case: the code is ISO 4217's three letters.
            setCode(e.target.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 3));
            setRefusal(null);
          }}
          dir="ltr"
          className={cn(popupInputClass, 'uppercase')}
        />
        <p className="mt-1 text-xs text-muted-foreground">{t('codeHint')}</p>
      </div>
      <RateField id="fx-add-rate" currency={code} value={rate} onChange={(v) => { setRate(v); setRefusal(null); }} />
      <DialogAlert message={refusal} testId="fx-refusal" />
    </Dialog>
  );
}
