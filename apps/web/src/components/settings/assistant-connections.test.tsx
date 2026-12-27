import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { AssistantConnections } from './assistant-connections';

/** Settings' Claude row: what is connected in one line, the rest behind its button. */

const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn() }));
vi.mock('../../lib/api', () => ({ api, MCP_SERVER_URL: 'https://office.test/mcp' }));

const t = en.claudeConnections;
const app = (id: string, clientName: string | null) => ({ id, clientName, connectedAt: '2026-12-01T10:00:00Z', lastRefreshedAt: null });
const answer = (list: unknown[]) => api.get.mockResolvedValue({ data: { data: list } });
const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <AssistantConnections />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  api.get.mockReset();
  api.delete.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

describe('the Claude row', () => {
  it('not connected: the server address shows only once Connect is pressed', async () => {
    answer([]);
    show();
    expect(await screen.findByText(t.empty)).toBeTruthy();
    expect(screen.queryByText('https://office.test/mcp')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.connect }));
    expect(screen.getByText('https://office.test/mcp')).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.disconnectAll })).toBeNull();
  });

  it('connected: a count, then each app with its own Disconnect, one with no name included', async () => {
    answer([app('a', 'Claude phone '.repeat(12)), app('b', null)]);
    show();
    expect(await screen.findByText('2 apps connected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.manage }));
    answer([app('a', 'Claude phone')]);
    fireEvent.click(screen.getByRole('button', { name: `Disconnect ${t.unnamed}` }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/auth/assistant-connections/b'));
    expect(await screen.findByText('1 app connected')).toBeTruthy();
  });

  it('a list that could not load says so, and does not claim nothing is connected', async () => {
    api.get.mockRejectedValue(new Error('down'));
    show();
    expect((await screen.findByRole('alert')).textContent).toBe(t.loadFailed);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
