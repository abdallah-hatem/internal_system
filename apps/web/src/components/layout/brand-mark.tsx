/** The business's name beside its logo — a name, the same in every language. */
export const BRAND_NAME = 'S&F';

/**
 * S&F Apex racing-stripe wordmark (SF-Apex/styles.css `.d0 .logo`):
 * three slanted racing-red bars followed by skewed Archivo "S&F".
 */
export function BrandMark({
  size = 28,
  showWordmark = false,
  className = '',
}: {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}) {
  const barHeight = Math.max(18, Math.round(size * 0.82));
  const barWidth = Math.max(16, Math.round(size * 0.78));
  return (
    <span
      role="img"
      className={`inline-flex items-center gap-2 select-none ${className}`}
      style={{ transform: 'skewX(-13deg)' }}
      aria-label={BRAND_NAME}
    >
      <span
        aria-hidden="true"
        style={{
          width: barWidth,
          height: barHeight,
          background:
            'repeating-linear-gradient(90deg, var(--brand-stripe) 0 25%, transparent 25% 37.5%)',
        }}
      />
      {showWordmark && (
        <span
          className="font-bold leading-none tracking-[-0.06em]"
          style={{
            fontFamily: 'var(--font-brand), var(--font-display), sans-serif',
            fontSize: Math.round(size * 0.95),
          }}
        >
          {BRAND_NAME}
        </span>
      )}
    </span>
  );
}
