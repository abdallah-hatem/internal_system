import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { renderIntl } from '@/test/render';
import { Gallery } from './gallery';
import { ProductVisual } from './product-visual';

it('uses only saved photos for the gallery and thumbnail selection', () => {
  renderIntl(<Gallery name="Y30" images={['/front.png', '/side.png']} tag={null} />, 'en');
  expect(screen.getByRole('img').getAttribute('src')).toContain('front.png');
  fireEvent.click(screen.getAllByRole('button')[1]!);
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
const pick = (n: number) => fireEvent.click(screen.getAllByRole('button')[n]!);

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
