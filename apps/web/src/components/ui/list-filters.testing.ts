import { fireEvent, screen, waitFor, within } from '@testing-library/react';

/**
 * A list's Filters, worked the way a person does: open the button, then press
 * a choice (`list-toolbar.tsx`), or a row of a long list, which is open in its
 * column on a computer and a field that opens a sheet on a phone (`FilterPicker`).
 */
export function openFilters() {
  const button = screen.getByTestId('list-filters');
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
}

const field = (filter: HTMLElement) => filter.querySelector<HTMLElement>('[data-slot="select-trigger"]');
const isLong = (filter: HTMLElement) => !!filter.querySelector('[data-slot="filter-list"]');

/** What one filter says now: its chosen row, its field's text, or its pressed choice. */
export function shows(filter: HTMLElement): string {
  const phone = field(filter);
  if (phone) return phone.textContent ?? '';
  if (isLong(filter)) return filter.querySelector('[role="option"][data-chosen]')?.textContent ?? '';
  return within(filter)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)
    .join(', ');
}

/** The rows a long filter offers, top to bottom; on a phone its sheet is opened first. */
export async function rowsOf(filter: HTMLElement): Promise<HTMLElement[]> {
  const phone = field(filter);
  if (!phone) return within(filter).getAllByRole('option');
  fireEvent.click(phone);
  return screen.findAllByRole('option');
}

export async function pickIn(filter: HTMLElement, label: string) {
  if (!field(filter) && !isLong(filter)) return void fireEvent.click(within(filter).getByRole('button', { name: label }));
  const rows = field(filter) ? await rowsOf(filter) : null;
  // The choices may still be loading: every category, every customer.
  const row = await waitFor(() => {
    const found = (rows ?? within(filter).getAllByRole('option')).find((o) => o.textContent?.includes(label));
    if (!found) throw new Error(`no option ${label}`);
    return found;
  });
  fireEvent.click(row);
}

export function filterShows(testId: string): string {
  openFilters();
  return shows(screen.getByTestId(testId));
}

export async function pickFilter(testId: string, label: string) {
  openFilters();
  await pickIn(screen.getByTestId(testId), label);
}
