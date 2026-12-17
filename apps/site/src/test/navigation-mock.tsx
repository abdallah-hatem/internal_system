import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { push } from './render';

/** Stand-in for @/i18n/navigation in component tests (no Next router in jsdom). */
export const navigationMock = {
  Link: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push, replace: push, back: () => undefined, refresh: () => undefined }),
  usePathname: () => '/',
  redirect: () => undefined,
  getPathname: () => '/',
};
