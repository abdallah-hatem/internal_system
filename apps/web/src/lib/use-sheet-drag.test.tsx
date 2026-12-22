import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { Dialog } from '@/components/ui/dialog';
import { DRAG_TO_CLOSE } from './use-sheet-drag';

/** Drag a dialog down by its header to close it, on a phone (owner 2026-12-23). */

const screenIs = (phone: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone, media: query, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  vi.useFakeTimers();
  screenIs(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Page({ onClose, busy }: { onClose: () => void; busy?: boolean }) {
  const saving = useRef(busy);
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <Dialog title="New Customer" onClose={onClose} busy={() => !!saving.current} headerEnd={<button type="button">Draft</button>}>
        <input aria-label="Name" />
      </Dialog>
    </NextIntlClientProvider>
  );
}

const header = () => document.querySelector<HTMLElement>('[data-dialog-header]')!;

/** A finger down on `from`, moved by `dy` over `ms`, and lifted. */
function pull(from: Element, dy: number, ms = 1000) {
  const at = (y: number, t: number) => ({ pointerId: 1, isPrimary: true, button: 0, clientY: y, timeStamp: t });
  const fire = (type: string, y: number, t: number) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: y });
    for (const [k, v] of Object.entries(at(y, t))) Object.defineProperty(e, k, { value: v });
    fireEvent(from, e);
  };
  fire('pointerdown', 100, 1);
  fire('pointermove', 100 + dy, 1 + ms);
  const mid = screen.getByRole('dialog').style.transform;
  fire('pointerup', 100 + dy, 1 + ms);
  act(() => void vi.advanceTimersByTime(400));
  return mid;
}

it('follows the finger, and closes once when dragged far enough', () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  expect(pull(header(), DRAG_TO_CLOSE)).toBe(`translateY(${DRAG_TO_CLOSE}px)`);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('a quick flick closes it sooner', () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  pull(header(), 50, 40);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('springs back from a short, slow drag, and a drag up does not move it', () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  pull(header(), DRAG_TO_CLOSE - 1);
  expect(pull(header(), -200)).toBe('');
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').style.transform).toBe('');
});

it('never closes while a save is in flight', () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} busy />);
  pull(header(), 400);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').style.transform).toBe('');
});

it('comes back when closing was refused', () => {
  render(<Page onClose={() => {}} />);
  pull(header(), 400);
  expect(screen.getByRole('dialog').style.transform).toBe('');
});

it('leaves a button in the header, and a drag inside the form, alone', () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  pull(screen.getByRole('button', { name: 'Draft' }), 400);
  pull(screen.getByLabelText('Name'), 400);
  expect(onClose).not.toHaveBeenCalled();
});

it('is a phone’s gesture: on a desktop the header does not drag', () => {
  screenIs(false);
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  expect(pull(header(), 400)).toBe('');
  expect(onClose).not.toHaveBeenCalled();
});
