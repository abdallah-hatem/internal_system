import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/test/render';
import { Gallery } from './gallery';
import { ProductVisual } from './product-visual';

it('uses only saved photos for the gallery and thumbnail selection', () => {
  renderIntl(<Gallery name="Y30" images={['/front.png', '/side.png']} tag={null} />, 'en');
  expect(screen.getByRole('img').getAttribute('src')).toContain('front.png');
  pick(1);
  expect(screen.getByRole('img').getAttribute('src')).toContain('side.png');
  expect(screen.queryByText('No photo')).toBeNull();
});

it('shows a localized empty state when a product photo fails to load', () => {
  renderIntl(<ProductVisual src="/missing.png" label="Q58" />);
  fireEvent.error(screen.getByRole('img'));
  expect(screen.getByText('لا توجد صورة')).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
});

const revs = () => screen.queryByRole('status');
const three = ['/a.png', '/b.png', '/c.png'];
const pick = (n: number) => fireEvent.click(screen.getAllByRole('button', { name: /^View / })[n]!);

it('revs from the tap until the picture is here, then stops', async () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  expect(revs()).toBeNull();
  pick(1);
  expect(revs()?.textContent).toBe('Loading picture');
  fireEvent.load(screen.getByRole('img'));
  await waitFor(() => expect(revs()).toBeNull());
});

it('stops when the picture cannot be loaded, and says there is none', () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  pick(1);
  fireEvent.error(screen.getByRole('img'));
  expect(revs()).toBeNull();
  expect(screen.getByText('No photo')).toBeVisible();
});

it('a second tap before the first picture arrives waits for the second', () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  pick(1);
  pick(2);
  expect(screen.getByRole('img').getAttribute('src')).toContain('c.png');
  expect(revs()).not.toBeNull();
});

it('tapping the picture already showing does nothing', () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  pick(0);
  expect(revs()).toBeNull();
});

it('takes photos from where they are kept, small for the row and large for the stage, never resized by our server', () => {
  const media = 'https://media.sfmotostore.com/products/p1/';
  const { container } = renderIntl(<Gallery name="Y30" images={[`${media}a-card.webp`, `${media}b-card.webp`]} tag={null} />, 'en');
  const srcs = [...container.querySelectorAll('img')].flatMap((i) => [i.src, i.srcset]).join(' ');
  expect(srcs).not.toContain('/_next/image');
  expect(srcs).toContain(`${media}b-thumb.webp`);
  expect(srcs).toContain(`${media}a-original.webp`);
});

const six = ['/a.png', '/b.png', '/c.png', '/d.png', '/e.png', '/f.png'];
const stage = () => screen.getByRole('group');

it('shows every picture the office added, however many', () => {
  const { unmount } = renderIntl(<Gallery name="Y30" images={six} tag={null} />, 'en');
  expect(screen.getAllByRole('button', { name: /^View/ })).toHaveLength(6);
  pick(5);
  expect(screen.getByRole('img').getAttribute('src')).toContain('f.png');
  unmount();
  renderIntl(<Gallery name="Y30" images={Array.from({ length: 30 }, (_, n) => `/${n}.png`)} tag={null} />, 'en');
  expect(screen.getAllByRole('button', { name: /^View/ })).toHaveLength(30);
  pick(29);
  expect(screen.getByRole('img').getAttribute('src')).toContain('29.png');
  expect(screen.getByText('30 / 30')).toBeInTheDocument();
});

const swipe = (dx: number, dy = 0, pointerType = 'touch') => {
  const at = (x: number, y: number) => ({ pointerId: 1, isPrimary: true, pointerType, clientX: 200 + x, clientY: 200 + y });
  fireEvent.pointerDown(stage(), at(0, 0));
  fireEvent.pointerUp(stage(), at(dx, dy));
};
const shown = () => screen.getByRole('img').getAttribute('src');

it('a swipe on the big picture goes to the next and back, and stops at both ends', () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  swipe(90); // nothing before the first
  expect(shown()).toContain('a.png');
  swipe(-90);
  expect(shown()).toContain('b.png');
  swipe(-90);
  swipe(-90); // nothing after the last
  expect(shown()).toContain('c.png');
  swipe(90);
  expect(shown()).toContain('b.png');
});

