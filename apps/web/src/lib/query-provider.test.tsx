import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { onlineManager, useMutation, useQuery } from '@tanstack/react-query';
import { QueryProvider } from './query-provider';

/**
 * A phone that loses its signal is told "offline" and is not always told it is
 * back. Every read then waited for good: the alerts button never appeared, and
 * the page looked empty rather than broken, until the app was reopened
 * (2026-12-23).
 */
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function Reader({ read }: { read: () => Promise<string> }) {
  const { data, isError } = useQuery({ queryKey: ['x'], queryFn: read, retry: false });
  return <p>{isError ? 'failed' : (data ?? 'waiting')}</p>;
}

describe('a phone that still believes it is offline', () => {
  it('reads anyway, and shows what it got', async () => {
    onlineManager.setOnline(false);
    render(<QueryProvider><Reader read={() => Promise.resolve('here')} /></QueryProvider>);
    expect(await screen.findByText('here')).toBeTruthy();
  });

  it('says it failed when there really is no signal, instead of waiting for good', async () => {
    onlineManager.setOnline(false);
    render(<QueryProvider><Reader read={() => Promise.reject(new Error('Network Error'))} /></QueryProvider>);
    expect(await screen.findByText('failed')).toBeTruthy();
  });

  it('sends what is saved rather than holding it back to send later', async () => {
    onlineManager.setOnline(false);
    const send = vi.fn(() => Promise.resolve('ok'));
    function Saver() {
      const { mutate } = useMutation({ mutationFn: send });
      return <button type="button" onClick={() => mutate()}>save</button>;
    }
    render(<QueryProvider><Saver /></QueryProvider>);
    await act(async () => { screen.getByText('save').click(); await Promise.resolve(); });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('still reads again when the signal does come back', async () => {
    const read = vi.fn(() => Promise.reject(new Error('Network Error')));
    onlineManager.setOnline(false);
    render(<QueryProvider><Reader read={read} /></QueryProvider>);
    await screen.findByText('failed');
    await act(async () => { onlineManager.setOnline(true); await Promise.resolve(); });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
