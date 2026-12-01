'use client';

import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { businessToday } from '@/lib/dates';
import { useAllRecords } from '@/lib/list-all';
import { api } from '@/lib/api';
import { transferTargets, type TransferPreview } from '@/lib/stock-transfer';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import {
  CarryPreview,
  MovableLinesFields,
  MovableLinesSkeleton,
  refreshAfterMove,
  useMovableLines,
  useMovePreview,
} from './movable-lines';

export { TRANSFER_QUERY_KEYS, movableKey } from './movable-lines';

/**
 * Move a cycle's leftovers to another cycle at their cost (BUSINESS_LOGIC §8,
 * L5): pick the cycle that takes them, the day, why, and per product how many.
 * Every product starts at all of it, the usual case; a number typed is never
 * overwritten. (The link to start a new cycle for them was taken out on
 * 2026-12-01, spec 6: a cycle's slow tail is kept open in its remainder now.)
 *
 * The server has the last word on every rule (`StockTransfersService`); a
 * refusal is shown here, translated, with the dialog left open. When the cycle
 * cannot hand anything on at all, the dialog says why instead of a form.
 *
 * `onSaved` runs once the server accepted the move, before the dialog closes,
 * so a caller can tell a save from a cancel (the unsold-stock prompt retries
 * paying out after a save).
 */
export function MoveLeftoversDialog({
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
  const t = useTranslations('transfers');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const codeLabel = useCodeLabel();
  const toast = useToast();
  const queryClient = useQueryClient();

  const form = useMovableLines(cycleId);
  const { movable } = form;
  const { items: cycles } = useAllRecords(['cycles'], '/cycles');
  const targets = useMemo(
    () => transferTargets((Array.isArray(cycles) ? cycles : []) as { id: string; code: string; status: string }[], cycleId),
    [cycles, cycleId],
  );

  const [toCycleId, setToCycleId] = useState('');
  const [movedOn, setMovedOn] = useState(() => businessToday());
  const [reason, setReason] = useState('');
  // Carry their share of this cycle's costs (§8, owner 2026-12-01): on by
  // default — the owner asked for the move "all in one go".
  const [carry, setCarry] = useState(true);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Saved: nothing is previewed again, whatever is read afterwards (spec 18).
  const [saved, setSaved] = useState(false);
  const submitting = useRef(false);

  // The server says the costs cannot be carried now (an approved or paid
  // settlement, no goods cost): the switch is off and says why, rather than
  // the move being refused at confirm (decision 2026-12-01).
  const carryBlocked = movable?.carryRefusal
    ? apiError({ response: { data: { error: movable.carryRefusal } } }, t('carryPreviewFailed'))
    : null;
  const carrying = carry && !carryBlocked;
  // What the server would move and carry, for the table before confirming.
  // Only a preview: the move works it out again when it is made, and stores
  // what it found then (decision 2026-12-01).
  const preview = useMovePreview<TransferPreview>({
    kind: 'move',
    cycleId,
    url: `/cycles/${cycleId}/transfers/preview`,
    body: { ...form.chosen, carryCosts: true },
    enabled: carrying && form.anyChosen && form.ready && !movable?.refusal && !saved,
  });
  const cannot = movable?.refusal
    ? apiError({ response: { data: { error: movable.refusal } } }, t('cannotMove'))
    : null;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (!toCycleId) return setRefusal(t('pickTarget'));
    if (!reason.trim()) return setRefusal(t('reasonRequired'));
    const collected = form.collect();
    if (!collected.ok) return setRefusal(t('qtyNotNumber', { product: collected.product }));
    const { lines, samples } = collected.chosen;
    if (lines.length === 0 && samples.length === 0) return setRefusal(t('nothingChosen'));

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/cycles/${cycleId}/transfers`, {
        toCycleId,
        movedOn,
        reason: reason.trim(),
        lines,
        samples,
        carryCosts: carrying,
      });
    } catch (err) {
      setRefusal(apiError(err, t('moveFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    setSaved(true);
    await refreshAfterMove(queryClient);
    toast.success(t('moved'));
    onSaved?.();
    onClose();
  };

  const lineCount = form.products.length + form.samples.length;
  return (
    <Dialog
      data-shipment-dialog="move-leftovers"
      title={t('moveTitle')}
      subtitle={cycleCode}
      onClose={onClose}
      busy={pending}
      onSubmit={cannot ? undefined : (e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {!cannot && lineCount > 0 && <DialogPrimary pending={pending} label={t('move')} />}
        </>
      }
      bodyClassName="space-y-4"
    >
      {form.isLoading ? (
        <MovableLinesSkeleton />
      ) : cannot ? (
        <p role="alert" data-testid="move-cannot" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {cannot}
        </p>
      ) : lineCount === 0 ? (
        <p data-testid="move-nothing" className="text-sm text-muted-foreground">{t('nothingOnShelf')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('moveHint')}</p>

          <div>
            <label htmlFor="move-target" className="mb-1 block text-sm font-medium text-foreground">
              {t('target')}
              <span aria-hidden="true" className="ms-1 text-destructive">*</span>
            </label>
            <Select
              id="move-target"
              value={toCycleId}
              onChange={(v) => {
                setToCycleId(v);
                setRefusal(null);
              }}
              placeholder={t('pickTarget')}
              searchPlaceholder={tph('searchCycles')}
              emptyText={t('noTargets')}
              options={targets.map((c) => ({
                value: c.id,
                label: c.code,
                hint: codeLabel('cycleStatus', c.status),
              }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('movedOn')}
                <span aria-hidden="true" className="ms-1 text-destructive">*</span>
              </label>
              <DatePicker name="movedOn" required disableFuture value={movedOn} onChange={(v) => setMovedOn(v || businessToday())} />
            </div>
            <div>
              <label htmlFor="move-reason" className="mb-1 block text-sm font-medium text-foreground">
                {t('reason')}
                <span aria-hidden="true" className="ms-1 text-destructive">*</span>
              </label>
              <input
                id="move-reason"
                data-testid="move-reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setRefusal(null);
                }}
                placeholder={t('reasonHint')}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
              />
            </div>
          </div>

          <MovableLinesFields form={form} onEdit={() => setRefusal(null)} totalLabel={t('totalCost')} />

          <div className="space-y-2">
            <Checkbox
              data-testid="move-carry"
              checked={carrying}
              disabled={!!carryBlocked}
              onChange={(e) => {
                setCarry(e.target.checked);
                setRefusal(null);
              }}
              label={t('carryCosts', { cycle: cycleCode })}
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

          <DialogAlert message={refusal} />
        </>
      )}
    </Dialog>
  );
}
