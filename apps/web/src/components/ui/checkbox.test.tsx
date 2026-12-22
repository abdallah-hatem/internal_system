import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Checkbox } from './checkbox';

/** Our own checkbox, not the browser's (owner, 2026-12-22: "no native elements"). */

afterEach(cleanup);
const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Put back' });

function Held({ mixed }: { mixed?: boolean }) {
  const [on, setOn] = useState(false);
  return <Checkbox label="Put back" checked={on} mixed={mixed} onChange={(e) => setOn(e.target.checked)} />;
}

describe('Checkbox', () => {
  it("the browser's own box is taken away", () => {
    render(<Held />);
    expect(box().className).toContain('appearance-none');
  });

  it('its words tick it, and tick it off again', () => {
    render(<Held />);
    fireEvent.click(screen.getByText('Put back'));
    expect(box().checked).toBe(true);
    fireEvent.click(box());
    expect(box().checked).toBe(false);
  });

  it('some of several ticked reads as mixed; all ticked does not', () => {
    render(<Held mixed />);
    expect(box().indeterminate).toBe(true);
    fireEvent.click(box());
    expect(box().indeterminate).toBe(false);
  });

  it('a disabled one cannot be ticked, and goes into a form by its name', () => {
    render(
      <form data-testid="f">
        <Checkbox label="Put back" name="back" defaultChecked />
        <Checkbox label="Locked" name="locked" disabled />
      </form>,
    );
    fireEvent.click(screen.getByText('Locked'));
    expect([...new FormData(screen.getByTestId<HTMLFormElement>('f')).keys()]).toEqual(['back']);
  });
});

describe('no native controls outside the kit', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [join(dir, f.name)] : [],
    );

  // eslint freezes old violations per file; this has no such list.
  it('no page draws its own checkbox or radio, or opens a browser pop-up', () => {
    const all = files(join(process.cwd(), 'src'));
    expect(all.length).toBeGreaterThan(200);
    const bad = all.filter((f) => {
      const source = readFileSync(f, 'utf8');
      return (
        /window\.(prompt|confirm|alert)\(/.test(source) ||
        (!f.includes(join('components', 'ui')) && /<input[^>]*type="(checkbox|radio)"/.test(source))
      );
    });
    expect(bad).toEqual([]);
  });
});
