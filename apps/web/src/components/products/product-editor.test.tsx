import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { ProductEditor } from './product-editor';
import { productContentSchema } from '@/shared-contract/shop';

vi.mock('../entities/entity-forms', () => ({ ProductFields: () => <input name="name" /> }));
vi.mock('./product-photos', () => ({ useProductPhotos: () => ({ data: [] }) }));
afterEach(cleanup);

it('keeps translations and ordered specs across tabs and blocks incomplete rows', () => {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={en}>
      <form>
        <ProductEditor />
      </form>
    </NextIntlClientProvider>,
  );
  const form = container.querySelector('form')!;
  const read = () => productContentSchema.parse(JSON.parse(String(new FormData(form).get('content'))));
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const setDescription = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Full description' }), { target: { value } });
  setDescription('English copy');
  click('العربية');
  setDescription('وصف');
  click('English');
  click('Specifications');
  click('Weight');
  expect(form.checkValidity()).toBe(false);
  fireEvent.change(screen.getByLabelText('English value'), { target: { value: '10 g' } });
  click('Material');
  fireEvent.change(screen.getAllByLabelText('English value')[1], { target: { value: 'Steel' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Move up' })[1]);
  click('Fit & box');
  expect(form.checkValidity()).toBe(true);
  expect(read().specs.map((s) => s.label)).toEqual(['Material', 'Weight']);
  expect(read()).toMatchObject({ full: 'English copy', fullAr: 'وصف' });
});
