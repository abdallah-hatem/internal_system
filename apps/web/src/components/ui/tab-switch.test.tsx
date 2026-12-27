import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { Pagination } from './pagination';
import { Segmented } from './segmented';
import { TabBar } from './tab-bar';

/**
 * The red moves to the chosen tab at once (owner, 2026-12-22: "when switching
 * tabs it flashes a bit the red selected tab"). With a colour fade the old tab
 * lost its red while the new one gained it, so both were half red together.
 */
const FADES = /\btransition(-all|-colors)?(?![\w-])/;
const OPTIONS = [
  { key: 'a', value: 'a', label: 'A' },
  { key: 'b', value: 'b', label: 'B' },
];

describe('switching tabs', () => {
  it('no tab fades its colours', () => {
    render(<TabBar label="Views" value="a" onChange={() => {}} tabs={OPTIONS} />);
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).not.toMatch(FADES);
  });

  it('no option of a switch fades its colours', () => {
    render(<Segmented label="Show" value="a" onChange={() => {}} options={OPTIONS} />);
    for (const option of screen.getAllByRole('radio')) expect(option.className).not.toMatch(FADES);
  });

  it('no page button fades its colours', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <Pagination page={2} totalPages={5} totalItems={47} onPageChange={() => {}} />
      </NextIntlClientProvider>,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(5);
    for (const button of buttons) expect(button.className).not.toMatch(FADES);
  });

  it.each([
    ['sidebar', 'layout/app-shell.tsx', "aria-current={active ? 'page' : undefined}"],
    ['phone bar', 'layout/phone-bar.tsx', "aria-current={active ? 'page' : undefined}"],
    ['cycle tabs', 'cycles/cycle-summary.tsx', 'border-b-2 px-4 py-2.5 text-sm font-semibold'],
    ['Analytics periods', 'analytics/profit-and-loss-section.tsx', 'rounded-[4px] px-3 py-1.5 text-xs font-bold'],
    ['list filters', 'ui/list-toolbar.tsx', 'rounded-lg border px-3.5 text-sm font-semibold'],
    ['customer tabs', '../app/[locale]/customers/[id]/page.tsx', 'border-b-[3px] px-3 text-sm font-semibold'],
    ['Inventory filters', '../app/[locale]/inventory/page.tsx', 'rounded-md px-3 py-1.5 text-xs font-semibold'],
  ])('the %s switches at once', (_name, file, anchor) => {
    const parts = readFileSync(join(__dirname, '..', file), 'utf8').split(anchor);
    expect(parts.length).toBeGreaterThan(1);
    for (const after of parts.slice(1)) expect(after.slice(0, 260)).not.toMatch(FADES);
  });
});
