/** An order's number. A browser breaks a line at its dash: "SF-" at the end of one, the digits on the next. */
export function OrderNo({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  // The place kept for the saved orders has the real number written into it before React starts (lib/recent-orders.ts).
  return <bdi suppressHydrationWarning className={`whitespace-nowrap ${className}`}>{children}</bdi>;
}
