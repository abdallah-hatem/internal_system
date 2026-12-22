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
