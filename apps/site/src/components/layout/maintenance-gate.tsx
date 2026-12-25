'use client';

import type { ReactNode } from 'react';
import { usePathname } from '@/i18n/navigation';

/**
 * What stays open while the shop is down for maintenance (owner 2026-12-17): a
 * buyer who already placed an order can still open it, send the transfer proof
 * and track it — someone 5 minutes into a 20-minute window to pay must not lose
 * the amount and the address. So can a cash order's buyer confirm it from our WhatsApp message (2026-12-25). Browsing and a new checkout close (the API
 * refuses new orders with MAINTENANCE as well).
 */
export function maintenanceAllows(pathname: string): boolean {
  return /^\/((order|confirm)\/[^/]+|track)\/?$/.test(pathname);
}

/** Shows `children` on the pages maintenanceAllows, and `closed` (the maintenance page) everywhere else. */
export function MaintenanceGate({ closed, children }: { closed: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  return <>{maintenanceAllows(pathname) ? children : closed}</>;
}
