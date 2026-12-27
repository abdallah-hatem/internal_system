'use client';

import { Bell, Loader2 } from '@/components/ui/icons';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { api } from '../../lib/api';
import { useApiError } from '../../lib/api-error';
import { SwitchTrack } from '../website/cms-field';
import { HowToAllow } from './how-to-allow';
import { ROW_BUTTON, ROW_PANEL, SettingRow } from './setting-row';
import {
  needsHomeScreenFirst,
  pushSupported,
  readKeys,
  registerServiceWorker,
  urlBase64ToUint8Array,
} from '../../lib/push';

/**
 * Alerts on this device, for the office.
 *
 * Ported from the storefront's account screen. The machinery is identical —
 * `PushService` keys subscriptions on a user id and never cared which app was
 * asking — so what differs is only the endpoint and what the alerts are for: a
 * shop asking to buy, or asking for an import, is time-sensitive in a way the
 * bell cannot convey when nobody has the tab open.
 *
 * One row of Settings (owner 2026-12-27): a switch, or "How to turn on" when the
 * browser blocks alerts, whose steps open under it.
 *
 * "This device" is the point and is said in the row and under "How it works": a
 * subscription belongs to one browser on one phone, so turning alerts on here does nothing for the
 * laptop at the desk, and turning them off does not silence it either.
 *
 * The section renders nothing when the API reports no VAPID key. A button that
 * cannot work is worse than no button: it gets pressed, nothing happens, and
 * the office concludes alerts are broken rather than never configured.
 *
 * Permission is asked on the press and never on load. A prompt that appears
 * because a page rendered is the prompt everybody denies, and `denied` is
 * final — the browser will not ask again.
 */
type Status = 'checking' | 'unsupported' | 'homeScreenFirst' | 'blocked' | 'off' | 'on';

