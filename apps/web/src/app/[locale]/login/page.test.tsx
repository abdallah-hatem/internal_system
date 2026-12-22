import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import LoginPage from './page';

/**
 * Typing before the page hydrates (2026-10-20). The fields were controlled
 * by state, so hydration reset what had been typed and the form went out
 * blank — "not valid: email, password". Seen on a slow machine in 60 e2e
 * logins; a person on a slow phone types just as early.
 */

const login = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const push = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/auth-context', () => ({ useAuth: () => ({ login }) }));
vi.mock('../../../i18n/navigation', () => ({
  useRouter: () => ({ push }),
  Link: ({ locale, ...rest }: { locale: string } & React.ComponentProps<'a'>) => <a data-locale={locale} {...rest} />,
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  login.mockClear();
  push.mockClear();
});

const page = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
    <LoginPage />
  </NextIntlClientProvider>
);

describe('the office login before and after hydration', () => {
  it('the server draws the Login button disabled, so no click can send the empty native form', () => {
    const html = renderToString(page());
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it('hydrated over the server HTML, what was typed before is kept and sent', async () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(page());
    document.body.appendChild(host);
    // Typed into the server's fields before React takes them over.
    (host.querySelector('input[type="email"]') as HTMLInputElement).value = 'abdallah@motoparts.com';
    (host.querySelector('input[type="password"]') as HTMLInputElement).value = 'password123';

    const { hydrateRoot } = await import('react-dom/client');
    const { act } = await import('react');
    await act(async () => {
      hydrateRoot(host, page());
    });

    const button = host.querySelector('button[type="submit"]') as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    expect((host.querySelector('input[type="email"]') as HTMLInputElement).value).toBe('abdallah@motoparts.com');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(login).toHaveBeenCalledWith('abdallah@motoparts.com', 'password123');
  });

  it('typed after hydration, the same: the values in the fields are what is sent', async () => {
    render(page());
    fireEvent.change(screen.getByPlaceholderText('name@company.com'), { target: { value: 'shady@motoparts.com' } });
    fireEvent.change(screen.getByPlaceholderText('StrongPassword@123'), { target: { value: 'pw-123456' } });
    fireEvent.click(screen.getByRole('button', { name: en.auth.login }));
    await waitFor(() => expect(login).toHaveBeenCalledWith('shady@motoparts.com', 'pw-123456'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard'));
  });
});

describe('one step at a time', () => {
  const email = () => screen.getByPlaceholderText<HTMLInputElement>('name@company.com');
  const password = () => screen.getByPlaceholderText<HTMLInputElement>('StrongPassword@123');
  const step = () => screen.getByTestId('login-step').textContent;
  const type = (el: HTMLInputElement, value: string) => {
    fireEvent.focus(el);
    fireEvent.input(el, { target: { value } });
  };
  const go = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('the email first; Continue asks for the password and signs nobody in; Login does', async () => {
    render(page());
    expect(step()).toBe('Step 1 of 2');
    expect(screen.queryByRole('button', { name: en.auth.login })).toBeNull();
    type(email(), 'shady@motoparts.com');
    go(en.auth.continue);
    expect(step()).toBe('Step 2 of 2');
    expect(document.activeElement).toBe(password());
    expect(screen.getByTestId('login-email').textContent).toBe('shady@motoparts.com');
    expect(login).not.toHaveBeenCalled();
    type(password(), 'pw-123456');
    go(en.auth.login);
    await waitFor(() => expect(login).toHaveBeenCalledWith('shady@motoparts.com', 'pw-123456'));
  });

  it.each(['', 'not-an-email'])('Continue with "%s" stays on the email and says what is wrong', (value) => {
    render(page());
    type(email(), value);
    go(en.auth.continue);
    expect(step()).toBe('Step 1 of 2');
    expect(screen.getByRole('alert').textContent).toContain('Email');
    expect(screen.getByRole('alert').textContent).not.toContain('Password');
  });

  it('Login with no password is refused here, without asking the server', () => {
    render(page());
    type(email(), 'shady@motoparts.com');
    go(en.auth.continue);
    go(en.auth.login);
    expect(login).not.toHaveBeenCalled();
    expect(step()).toBe('Step 2 of 2');
    expect(screen.getByRole('alert').textContent).toContain('Password');
  });

  it('straight to the password with a bad email, as a manager may: Login goes back to the email', () => {
    render(page());
    type(password(), 'pw-123456');
    expect(step()).toBe('Step 2 of 2');
    go(en.auth.login);
    expect(login).not.toHaveBeenCalled();
    expect(step()).toBe('Step 1 of 2');
    expect(document.activeElement).toBe(email());
  });

  it('Change goes back with the email still there, and the corrected one is what is sent', async () => {
    render(page());
    type(email(), 'shadi@motoparts.com');
    go(en.auth.continue);
    type(password(), 'pw-123456');
    fireEvent.click(screen.getByRole('button', { name: /^Change the email/ }));
    expect(step()).toBe('Step 1 of 2');
    expect(email().value).toBe('shadi@motoparts.com');
    type(email(), 'shady@motoparts.com');
    // The password is already in, so there is nothing left to ask.
    go(en.auth.continue);
    await waitFor(() => expect(login).toHaveBeenCalledWith('shady@motoparts.com', 'pw-123456'));
  });

  it('a wrong password: the reason shows on the password step, the email kept, ready to try again', async () => {
    login.mockRejectedValueOnce({});
    render(page());
    type(email(), 'shady@motoparts.com');
    go(en.auth.continue);
    type(password(), 'nope');
    go(en.auth.login);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(en.auth.loginFailed));
    expect(step()).toBe('Step 2 of 2');
    expect(push).not.toHaveBeenCalled();
    expect(email().value).toBe('shady@motoparts.com');
    expect((screen.getByRole('button', { name: en.auth.login }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('both fields stay in one form for password managers; the one out of sight is skipped by Tab', () => {
    render(page());
    expect(email().form).toBe(password().form);
    expect([email().autocomplete, password().autocomplete]).toEqual(['username', 'current-password']);
    expect([email().tabIndex, password().tabIndex]).toEqual([0, -1]);
    fireEvent.focus(password());
    expect([email().tabIndex, password().tabIndex]).toEqual([-1, 0]);
  });
});