it('in Arabic the row runs the other way, and so does the swipe', () => {
  renderIntl(<div dir="rtl"><Gallery name="Y30" images={three} tag={null} /></div>);
  swipe(90);
  expect(shown()).toContain('b.png');
  swipe(-90);
  expect(shown()).toContain('a.png');
});

it('a scroll down the page, a nudge, or a mouse drag is not a swipe', () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  swipe(-60, 200);
  swipe(-20);
  swipe(-90, 0, 'mouse');
  expect(shown()).toContain('a.png');
});

it('a touch the browser took over for scrolling does not count when it ends', () => {
  renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
  const at = (clientX: number) => ({ pointerId: 1, isPrimary: true, pointerType: 'touch', clientX, clientY: 0 });
  fireEvent.pointerDown(stage(), at(200));
  fireEvent.pointerCancel(stage(), at(200));
  fireEvent.pointerUp(stage(), at(50));
  expect(shown()).toContain('a.png');
});

it('previous and next stop at the ends', () => {
  renderIntl(<Gallery name="Y30" images={six} tag={null} />, 'en');
  const [prev, next] = ['Previous picture', 'Next picture'].map((name) => screen.getByRole('button', { name })) as [HTMLElement, HTMLElement];
  expect(prev).toBeDisabled();
  fireEvent.click(next);
  expect(shown()).toContain('b.png');
  pick(5);
  expect(next).toBeDisabled();
  fireEvent.click(prev);
  expect(shown()).toContain('e.png');
});

it('opens a detail picture edge to edge, and the stage keeps its height when the first comes back', () => {
  renderIntl(<Gallery name="Y30" images={six} tag={null} />, 'en');
  expect(stage()).toHaveAttribute('data-full', 'false');
  expect(stage()).toHaveAttribute('data-tall', 'false');
  pick(4);
  expect(stage()).toHaveAttribute('data-full', 'true');
  expect(stage()).toHaveAttribute('data-tall', 'true');
  pick(0);
  expect(stage()).toHaveAttribute('data-full', 'false');
  // Shrinking again would move the row from under the finger.
  expect(stage()).toHaveAttribute('data-tall', 'true');
});

