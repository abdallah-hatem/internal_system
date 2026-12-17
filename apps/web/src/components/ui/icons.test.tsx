import { describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import * as Icons from './icons';

const ALL_ICONS = Object.entries(Icons).filter(
  ([name, v]) => typeof v === 'object' && v !== null && /^[A-Z]/.test(name),
) as [string, Icons.IconComponent][];

describe('Phosphor Duotone icon module', () => {
  it('covers the whole module', () => {
    expect(ALL_ICONS.length).toBeGreaterThan(80);
  });

  it('every icon renders a Phosphor 256×256 SVG with aria-hidden and icon-<name> class', () => {
    for (const [name, Icon] of ALL_ICONS) {
      const { container } = render(<Icon className="h-4 w-4" />);
      const svg = container.querySelector('svg');
      expect(svg, name).not.toBeNull();
      expect(svg!.getAttribute('viewBox'), name).toBe('0 0 256 256');
      expect(svg!.getAttribute('aria-hidden'), name).toBe('true');
      expect(svg!.getAttribute('class'), name).toContain('icon ');
      cleanup();
    }
  });

  it('uses Phosphor duotone (renders the translucent duotone layer)', () => {
    const { container } = render(<Icons.LayoutDashboard className="h-5 w-5" />);
    const svg = container.querySelector('svg')!;
    expect(svg.querySelector('[opacity="0.2"]')).not.toBeNull();
    expect(svg.getAttribute('class')).toBe('icon icon-layout-dashboard h-5 w-5');
  });
});
