import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { ConfirmDialog } from './confirm-with-effects';

/** The one design for every confirmation and undo (owner 2026-12-24, picture 20-0). */

afterEach(cleanup);

function show(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn<(why: string) => Promise<unknown>>(async () => undefined);
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ConfirmDialog
        title="Cancel this plan?"
        effects={[
          { ends: true, label: 'Stops', text: 'the 2 instalments' },
          { label: 'Stays', text: 'what the shop owes' },
        ]}
        reason={{ id: 'why', minLength: 3, maxLength: 500 }}
        confirmLabel="Cancel the plan"
        failed="Could not cancel"
        onConfirm={onConfirm}
        onClose={onClose}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { onConfirm: (props.onConfirm as typeof onConfirm) ?? onConfirm, onClose };
}
const why = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const go = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel the plan' }));

describe('ConfirmDialog', () => {
  it('says what ends and what stays, in order', () => {
    show();
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => [r.dataset.ends, r.textContent])).toEqual([
      ['true', 'Stopsthe 2 instalments'],
      ['false', 'Stayswhat the shop owes'],
    ]);
  });

  it.each([
    ['', en.common.sayWhy],
    ['   ', en.common.sayWhy],
    ['ab', 'Say why in at least 3 letters.'],
    ['a   ', 'Say why in at least 3 letters.'],
  ])('with "%s" as the reason, sends nothing and says so', (typed, said) => {
    const { onConfirm } = show();
    if (typed) fireEvent.change(why(), { target: { value: typed } });
    go();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(said);
    expect(why().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(why());
    // Typing again takes the complaint away.
    fireEvent.change(why(), { target: { value: 'Paid at once' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends the reason trimmed, once, however fast it is pressed', async () => {
    let finish = () => {};
    const onConfirm = vi.fn<(why: string) => Promise<unknown>>(() => new Promise<void>((ok) => (finish = ok)));
    const { onClose } = show({ onConfirm });
    fireEvent.change(why(), { target: { value: '  Paid at once ' } });
    const form = why().closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    go();
    expect(onConfirm.mock.calls).toEqual([['Paid at once']]);
    // Nothing closes it while the answer is on its way.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish());
  });

  it('a refusal is said in the dialog, keeps what was typed, and can be tried again', async () => {
    const onConfirm = vi.fn<(why: string) => Promise<unknown>>(async () => undefined);
    onConfirm.mockRejectedValueOnce({ response: { data: { error: { code: 'NOPE', message: 'It was already cancelled.' } } } });
    show({ onConfirm, refusalTestId: 'refused', 'data-testid': 'sure' });
    fireEvent.change(why(), { target: { value: 'Paid at once' } });
    go();
    expect((await within(screen.getByTestId('sure')).findByTestId('refused')).textContent).toBe('It was already cancelled.');
    expect(why().value).toBe('Paid at once');
    go();
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('refused')).toBeNull();
  });

  it('asks for no reason when the server wants none', async () => {
    const { onConfirm } = show({ reason: undefined });
    expect(screen.queryByRole('textbox')).toBeNull();
    go();
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(''));
  });

  it('opened from inside a form, it does not submit that form too', async () => {
    const outer = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const onConfirm = vi.fn(async () => undefined);
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <form onSubmit={outer}>
          <ConfirmDialog title="Sure?" effects={[]} confirmLabel="Yes, do it" onConfirm={onConfirm} onClose={() => {}} />
        </form>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes, do it' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(outer).not.toHaveBeenCalled();
  });
});
