'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth-context';
import { Link, useRouter } from '../../../i18n/navigation';
import { useApiError } from '../../../lib/api-error';
import { cn } from '@/lib/utils';
import { ArrowRight, Eye, EyeOff, Loader2 } from '@/components/ui/icons';
import { BrandMark } from '@/components/layout/brand-mark';
import { ValidatedForm } from '@/components/ui/validated-form';

const FIELD =
  'h-[54px] w-full rounded-[6px] border border-border bg-background px-4 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40';
/** The other step's field: out of sight and out of the Tab order, still in the form. */
const ASIDE = 'pointer-events-none absolute h-px w-px overflow-hidden opacity-0';

/**
 * One thing at a time: the email, then the password (Login C, owner 2026-12-22).
 *
 * Both fields are always in the one form, because a password manager fills them
 * together, and the step follows whichever has the focus. So a manager, or
 * anything else that goes straight to the password, lands on the second step,
 * and Continue does no more than move the focus there.
 */
export default function LoginPage() {
  const t = useTranslations('auth');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const apiError = useApiError();
  const { login } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  /** Only to be read on the second step; what is sent comes from the field. */
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Read from the fields when the form is sent, not kept in state: on a slow
  // phone, what is typed before the page hydrates would otherwise be reset to
  // the empty state by hydration, and the form sent blank ("not valid: email,
  // password"). Uncontrolled fields keep it.
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // False in the server's HTML, true once hydrated. Until then the button is
  // disabled: a click before then would send the browser's own empty submit.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const toPassword = () => {
    setEmail(emailRef.current?.value ?? '');
    setStep(2);
  };
  // Filled in, or being typed in, before the page could listen.
  useEffect(() => {
    if (passwordRef.current?.value || document.activeElement === passwordRef.current) toPassword();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1 && !passwordRef.current?.value) {
      passwordRef.current?.focus();
      return;
    }
    toPassword();
    setError('');
    setLoading(true);
    try {
      await login(emailRef.current?.value ?? '', passwordRef.current?.value ?? '');
      router.push('/dashboard');
    } catch (err: unknown) {
      // The code's own words, never the API's English sentence (CLAUDE.md rule 9).
      setError(apiError(err, t('loginFailed')));
    } finally {
      setLoading(false);
    }
  };

  const second = step === 2;
  return (
    <div className="relative flex min-h-dvh flex-col items-center overflow-hidden bg-[var(--apex-sidebar)] pt-[max(2.25rem,env(safe-area-inset-top))] sm:justify-center sm:p-6">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(115deg,transparent_0_62%,var(--brand-stripe)_62%_63%,transparent_63%_66%,var(--brand-stripe)_66%_67%,transparent_67%)] opacity-15"
      />
      <div className="relative flex w-full flex-1 flex-col items-center gap-5 sm:flex-none sm:gap-7">
        <BrandMark size={44} showWordmark className="text-white" />
        <nav aria-label={t('language')} className="flex gap-1 rounded-[8px] border border-white/15 bg-white/5 p-1">
          {(['en', 'ar'] as const).map((l) => (
            <Link
              key={l}
              href="/login"
              locale={l}
              lang={l}
              aria-current={l === locale ? 'true' : undefined}
              className={cn(
                'grid h-9 min-w-11 place-items-center rounded-[5px] px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
                l === locale ? 'bg-primary text-primary-foreground' : 'text-white/75 hover:text-white',
              )}
            >
              {l === 'en' ? 'EN' : 'ع'}
              <span className="sr-only">{l === 'en' ? 'English' : 'العربية'}</span>
            </Link>
          ))}
        </nav>

        <ValidatedForm
          onSubmit={handleSubmit}
          className="relative flex w-full flex-1 flex-col rounded-t-[20px] bg-card px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-7 text-card-foreground sm:max-w-[420px] sm:flex-none sm:rounded-[16px] sm:p-9 sm:shadow-2xl"
        >
          <div className="mb-5 flex items-center justify-between gap-3">
            <p data-testid="login-step" className="text-xs font-bold text-muted-foreground">
              {t('step', { step })}
            </p>
            <span aria-hidden="true" className="flex gap-1">
              <i className="h-1 w-7 rounded-full bg-primary" />
              <i className={cn('h-1 w-7 rounded-full', second ? 'bg-primary' : 'bg-border')} />
            </span>
          </div>

          {second && (
            <button
              type="button"
              aria-label={t('changeEmail', { email })}
              onClick={() => emailRef.current?.focus()}
              className="mb-4 flex min-h-11 max-w-full items-center gap-2 self-start rounded-full border border-border bg-card py-1 pe-3 ps-1.5 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/12 text-sm font-bold uppercase text-primary">
                {email.trim()[0] ?? '?'}
              </span>
              <bdi dir="ltr" data-testid="login-email" className="min-w-0 truncate">{email}</bdi>
              <span className="shrink-0 font-bold text-primary">{t('change')}</span>
            </button>
          )}

          <h1 className="apex-heading text-[1.75rem] font-extrabold leading-tight">
            {second ? t('passwordQuestion') : t('emailQuestion')}
          </h1>
          <p className={cn('mb-5 mt-1.5 text-sm text-muted-foreground', second && 'hidden')}>{t('loginSubtitle')}</p>

          {error && (
            <p role="alert" className="mb-1 mt-4 rounded-[6px] border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}

          <div className={cn(second && ASIDE)}>
            <label htmlFor="login-email" className="mb-1.5 block text-sm font-semibold text-muted-foreground">
              {t('email')}
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              dir="ltr"
              ref={emailRef}
              autoComplete="username"
              tabIndex={second ? -1 : undefined}
              onFocus={() => setStep(1)}
              onChange={(e) => setEmail(e.currentTarget.value)}
              className={cn(FIELD, 'rtl:text-end')}
              placeholder={tph('email')}
              required
            />
          </div>
          <div className={cn(second ? 'mt-5' : ASIDE)}>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-semibold text-muted-foreground">
              {t('password')}
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                ref={passwordRef}
                autoComplete="current-password"
                tabIndex={second ? undefined : -1}
                onFocus={toPassword}
                // A manager can fill it without going to it.
                onChange={toPassword}
                className={cn(FIELD, 'pe-14 rtl:pe-4 rtl:ps-14 rtl:text-end')}
                placeholder={tph('password')}
                // On the first step only the email is asked for.
                required={second}
              />
              {second && (
                <button
                  type="button"
                  aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute end-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-[6px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                </button>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !hydrated}
            className="mt-auto flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[6px] bg-primary text-base font-bold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-60 sm:mt-5"
          >
            {loading ? <Loader2 className="size-5 animate-spin" /> : null}
            {second ? t('login') : t('continue')}
            {!second && <ArrowRight className="size-5 rtl:rotate-180" />}
          </button>
        </ValidatedForm>
      </div>
    </div>
  );
}
