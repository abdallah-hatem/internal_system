'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api, REFRESH_KEY } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useToast } from '@/components/ui/toast';
import { useState, type ReactNode } from 'react';
import {
  ShieldCheck, Globe, Loader2, Check, Moon, type IconComponent,
} from '@/components/ui/icons';
import { Segmented } from '@/components/ui/segmented';
import { LatinText } from '@/components/ui/latin-text';
import { initials } from '@/lib/initials';
import { useTheme } from '@/lib/theme-context';
import { PushAlerts } from '@/components/settings/push-alerts';
import { AssistantConnections } from '@/components/settings/assistant-connections';
import { useCodeLabel } from '@/lib/labels';
import { ValidatedForm } from '@/components/ui/validated-form';
import { useApiError } from '@/lib/api-error';
import { PASSWORD_MIN_LENGTH, isStrongPassword } from '@/lib/password-rule';
import { Skeleton, SkeletonRegion, SkeletonText } from '@/components/ui/skeleton';

// ─── Skeletons ────────────────────────────────────────────────────────
/** The identity card before the profile arrives, traced: the circle, the name, the email and the role's pill. */
function IdentitySkeleton() {
  return (
    <SkeletonRegion className="flex items-center gap-4">
      <Skeleton data-testid="skeleton-row" className="size-16 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1">
        <SkeletonText size="xl" className="w-40" />
        <SkeletonText className="w-56 max-w-full" />
        <Skeleton className="mt-1.5 h-5 w-24 rounded-full" />
      </div>
    </SkeletonRegion>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function SettingsPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const { user } = useAuth();
  const { toast } = useToast();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  // ── Profile query ─────────────────────────────────────────────────
  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ['profile'],
    queryFn: () => api.get('/auth/profile').then((r) => r.data.data ?? r.data),
  });

  // ── Change password ────────────────────────────────────────────────
  // Controlled, so a refusal leaves what was typed where it was (2026-10-14:
  // the form used to reset the moment it was submitted, before the answer,
  // and a wrong current password cost the reader all three fields).
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  /** A field's own problem, said under it. Only the form's checks set these. */
  const [pwErrors, setPwErrors] = useState<Partial<Record<keyof typeof pw, string>>>({});
  const apiError = useApiError();
  const te = useTranslations('errors');

  const passwordMutation = useMutation({
    mutationFn: (data: { currentPassword: string; newPassword: string }) =>
      api.post('/auth/change-password', data),
    onSuccess: (res) => {
      // Every other device is signed out by this; this one is handed a new
      // refresh token so it stays signed in (BUSINESS_LOGIC §23).
      const refreshToken = res.data?.data?.refreshToken;
      if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
      // Only now.
      setPw({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordSuccess(true);
      setTimeout(() => setPasswordSuccess(false), 3000);
      toast(t('passwordChanged'), 'success');
    },
  });

  const editPw = (field: keyof typeof pw) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setPw((prev) => ({ ...prev, [field]: value }));
    setPwErrors((prev) => ({ ...prev, [field]: undefined }));
    if (passwordMutation.isError) passwordMutation.reset();
  };

  // ── Handlers ──────────────────────────────────────────────────────
  const handlePasswordChange = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The server applies the same rule and says it in the same words; this
    // only saves the round trip.
    const problems: typeof pwErrors = {};
    if (!isStrongPassword(pw.newPassword)) {
      problems.newPassword = te('PASSWORD_TOO_WEAK', { min: PASSWORD_MIN_LENGTH });
    } else if (pw.newPassword === pw.currentPassword) {
      problems.newPassword = te('PASSWORD_SAME_AS_CURRENT');
    }
    if (pw.confirmPassword !== pw.newPassword) {
      problems.confirmPassword = t('passwordsDontMatch');
    }
    setPwErrors(problems);
    if (Object.keys(problems).length > 0) {
      const first = problems.newPassword ? 'newPassword' : 'confirmPassword';
      document.getElementById(first)?.focus();
      return;
    }

    passwordMutation.mutate({
      currentPassword: pw.currentPassword,
      newPassword: pw.newPassword,
    });
  };

  const switchLocale = (newLocale: 'en' | 'ar') => {
    if (newLocale === locale) return;
    document.cookie = `locale=${newLocale};path=/;max-age=31536000`;
    window.location.href = `/${newLocale}/settings`;
  };

  const profileData = profile ?? user;

  const name = profileData?.partner?.displayName ?? profileData?.displayName ?? '';

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>

      {/* Who is signed in. Only this waits for the profile; the rest of the page does not need it. */}
      <section
        data-testid="settings-identity"
        aria-label={t('profile')}
        className="rounded-xl border border-t-[3px] border-border border-t-chip-primary bg-card p-4 sm:p-6"
      >
        {loadingProfile ? (
          <IdentitySkeleton />
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <span
              aria-hidden="true"
              className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary/10 text-2xl font-bold text-primary"
            >
              {initials(name || (profileData?.email ?? ''))}
            </span>
            <div className="min-w-0 flex-1 basis-40">
              {name && <p className="break-words text-xl font-bold text-foreground"><LatinText>{name}</LatinText></p>}
              <p className="break-all text-sm text-muted-foreground"><LatinText dir="ltr">{profileData?.email ?? ''}</LatinText></p>
              {profileData?.role && (
                <span className="mt-1.5 inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {codeLabel('role', profileData.role)}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground sm:max-w-60">{t('profileSetBy')}</p>
          </div>
        )}
      </section>

      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        <SettingRow icon={Globe} title={t('language')} hint={t('languageHint')}>
          <Segmented
            label={t('language')}
            testId="settings-language"
            value={locale === 'ar' ? 'ar' : 'en'}
            onChange={switchLocale}
            options={[
              { value: 'en', label: t('english') },
              { value: 'ar', label: t('arabic') },
            ]}
            className={SWITCH}
          />
        </SettingRow>

        <SettingRow icon={Moon} title={t('appearance')} hint={t('appearanceHint')}>
          <Segmented
            label={t('appearance')}
            testId="settings-theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: t('light') },
              { value: 'dark', label: t('dark') },
            ]}
            className={SWITCH}
          />
        </SettingRow>

        <div>
          <SettingRow icon={ShieldCheck} title={t('password')} hint={t('passwordHint')}>
            <button
              type="button"
              data-testid="password-toggle"
              aria-expanded={passwordOpen}
              aria-controls="password-form"
              onClick={() => setPasswordOpen((open) => !open)}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted sm:min-h-9"
            >
              {passwordOpen ? tc('close') : t('changePassword')}
            </button>
          </SettingRow>
          {passwordOpen && (
            <div id="password-form" className="max-w-xl px-4 pb-5 sm:px-6">
              <ValidatedForm onSubmit={handlePasswordChange} className="space-y-4">
                <PasswordInput
                  id="currentPassword"
                  label={t('currentPassword')}
                  placeholder={t('currentPasswordPlaceholder')}
                  autoComplete="current-password"
                  value={pw.currentPassword}
                  onChange={editPw('currentPassword')}
                  error={pwErrors.currentPassword}
                />
                <PasswordInput
                  id="newPassword"
                  label={t('newPassword')}
                  placeholder={t('newPasswordPlaceholder')}
                  autoComplete="new-password"
                  value={pw.newPassword}
                  onChange={editPw('newPassword')}
                  error={pwErrors.newPassword}
                  hint={t('passwordRule', { min: PASSWORD_MIN_LENGTH })}
                />
                <PasswordInput
                  id="confirmPassword"
                  label={t('confirmPassword')}
                  placeholder={t('confirmPasswordPlaceholder')}
                  autoComplete="new-password"
                  value={pw.confirmPassword}
                  onChange={editPw('confirmPassword')}
                  error={pwErrors.confirmPassword}
                />

                {passwordSuccess && (
                  <div className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
                    <Check className="h-4 w-4" />
                    {t('passwordChanged')}
                  </div>
                )}

                {passwordMutation.isError && (
                  <div
                    role="alert"
                    data-testid="password-refusal"
                    className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
                  >
                    {apiError(passwordMutation.error, tc('error'))}
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={passwordMutation.isPending}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:min-h-0"
                  >
                    {passwordMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t('changePassword')}
                  </button>
                </div>
              </ValidatedForm>
            </div>
          )}
        </div>
      </div>

      {/* Alerts on this device */}
      <PushAlerts />

      {/* Claude connections — only a core partner can connect Claude */}
      {profileData?.role === 'CORE_PARTNER' && <AssistantConnections />}
    </div>
  );
}

/** The two switches: a card's surface, and a thumb's height on a phone. */
const SWITCH = 'bg-card text-sm [&>button]:min-h-11 [&>button]:px-4 sm:[&>button]:min-h-9';

/** One setting: its icon, its name over a line saying what it changes, and its control at the end. */
function SettingRow({
  icon: Icon, title, hint, children,
}: {
  icon: IconComponent;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
      <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-40">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * One password field: label, input, the rule under it, and its own error.
 * The label is tied to the input, and the hint and error to both, so a screen
 * reader says them and a test can find the field by its name.
 */
function PasswordInput({
  id, label, placeholder, autoComplete, value, onChange, error, hint,
}: {
  id: string;
  label: string;
  placeholder: string;
  autoComplete: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  error?: string;
  hint?: string;
}) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1">{label}</label>
      <input
        id={id}
        type="password"
        name={id}
        required
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        className={`w-full border bg-card text-foreground rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary ${
          error ? 'border-destructive' : 'border-border'
        }`}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{hint}</p>
      )}
      {error && (
        <p id={`${id}-error`} data-testid={`${id}-error`} className="mt-1 text-xs text-destructive">{error}</p>
      )}
    </div>
  );
}
