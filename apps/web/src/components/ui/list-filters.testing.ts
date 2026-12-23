import { fireEvent, screen, within } from '@testing-library/react';

/**
 * A list's Filters, worked the way a person does: open the button, then press
 * a choice or pick from a picker (`list-toolbar.tsx`).
 */
export function openFilters() {
  const button = screen.getByTestId('list-filters');
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
}

/** What one filter says now: its pressed choice, or its picker's text. */
export function filterShows(testId: string): string {
  openFilters();
  const filter = screen.getByTestId(testId);
  const picker = within(filter).queryByRole('combobox');
  if (picker) return picker.textContent ?? '';
  return within(filter)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)
    .join(', ');
}

export async function pickFilter(testId: string, label: string) {
  openFilters();
  const filter = screen.getByTestId(testId);
  const picker = within(filter).queryByRole('combobox');
  if (!picker) return void fireEvent.click(within(filter).getByRole('button', { name: label }));
  fireEvent.click(picker);
  const option = (await screen.findAllByRole('option')).find((o) => o.textContent?.includes(label));
  if (!option) throw new Error(`no option ${label}`);
  fireEvent.click(option);
}
