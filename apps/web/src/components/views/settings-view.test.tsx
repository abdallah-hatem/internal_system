import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { SideTabs } from '@/components/ui/tab-bar';
import { User } from '@/components/ui/icons';
import SettingsView from './settings-view';

/** The Settings page (owner 2026-12-22, design B): who you are, then a row per setting. */

const profile = vi.hoisted(() => ({ role: 'CORE_PARTNER', post: vi.fn() }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: null, isLoading: false }) }));
vi.mock('@/components/settings/push-alerts', () => ({ PushAlerts: () => <div data-testid="push" /> }));
vi.mock('@/components/settings/assistant-connections', () => ({ AssistantConnections: () => <div data-testid="claude" /> }));
const theme = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('@/lib/theme-context', () => ({ useTheme: () => ({ theme: 'light', setTheme: theme.set, toggleTheme: vi.fn() }) }));
vi.mock('@/lib/api', () => ({
  REFRESH_KEY: 'refresh',
  api: {
    get: () =>
      Promise.resolve({ data: { data: { email: 'k@x.test', role: profile.role, partner: { displayName: 'Karim Adel' } } } }),
    post: profile.post,
  },
}));

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <SettingsView />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });

beforeEach(() => {
  profile.role = 'CORE_PARTNER';
  profile.post.mockReset();
  theme.set.mockReset();
});
afterEach(cleanup);

describe('Settings', () => {
  it('says who is signed in, and offers Claude only to a core partner', async () => {
    show();
    const card = screen.getByTestId('settings-identity');
    await waitFor(() => expect(card.textContent).toContain('Karim Adel'));
    expect(card.textContent).toContain('KA');
    expect(card.textContent).toContain('k@x.test');
    expect(screen.getByTestId('claude')).toBeTruthy();
    cleanup();
    profile.role = 'ADMIN_SUPPORT';
    show();
    await waitFor(() => expect(screen.getByTestId('settings-identity').textContent).toContain('Karim Adel'));
    expect(screen.queryByTestId('claude')).toBeNull();
  });

  it('the appearance switch sets the theme', () => {
    show();
    fireEvent.click(within(screen.getByTestId('settings-theme')).getByRole('radio', { name: 'Dark' }));
    expect(theme.set).toHaveBeenCalledWith('dark');
  });

  it('the password form opens in place, keeps what was typed when closed and refused, and refuses a mismatch itself', async () => {
    show();
    expect(field('newPassword')).toBeNull();
    fireEvent.click(screen.getByTestId('password-toggle'));
    type('currentPassword', 'Old-pass-1234');
    type('newPassword', 'New-pass-12345');
    type('confirmPassword', 'other');
    fireEvent.submit(field('newPassword').form!);
    expect(await screen.findByTestId('confirmPassword-error')).toBeTruthy();
    expect(profile.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('password-toggle'));
    fireEvent.click(screen.getByTestId('password-toggle'));
    expect(field('currentPassword').value).toBe('Old-pass-1234');

    profile.post.mockRejectedValue({ response: { data: { error: { code: 'NO_SUCH', message: 'Refused' } } } });
    type('confirmPassword', 'New-pass-12345');
    fireEvent.submit(field('newPassword').form!);
    expect((await screen.findByTestId('password-refusal')).textContent).toBe('Refused');
    expect(field('newPassword').value).toBe('New-pass-12345');
  });
});

describe('the side menu', () => {
  const tabs = [
    { key: 'a', label: 'A', icon: User },
    { key: 'b', label: 'B', icon: User },
    { key: 'c', label: 'C', icon: User },
  ] as const;

  it('is a tablist: up and down move through it, round the ends, and only the chosen tab is in the tab order', () => {
    const onChange = vi.fn();
    render(<SideTabs label="Settings" value="a" onChange={onChange} tabs={tabs} />);
    const [a, b, c] = screen.getAllByRole('tab');
    expect([a, b, c].map((el) => el.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(a, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('b');
    fireEvent.keyDown(a, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    expect(document.activeElement).toBe(c);
  });
});