describe('the pictures full screen', () => {
  const opener = () => screen.getByRole('button', { name: 'Open the picture full screen' });
  const full = () => screen.queryByRole('dialog');
  const inFull = () => within(screen.getByRole('dialog'));
  const now = () => screen.getByRole('dialog').querySelector('[data-on="true"] img')!.getAttribute('src');
  const surface = () => screen.getByRole('dialog').querySelector('.pv-stage')!;
  const zoom = () => (surface() as HTMLElement).style.getPropertyValue('--z') || '1';
  const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y = 0, pointerId = 1) =>
    fireEvent[type](surface(), { pointerId, pointerType: 'touch', button: 0, clientX: x, clientY: y });
  const drag = (dx: number) => { finger('pointerDown', 200); finger('pointerMove', 200 + dx); finger('pointerUp', 200 + dx); };
  const tap = (x = 10) => { finger('pointerDown', x); finger('pointerUp', x); };

  beforeEach(() => window.history.replaceState(null, ''));

  it('opens the picture showing, at its largest size, and says which it is', () => {
    const media = 'https://media.sfmotostore.com/products/p1/';
    renderIntl(<Gallery name="Y30" images={['a', 'b', 'c'].map((n) => `${media}${n}-card.webp`)} tag={null} />, 'en');
    pick(1);
    fireEvent.click(opener());
    const img = screen.getByRole('dialog').querySelector<HTMLImageElement>('[data-on="true"] img')!;
    expect(img.src).toBe(`${media}b-original.webp`);
    expect(inFull().getByText('2 / 3')).toBeInTheDocument();
    expect(full()).toHaveFocus();
  });

  it('a swipe turns the page, stops at both ends, and the page behind stays on the last one seen', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    drag(90);
    expect(now()).toContain('a.png');
    drag(-90);
    drag(-90);
    drag(-90);
    expect(now()).toContain('c.png');
    fireEvent.click(inFull().getByRole('button', { name: 'Close' }));
    expect(full()).toBeNull();
    expect(shown()).toContain('c.png');
    expect(opener()).toHaveFocus();
  });

  it('in Arabic the swipe and the arrow keys run the other way', () => {
    renderIntl(<div dir="rtl"><Gallery name="Y30" images={three} tag={null} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'افتح الصورة بملء الشاشة' }));
    drag(90);
    expect(now()).toContain('b.png');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
    expect(now()).toContain('c.png');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    drag(-90);
    expect(now()).toContain('a.png');
  });

  it('Back closes it and stays on the page; Forward opens it again', async () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    const before = window.history.length;
    fireEvent.click(opener());
    expect(window.history.length).toBe(before + 1);
    act(() => window.history.back());
    await waitFor(() => expect(full()).toBeNull());
    expect(opener()).toHaveFocus();
    act(() => window.history.forward());
    await waitFor(() => expect(full()).not.toBeNull());
  });

  it('closing it takes one step back, never two, however often it is pressed', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    const close = inFull().getByRole('button', { name: 'Close' });
    fireEvent.click(close);
    fireEvent.click(close);
    expect(full()).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it('Escape closes it', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(full()).toBeNull();
  });

  it('two taps zoom in and out; a zoomed picture is dragged, not turned', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    tap();
    expect(zoom()).toBe('1');
    tap();
    expect(zoom()).toBe('2.5');
    drag(-200);
    expect(now()).toContain('a.png');
    tap();
    tap();
    expect(zoom()).toBe('1');
    drag(-90);
    expect(now()).toContain('b.png');
  });

  it('two taps far apart are two taps', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    tap(10);
    tap(200);
    expect(zoom()).toBe('1');
  });

  it('two fingers zoom, and letting go of one does not turn the page', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    finger('pointerDown', 100, 0, 1);
    finger('pointerDown', 200, 0, 2);
    finger('pointerMove', 300, 0, 2);
    expect(zoom()).toBe('2');
    finger('pointerMove', 140, 0, 2); // closer than they started: whole again
    finger('pointerUp', 140, 0, 2);
    finger('pointerMove', -200, 0, 1);
    finger('pointerUp', -200, 0, 1);
    expect(zoom()).toBe('1');
    expect(now()).toContain('a.png');
  });

  it('the next picture opens whole, whatever the last one was zoomed to', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    tap();
    tap();
    fireEvent.click(inFull().getByRole('button', { name: 'Next picture' }));
    expect(now()).toContain('b.png');
    expect(zoom()).toBe('1');
  });

  it('revs until its picture is here', async () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    fireEvent.click(opener());
    expect(inFull().getByRole('status')).toHaveTextContent('Loading picture');
    fireEvent.load(screen.getByRole('dialog').querySelector('[data-on="true"] img')!);
    await waitFor(() => expect(inFull().queryByRole('status')).toBeNull());
  });

  it('one picture opens with nothing to turn, and a product without any has nothing to open', () => {
    const { unmount } = renderIntl(<Gallery name="Y30" images={['/a.png']} tag={null} />, 'en');
    fireEvent.click(opener());
    expect(inFull().getAllByRole('button')).toHaveLength(1);
    drag(-300);
    expect(now()).toContain('a.png');
    unmount();
    window.history.replaceState(null, '');
    renderIntl(<Gallery name="Y30" images={[]} tag={null} />, 'en');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a swipe on the page that ends in a click does not open it', () => {
    renderIntl(<Gallery name="Y30" images={three} tag={null} />, 'en');
    const at = (clientX: number) => ({ pointerId: 1, isPrimary: true, pointerType: 'touch', clientX, clientY: 0 });
    fireEvent.pointerDown(opener(), at(200));
    fireEvent.pointerUp(opener(), at(90));
    fireEvent.click(opener());
    expect(full()).toBeNull();
    fireEvent.pointerDown(opener(), at(200));
    fireEvent.pointerUp(opener(), at(200));
    fireEvent.click(opener());
    expect(full()).not.toBeNull();
  });
});
