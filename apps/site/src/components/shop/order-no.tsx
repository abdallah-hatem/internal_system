/** An order's number. A browser breaks a line at its dash: "SF-" at the end of one, the digits on the next. */
export function OrderNo({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <bdi className={`whitespace-nowrap ${className}`}>{children}</bdi>;
}
