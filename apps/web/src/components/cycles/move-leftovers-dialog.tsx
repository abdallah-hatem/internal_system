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
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { FieldLabel, FieldMark } from '@/components/ui/fields';
import { EffectPanel, FormWithEffect } from '@/components/ui/form-parts';
import { SwitchField, WhyField } from '@/components/ui/popup-fields';
import {
  CarryPreview,
  MovableFormSkeleton,
  MovableLinesFields,
  MovingFigures,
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
  const edited = () => setRefusal(null);
  return (
    <Dialog
      data-shipment-dialog="move-leftovers"
      size="wide"
      title={t('moveTitle')}
      subtitle={t('moveFrom', { cycle: cycleCode })}
      onClose={onClose}
      busy={pending}
      onSubmit={cannot ? undefined : (e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {!cannot && lineCount > 0 && <DialogSave pending={pending} label={t('move')} />}
        </>
      }
      bodyClassName="space-y-4"
    >
      {form.isLoading ? (
        <MovableFormSkeleton />
      ) : cannot ? (
        <p role="alert" data-testid="move-cannot" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {cannot}
        </p>
      ) : lineCount === 0 ? (
        <p data-testid="move-nothing" className="text-sm text-muted-foreground">{t('nothingOnShelf')}</p>
      ) : (
        <>
          <FormWithEffect
            effect={
              <EffectPanel title={t('whatMoves')} testId="move-effect">
                <MovingFigures form={form} />
                {carrying && form.anyChosen && (
                  <CarryPreview preview={preview.data} loading={preview.isLoading} error={preview.error} cycleCode={cycleCode} />
                )}
                <p className="border-t border-border pt-2.5 text-xs text-muted-foreground">{t('moveHint')}</p>
              </EffectPanel>
            }
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="move-target" className="mb-1 block text-sm font-medium text-foreground">
                  {t('target')}
                  <FieldMark required />
                </label>
                <Select
                  id="move-target"
                  value={toCycleId}
                  onChange={(v) => {
                    setToCycleId(v);
                    edited();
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
              <FieldLabel label={t('movedOn')} required>
                <DatePicker name="movedOn" required disableFuture value={movedOn} onChange={(v) => setMovedOn(v || businessToday())} />
              </FieldLabel>
            </div>

            <MovableLinesFields form={form} onEdit={edited} />

            <WhyField
              id="move-reason"
              testId="move-reason"
              maxLength={500}
              value={reason}
              onChange={(v) => {
                setReason(v);
                edited();
              }}
              placeholder={t('reasonHint')}
            />

            <div>
              <SwitchField
                data-testid="move-carry"
                checked={carrying}
                disabled={!!carryBlocked}
                onChange={(e) => {
                  setCarry(e.target.checked);
                  edited();
                }}
                label={t('carryCosts')}
                hint={carryBlocked ? undefined : carrying ? t('carryHint', { cycle: cycleCode }) : t('carryOffHint')}
              />
              {carryBlocked && (
                <p data-testid="carry-blocked" className="mt-1 text-xs text-muted-foreground">{carryBlocked}</p>
              )}
            </div>
          </FormWithEffect>
          <DialogAlert message={refusal} />
        </>
      )}
    </Dialog>
  );
}
