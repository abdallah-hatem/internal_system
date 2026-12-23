'use client';

import { useTranslations } from 'next-intl';
import { Dialog, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { ValidatedForm } from '@/components/ui/validated-form';
import { useOneAtATime } from '@/lib/one-at-a-time';
import { ENTITY_FORMS, type EntityForm, type EntityName } from './entity-forms';

/**
 * The pop-up a record is made or changed in, on its own page: the shared form
 * (`entity-forms`), the same one the `+` beside a picker opens. The page keeps
 * what is its own — the request, the toast and what to refresh.
 */
export function EntityDialog({
  entity,
  formId,
  title,
  submitLabel,
  record,
  busy,
  onClose,
  onSave,
}: {
  entity: EntityName;
  formId: string;
  title: string;
  submitLabel: string;
  /** The record being changed; left out for a new one. */
  record?: unknown;
  busy: boolean;
  onClose: () => void;
  /** Resolves when saved, rejects when refused. A refusal keeps what was typed. */
  onSave: (payload: Record<string, unknown>, form: FormData) => Promise<unknown>;
}) {
  const tc = useTranslations('common');
  const config: EntityForm = ENTITY_FORMS[entity];
  const once = useOneAtATime();

  return (
    <Dialog
      title={title}
      size={config.dialogSize}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={busy} label={tc('cancel')} />
          <DialogPrimary form={formId} pending={busy} label={submitLabel} />
        </>
      }
    >
      <ValidatedForm
        id={formId}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          once(() => onSave(config.toPayload(form), form));
        }}
      >
        <config.Fields record={record} />
      </ValidatedForm>
    </Dialog>
  );
}
