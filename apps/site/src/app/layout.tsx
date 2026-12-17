import type { ReactNode } from 'react';
import './globals.css';

/** The <html> element lives in [locale]/layout.tsx, where the language and direction are known. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
