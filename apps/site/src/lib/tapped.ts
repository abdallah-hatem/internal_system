'use client';

import { usePathname } from '@/i18n/navigation';
import { create } from 'zustand';

/** The page a shopper has just tapped, until any page arrives. `path` has no language in it, as the menus read it. */
export const useTapped = create<{ path: string | null }>(() => ({ path: null }));

/** The page the menus mark: the one just tapped, else the one open. */
export function useShownPath(): string {
  const open = usePathname();
  return useTapped((s) => s.path) ?? open;
}
