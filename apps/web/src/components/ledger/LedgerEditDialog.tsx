'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog } from '@/components/ui/dialog';
import { Loader2 } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { CYCLE_REQUIRED_CATEGORIES, MANUAL_ENTRY_KINDS, manualKindOf } from '@/lib/ledger-categories';
import { CategoryTiles } from './category-tiles';

/**
 * Correct what an entry was for, or its note (BUSINESS_LOGIC §9, owner
 * 2026-12-22). Not the money: that is reversed and recorded again, and the
 * dialog says so. The server checks every rule again.
 */
export function LedgerEditDialog({
  entry,
  onClose,
}: {
  entry: { id: string; category: string; amount: number | string; currency: string; reason?: string | null; cycle?: unknown };
  onClose: () => void;
}) {
  const t = useTranslations('ledger');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState(entry.category);
  const [note, setNote] = useState(entry.reason ?? '');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  // Its own kind's list: an expense stays an expense. Extra freight needs a
  // cycle, which is not changed here, so it is offered only where there is one.
  const categories = MANUAL_ENTRY_KINDS[manualKindOf(entry.category) ?? 'EXPENSE'].categories.filter(
    (c) => entry.cycle || !CYCLE_REQUIRED_CATEGORIES.includes(c),
  );
  const changed = category !== entry.category || note.trim() !== (entry.reason ?? '').trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting.current || !changed) return;
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.patch(`/ledger/${entry.id}`, { category, note: note.trim() });
    } catch (err) {
      setRefusal(apiError(err, t('updateFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    submitting.current = false;
    for (const key of ['ledger', 'ledger-entry', 'analytics', 'cycle', 'cycles']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
    toast.success(t('entryUpdated'));
    onClose();
  };

  return (
    <Dialog
      data-ledger-edit-dialog
      title={t('editTitle')}
      onClose={onClose}
      busy={() => submitting.current}
      onSubmit={(e) => void submit(e)}
      bodyClassName="space-y-5"
      footer={
        <>
          <button data-dialog-cancel=""
            type="button"
            onClick={onClose}
            disabled={pending}
            className="min-h-11 cursor-pointer rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted disabled:cursor-not-allowed sm:min-h-0"
          >
            {tc('cancel')}
          </button>
          <button
            type="submit"
            disabled={pending || !changed}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
          >
            {pending && <Loader2 className="size-4 animate-spin" />}
            {tc('save')}
          </button>
        </>
      }
    >
      <div className="rounded-xl bg-muted p-4">
        <p className="font-display text-3xl font-bold tabular-nums text-foreground">
          <Money value={entry.amount} currency={entry.currency} />
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{t('editMoneyHint')}</p>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">{t('whatFor')}</p>
        <CategoryTiles
          label={t('whatFor')}
          categories={categories}
          value={category}
          onChange={(c) => {
            setCategory(c);
            setRefusal(null);
          }}
        />
      </div>
      <div>
        <label htmlFor="ledger-edit-note" className="mb-1 block text-sm font-medium text-foreground">
          {t('note')}
          <span className="ms-1 text-xs font-normal text-muted-foreground">{t('optional')}</span>
        </label>
        <textarea
          id="ledger-edit-note"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('notePlaceholder')}
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
        />
      </div>
      {refusal && (
        <p role="alert" data-testid="ledger-refusal" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {refusal}
        </p>
      )}
    </Dialog>
  );
}
