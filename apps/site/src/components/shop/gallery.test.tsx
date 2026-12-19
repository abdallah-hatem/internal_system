import { fireEvent, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { renderIntl } from '@/test/render';
import { Gallery } from './gallery';
import { ProductVisual } from './product-visual';

it('uses only saved photos for the gallery and thumbnail selection', () => {
  renderIntl(<Gallery name="Y30" images={['/front.png', '/side.png']} tag={null} />, 'en');
  const main = screen.getByRole('img');
  expect(main.getAttribute('src')).toContain('front.png');
  fireEvent.click(screen.getAllByRole('button')[1]!);
  expect(main.getAttribute('src')).toContain('side.png');
  expect(screen.queryByText('No photo')).toBeNull();
});

it('shows a localized empty state when a product photo fails to load', () => {
  renderIntl(<ProductVisual src="/missing.png" label="Q58" />);
  fireEvent.error(screen.getByRole('img'));
  expect(screen.getByText('لا توجد صورة')).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
});
