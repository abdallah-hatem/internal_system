'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { Hourglass } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { businessToday } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { canKeepOpen, type RemainderPreview, type RemainderTag } from '@/lib/cycle-remainder';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Money } from '@/components/ui/money';
import { SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import {
  CarryPreview,
  MovableLinesFields,
  MovableLinesSkeleton,
  refreshAfterMove,
  useMovableLines,
  useMovePreview,
  type MovableLinesForm,
} from './movable-lines';

/**
 * "Keep the rest open" in a main cycle's header (§8, owner 2026-12-01, spec
 * 4): a core partner's, on a cycle selling with no remainder open and no
 * approved or paid settlement — the server's own gate, which has the last word.
 */
export function KeepOpenButton({
  cycle,
}: {
  cycle: {
    id: string;
    code: string;
    status: string;
    kind?: string | null;
    remainder?: RemainderTag | null;
    settlements?: { status: string }[];
  };
}) {
  const t = useTranslations('remainder');
  const allowed = useCan('cycleRemainder.keepOpen');
  const [open, setOpen] = useState(false);
  if (!allowed || !canKeepOpen(cycle)) return null;
  return (
    <>
      <button
        type="button"
        data-testid="keep-open"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground shadow-xs hover:bg-muted touch-manipulation"
      >
        <Hourglass className="h-4 w-4" aria-hidden="true" /> {t('keepOpen')}
      </button>
      {open && <KeepOpenDialog cycleId={cycle.id} cycleCode={cycle.code} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Keep the rest open (spec 4, 5): the units that go — everything on the shelf
 * and everything at shops by default, each line adjustable and never
 * overwritten once typed — the carry switch (on), why, the day, and the
 * result before confirming: the costs carried, what stays open (goods +
 * carried = capital) and each partner's share of it. One confirm.
 *
 * The lines, the costs table and the refresh after saving are Move
 * leftovers' own (`movable-lines.tsx`); only the target differs — the
 * cycle's remainder, made by the confirm.
 */
export function KeepOpenDialog({
  cycleId,
  cycleCode,
  onSaved,
  onClose,
}: {
  cycleId: string;
  cycleCode: string;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('remainder');
  const tt = useTranslations('transfers');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const queryClient = useQueryClient();

  const form = useMovableLines(cycleId);
  const { movable } = form;
  const [movedOn, setMovedOn] = useState(() => businessToday());
  const [reason, setReason] = useState('');
  const [carry, setCarry] = useState(true);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const submitting = useRef(false);

  const carryBlocked = movable?.carryRefusal
    ? apiError({ response: { data: { error: movable.carryRefusal } } }, tt('carryPreviewFailed'))
    : null;
  const carrying = carry && !carryBlocked;
  // What would stay open, worked out by the server as the confirm would —
  // nothing written (spec 4). Asked only with this open's own lines (spec 18).
  const preview = useMovePreview<RemainderPreview>({
    kind: 'keep-open',
    cycleId,
    url: `/cycles/${cycleId}/remainder/preview`,
    body: { ...form.chosen, carryCosts: carrying },
    enabled: form.anyChosen && form.ready && !movable?.refusal && !saved,
  });
  const cannot = movable?.refusal
    ? apiError({ response: { data: { error: movable.refusal } } }, t('cannotKeepOpen'))
    : null;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (!reason.trim()) return setRefusal(tt('reasonRequired'));
    const collected = form.collect();
    if (!collected.ok) return setRefusal(tt('qtyNotNumber', { product: collected.product }));
    const { lines, samples } = collected.chosen;
    if (lines.length === 0 && samples.length === 0) return setRefusal(tt('nothingChosen'));

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/cycles/${cycleId}/remainder`, {
        movedOn,
        reason: reason.trim(),
        lines,
        samples,
        carryCosts: carrying,
      });
    } catch (err) {
      setRefusal(apiError(err, t('keepFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    setSaved(true);
    await refreshAfterMove(queryClient);
    toast.success(t('kept'));
    onSaved?.();
    onClose();
  };

  const lineCount = form.products.length + form.samples.length;
  return (
    <Dialog
      data-shipment-dialog="keep-open"
      size="lg"
      title={t('keepOpenTitle')}
      subtitle={cycleCode}
      onClose={onClose}
      busy={pending}
      onSubmit={cannot ? undefined : (e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {!cannot && lineCount > 0 && <DialogPrimary pending={pending} label={t('confirm')} />}
        </>
      }
      bodyClassName="space-y-4"
    >
      {form.isLoading ? (
        <MovableLinesSkeleton />
      ) : cannot ? (
        <p role="alert" data-testid="keep-open-cannot" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {cannot}
        </p>
      ) : lineCount === 0 ? (
        <p data-testid="keep-open-nothing" className="text-sm text-muted-foreground">{t('nothingLeft')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('keepOpenHint')}</p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('keptOn')}
                <span aria-hidden="true" className="ms-1 text-destructive">*</span>
              </label>
              <DatePicker name="movedOn" required disableFuture value={movedOn} onChange={(v) => setMovedOn(v || businessToday())} />
            </div>
            <div>
              <label htmlFor="keep-open-reason" className="mb-1 block text-sm font-medium text-foreground">
                {tt('reason')}
                <span aria-hidden="true" className="ms-1 text-destructive">*</span>
              </label>
              <input
                id="keep-open-reason"
                data-testid="keep-open-reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setRefusal(null);
                }}
                placeholder={tph('keepOpenReason')}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
              />
            </div>
          </div>

          <MovableLinesFields form={form} onEdit={() => setRefusal(null)} totalLabel={t('goodsKept')} />
          <StillHeld form={form} />

          <div className="space-y-2">
            <Checkbox
              data-testid="move-carry"
              checked={carrying}
              disabled={!!carryBlocked}
              onChange={(e) => {
                setCarry(e.target.checked);
                setRefusal(null);
              }}
              label={tt('carryCosts', { cycle: cycleCode })}
            />
            {carryBlocked ? (
              <p data-testid="carry-blocked" className="text-xs text-muted-foreground">{carryBlocked}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{carrying ? t('carryHint') : t('carryOffHint')}</p>
            )}
            {carrying && form.anyChosen && (
              <CarryPreview preview={preview.data} loading={preview.isLoading} error={preview.error} cycleCode={cycleCode} />
            )}
          </div>

          {form.anyChosen && <StaysOpen preview={preview.data} error={carrying ? null : preview.error} loading={preview.isLoading} />}

          <DialogAlert message={refusal} />
        </>
      )}
    </Dialog>
  );
}

/**
 * What lowering a line leaves on the main part (S3): "The main part will still
 * hold 1 on the shelf and 2 at Shop B" — and its settlement waits for them.
 */
function StillHeld({ form }: { form: MovableLinesForm }) {
  const t = useTranslations('remainder');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  const fmt = (n: number) => formatNumber(n, { maximumFractionDigits: 3 });
  const parts = [
    ...(form.left.shelf > 0 ? [t('holdsShelf', { count: fmt(form.left.shelf) })] : []),
    ...form.left.shops.map((s) => t('holdsAtShop', { count: fmt(s.count), shop: s.shop })),
  ];
  if (parts.length === 0) return null;
  const what = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts);
  return (
    <p data-testid="keep-open-still-held" className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
      {t('mainStillHolds', { what })}
    </p>
  );
}

/**
 * What stays open — goods + carried costs = capital — and each partner's
 * share of it, as the server split it (the parent's own split, to the
 * piastre). While the first answer loads, the lines' shape.
 */
function StaysOpen({ preview, loading, error }: { preview: RemainderPreview | undefined; loading: boolean; error: unknown }) {
  const t = useTranslations('remainder');
  const apiError = useApiError();
  if (error) {
    return (
      <p data-testid="keep-open-preview-refused" className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
        {apiError(error, t('previewFailed'))}
      </p>
    );
  }
  if (loading || !preview) {
    return (
      <SkeletonRegion className="space-y-1">
        {repeat(4, (i) => (
          <SkeletonText key={i} className="w-full" />
        ))}
      </SkeletonRegion>
    );
  }
  return (
    <div data-testid="keep-open-result" className="space-y-2 rounded-lg border border-border p-3">
      <p data-testid="keep-open-capital" data-capital={preview.capitalEgp} className="text-sm font-medium text-foreground">
        {t.rich('staysOpen', {
          goods: () => <Money value={preview.goodsEgp} />,
          carried: () => <Money value={preview.carriedEgp} />,
          capital: () => <Money value={preview.capitalEgp} />,
        })}
      </p>
      <p className="text-xs text-muted-foreground">{t('sharesHint')}</p>
      <dl className="divide-y divide-border text-sm">
        {preview.shares.map((s) => (
          <div key={s.participantId} data-testid="keep-open-share" data-name={s.name} data-amount={s.shareEgp} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="min-w-0 break-words text-foreground">
              <bdi>{s.name}</bdi>
              {s.sharePct !== null && (
                <span className="ms-2 text-xs text-muted-foreground">
                  <bdi dir="ltr">{s.sharePct}%</bdi>
                </span>
              )}
            </dt>
            <dd className="shrink-0 whitespace-nowrap tabular-nums text-foreground">
              <Money value={s.shareEgp} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
