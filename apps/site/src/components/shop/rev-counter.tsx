/** Revs while a picture is on its way (owner 2026-12-23). A picture already
 *  here never shows it: it waits a moment before appearing. */
export function RevCounter({ label }: { label: string }) {
  return (
    <div className="revs" role="status" data-testid="photo-loading">
      <span className="streaks" aria-hidden="true"><i /><i /><i /><i /></span>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <path className="revs-dial" d="M25 95A49.5 49.5 0 1 1 95 95" pathLength="100" />
        <path className="revs-red" d="M25 95A49.5 49.5 0 1 1 95 95" pathLength="100" />
        <path className="revs-fill" d="M25 95A49.5 49.5 0 1 1 95 95" pathLength="100" />
        <path className="revs-needle" d="M58 60 60 22 62 60Z" />
        <circle className="revs-hub" cx="60" cy="60" r="7" />
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
}