export function PushAlerts() {
  const t = useTranslations('push');
  const locale = useLocale();
  const apiError = useApiError();

  const { data: publicKey } = useQuery({
    queryKey: ['push-key'],
    queryFn: () =>
      api.get('/notifications/push-key').then((r) => r.data.data?.publicKey ?? null),
    staleTime: Infinity,
  });

  const [status, setStatus] = useState<Status>('checking');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The steps when it is blocked, else what "this device" means. */
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    let live = true;

    (async () => {
      // Asked before support, deliberately. Safari outside the home screen may
      // have no `PushManager` at all, and "this browser cannot show alerts"
      // would be true and useless — there is a step to take.
      if (needsHomeScreenFirst()) return live && setStatus('homeScreenFirst');
      if (!pushSupported()) return live && setStatus('unsupported');
      if (Notification.permission === 'denied') return live && setStatus('blocked');

      try {
        const registration = await registerServiceWorker();
        const subscription = await registration.pushManager.getSubscription();
        if (live) setStatus(subscription ? 'on' : 'off');
      } catch {
        // A worker that fails to register is not something the office can act
        // on, and it does not mean alerts are impossible. Offer the button.
        if (live) setStatus('off');
      }
    })();

    return () => {
      live = false;
    };
  }, []);

  const enable = async () => {
    if (!publicKey) return;
    setBusy(true);
    setError(null);

    try {
      const registration = await registerServiceWorker();

      // Only when it has never been answered. On a `denied` browser this
      // resolves instantly and looks like the button did nothing.
      const permission =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission;

      if (permission === 'denied') {
        setStatus('blocked');
        return;
      }
      if (permission !== 'granted') {
        setError(t('notAllowed'));
        return;
      }

      // Reused when it exists: subscribing twice on one browser returns a new
      // endpoint and leaves the first behind, pushed to forever by an API with
      // no way to know it is dead.
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));

      const keys = readKeys(subscription);
      if (!keys) {
        setError(t('failed'));
        return;
      }

      await api.post('/notifications/push-subscriptions', {
        endpoint: subscription.endpoint,
        keys,
        locale: locale === 'en' || locale === 'ar' ? locale : undefined,
      });
      setStatus('on');
      setOpen(false);
    } catch (err) {
      setError(describe(err, apiError, t('failed')));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setError(null);
    setTestResult(null);

    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();

      if (subscription) {
        // The API is told first. Unsubscribing locally and then failing the
        // request leaves a row the server goes on pushing to.
        await api.delete('/notifications/push-subscriptions', {
          data: { endpoint: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }

      setStatus('off');
    } catch (err) {
      setError(describe(err, apiError, t('failed')));
    } finally {
      setBusy(false);
    }
  };

  // One alert to this person's own devices, so they can see alerts arrive
  // (owner, 2026-10-16: "I need to test it"). The words are translated here;
  // the API only delivers them.
  const sendTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const res = await api.post('/notifications/push-test', { title: t('testTitle'), body: t('testBody') });
      const sent = Number(res.data?.data?.sent ?? 0);
      setTestResult(t('testSent', { count: sent }));
    } catch (err) {
      setError(describe(err, apiError, t('testFailed')));
    } finally {
      setTesting(false);
    }
  };

  // Nothing to offer: still checking, or push was never configured on the API.
  if (status === 'checking' || publicKey === null || publicKey === undefined) return null;

  const stuck = status === 'blocked' || status === 'homeScreenFirst';
  const more = (
    <button
      type="button"
      data-testid="push-more"
      aria-expanded={open}
      aria-controls="push-details"
      onClick={() => setOpen((now) => !now)}
      className={stuck ? ROW_BUTTON : LINK}
    >
      {stuck ? t('howToTurnOn') : t('howItWorks')}
    </button>
  );

  return (
    <section data-testid="push-alerts" aria-labelledby="push-alerts-title">
      <SettingRow
        icon={Bell}
        title={t('title')}
        titleId="push-alerts-title"
        hint={
          <>
            <p>{stuck || status === 'unsupported' || status === 'on' ? t(status) : t('intro')}</p>
            {!stuck && (
              <div className="flex flex-wrap gap-x-4">
                {more}
                {status === 'on' && (
                  <button
                    type="button"
                    onClick={() => void sendTest()}
                    disabled={testing || busy}
                    data-testid="push-test"
                    className={LINK}
                  >
                    {testing && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                    {t('sendTest')}
                  </button>
                )}
              </div>
            )}
          </>
        }
      >
        {stuck ? (
          more
        ) : status === 'unsupported' ? null : (
          <button
            type="button"
            role="switch"
            aria-checked={status === 'on'}
            aria-label={t('title')}
            onClick={() => void (status === 'on' ? disable() : enable())}
            disabled={busy}
            data-push={status}
            className="-me-1 inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-wait disabled:opacity-60"
          >
            {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
            <SwitchTrack on={status === 'on'} />
          </button>
        )}
      </SettingRow>

      {open && (
        <div id="push-details" className={`space-y-3 ${ROW_PANEL}`}>
          {stuck && (
            <>
              <HowToAllow reason={status === 'blocked' ? 'blocked' : 'install'} />
              <button type="button" onClick={() => void enable()} disabled={busy} data-push={status} className={ROW_BUTTON}>
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Bell className="size-4" aria-hidden />}
                {t('turnOn')}
              </button>
            </>
          )}
          <p className="max-w-prose text-sm text-muted-foreground">{t('deviceScope')}</p>
        </div>
      )}

      {testResult && (
        <p role="status" data-testid="push-test-result" className={`text-sm text-muted-foreground ${ROW_PANEL}`}>
          {testResult}
        </p>
      )}
      {error && (
        <div className={ROW_PANEL}>
          <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        </div>
      )}
    </section>
  );
}

/** A small action in a row's own line; a thumb's height on a phone. */
const LINK =
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold text-info hover:underline disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-7';

/**
 * Two kinds of failure reach the catch blocks and only one has anything to say.
 *
 * A refusal from the API is coded and translated. A `DOMException` from
 * `subscribe()` is an English sentence about a push service, which on an Arabic
 * screen is noise the reader cannot use.
 */
function describe(
  err: unknown,
  apiError: (err: unknown, fallback: string) => string,
  fallback: string,
): string {
  const fromApi = Boolean((err as { response?: unknown })?.response);
  return fromApi ? apiError(err, fallback) : fallback;
}
