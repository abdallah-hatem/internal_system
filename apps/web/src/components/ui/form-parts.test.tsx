import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { EffectBar, QtyStepper } from './form-parts';

afterEach(cleanup);

function Count({ start, min, max }: { start: string; min?: number; max?: number }) {
  const [v, setV] = useState(start);
  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <QtyStepper value={v} onChange={setV} of="Headset" min={min} max={max} inputProps={{ 'aria-label': 'Quantity' }} />
    </NextIntlClientProvider>
  );
}
const field = () => screen.getByLabelText('Quantity') as HTMLInputElement;
const more = () => screen.getByRole('button', { name: 'One more: Headset' });
const less = () => screen.getByRole('button', { name: 'One less: Headset' });

describe('QtyStepper', () => {
  it('counts up and down by one', () => {
    render(<Count start="4" max={9} />);
    fireEvent.click(more());
    expect(field().value).toBe('5');
    fireEvent.click(less());
    fireEvent.click(less());
    expect(field().value).toBe('3');
  });

  it('its buttons stop at none and at all there is', () => {
    render(<Count start="1" max={2} />);
    fireEvent.click(less());
    expect(field().value).toBe('0');
    expect(less()).toHaveProperty('disabled', true);
    fireEvent.click(more());
    fireEvent.click(more());
    expect(field().value).toBe('2');
    expect(more()).toHaveProperty('disabled', true);
  });

  it('keeps a number typed past the limit, for the form to refuse', () => {
    render(<Count start="1" max={2} />);
    fireEvent.change(field(), { target: { value: '50' } });
    expect(field().value).toBe('50');
    fireEvent.click(less());
    expect(field().value).toBe('2');
  });

  it('starts from none when what is typed is not a number', () => {
    render(<Count start="abc" max={5} />);
    fireEvent.click(more());
    expect(field().value).toBe('1');
  });

  it('never submits the form it sits in', () => {
    const save = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(<form onSubmit={save}><Count start="1" /></form>);
    fireEvent.click(more());
    fireEvent.click(less());
    expect(save).not.toHaveBeenCalled();
  });
});

describe('EffectBar', () => {
  const widths = (el: HTMLElement) => [...el.querySelectorAll('span')].map((s) => parseFloat(s.style.width));
  it('never runs past its end, and draws nothing of nothing', () => {
    const { container, rerender } = render(<EffectBar total={100} parts={[{ value: 80, tone: 'good' }, { value: 70, tone: 'info' }]} />);
    expect(widths(container)).toEqual([80, 20]);
    rerender(<EffectBar total={0} parts={[{ value: 5, tone: 'good' }]} />);
    expect(widths(container)).toEqual([0]);
  });
});
