'use client';

import type { PublicShopOrder } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { describedBy, Field } from '@/components/ui/field';
import { FileDrop } from '@/components/ui/file-drop';
import { Icon } from '@/components/ui/icons';
import { api, ApiError } from '@/lib/api';
import { checkProofFile, PROOF_ACCEPT, PROOF_MAX_MB } from '@/lib/upload';
import { useErrorText } from '@/lib/use-error-text';
import { sentTransfer, wasRefused } from '@/lib/visit-stats';

/** "I've paid — send proof": the screenshot (image or PDF ≤ 5 MB, checked here first), an optional reference. */
export function ProofUpload({ number, phone, onSent }: { number: string; phone: string; onSent: (o: PublicShopOrder) => void }) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [apiError, setApiError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);

  const preview = useMemo(
    () => (file && file.type.startsWith('image/') && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const pickFile = (f: File | null) => {
    setApiError(null);
    if (!f) return;
    const problem = checkProofFile(f);
    if (problem) {
      wasRefused(problem);
      setFile(null);
      setFileError(t(`errors.${problem}`, { mb: PROOF_MAX_MB }));
      return;
    }
    setFileError(null);
    setFile(f);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (!file) {
      setFileError(t('order.needFile'));
      return;
    }
    inFlight.current = true;
    setSending(true);
    setApiError(null);
    try {
      const sent = await api.sendProof(number, { file, phone, reference });
      sentTransfer();
      onSent(sent);
    } catch (err) {
      wasRefused(err instanceof ApiError ? err.code : 'OTHER');
      // The order moved on (the office acted, or it ended too long ago to take a picture): show it as it is now rather than
      // a form that cannot work.
      if (err instanceof ApiError && (err.code === 'ORDER_NOT_AWAITING_PAYMENT' || err.code === 'SHOP_ORDER_EXPIRED')) {
        const now = await api.order(number, phone).catch(() => null);
        if (now && now.status !== 'AWAITING_PAYMENT') {
          onSent(now);
          return;
        }
      }
      setApiError(errorText(err));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <form className="card" onSubmit={(e) => void submit(e)} noValidate>
      <h2 className="card-h">
        <Icon name="upload" />
        {t('order.uploadTitle')}
      </h2>
      {!file ? (
        <FileDrop id="proof-file" accept={PROOF_ACCEPT} onPick={pickFile} title={t('order.pickFile')} hint={t('order.pickHint', { mb: PROOF_MAX_MB })} invalid={!!fileError} describedBy={fileError ? 'proof-file-err' : undefined} />
      ) : (
        <div className="file" data-testid="proof-file">
          <span className="thumb" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL preview, not a remote image */}
            {preview ? <img src={preview} alt="" /> : <Icon name="pdf" />}
          </span>
          <div>
            <b>{file.name}</b>
            <span>{t('order.fileReady', { size: (file.size / 1048576).toFixed(1) })}</span>
          </div>
          <button type="button" className="chg" onClick={() => setFile(null)}>
            {t('order.change')}
          </button>
          <Icon name="checkCircle" />
        </div>
      )}
      {fileError && (
        <p className="err mt-2 flex gap-1.5 text-sm font-bold text-red-tx" id="proof-file-err" role="alert">
          <Icon name="warning" />
          {fileError}
        </p>
      )}
      <Field id="proof-ref" label={t('order.reference')} optionalNote={t('common.optional')} className="mt-3.5 mb-0">
        <div className="in ltr">
          <input id="proof-ref" inputMode="numeric" maxLength={40} placeholder={t('order.referencePlaceholder')} value={reference} onChange={(e) => setReference(e.target.value)} aria-describedby={describedBy('proof-ref')} />
        </div>
      </Field>
      {apiError && (
        <p className="notice bad mt-3" role="alert">
          <Icon name="warning" />
          {apiError}
        </p>
      )}
      <button type="submit" className="btn btn-red place" data-stat="send_transfer" disabled={sending} aria-busy={sending}>
        {sending ? <span className="spin" aria-hidden="true" /> : <Icon name="check" weight="bold" />}
        {sending ? t('order.sending') : t('order.send')}
      </button>
    </form>
  );
}
