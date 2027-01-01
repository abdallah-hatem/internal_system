import { Icon } from '@/components/ui/icons';
import { WORDMARK } from '@/lib/drawn-words';

/** Reuse the page containers so the placeholders follow the same breakpoints. */
function PanelSkeleton({ search = false, progress = false }) {
  return (
    <div className="perf-panel skeleton-panel">
      <span className="placeholder only-ph h-3 w-20" />
      <span className="placeholder h-9 w-2/3" />
      {search ? <span className="placeholder only-ph h-12" /> : <span className="placeholder h-4 w-4/5" />}
      {progress && <span className="placeholder h-6" />}
    </div>
  );
}

export function CatalogueSkeleton() {
  return (
    <div className="wrap catalogue shop-loading" aria-hidden="true">
      <PanelSkeleton search />
      <div className="tools">
        <div className="chips skeleton-chips">
          {[1, 2, 3, 4].map(n => <span key={n} className="placeholder h-11 w-24 shrink-0" />)}
        </div>
        <div className="catalogue-bar">
          <span className="placeholder only-ph h-4 w-20" />
          <span className="placeholder h-11 w-32" />
        </div>
      </div>
      <ProductGridSkeleton count={4} />
    </div>
  );
}

export function ProductGridSkeleton({ count }: { count: number }) {
  return (
    <div className="board four shop-loading" aria-hidden="true">
      {Array.from({ length: count }, (_, n) => (
        <div key={n} className="pc">
          <div className="pc-art placeholder" />
          <div className="pc-info">
            <span className="placeholder skeleton-title w-4/5" />
            <span className="placeholder only-desk h-9" />
            <span className="placeholder stock h-[1lh] w-1/2" />
          </div>
          <div className="pc-buy">
            <span className="money placeholder h-[1lh] w-20" />
            <span className="add placeholder" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TrackSkeleton() {
  return (
    <div className="wrap lookup-page shop-loading" aria-hidden="true">
      <PanelSkeleton />
      <div className="card max-w-xl skeleton-stack">
        <span className="placeholder h-4 w-28" /><span className="placeholder h-14" />
        <span className="placeholder h-4 w-24" /><span className="placeholder h-14" />
        <span className="placeholder h-12" />
      </div>
    </div>
  );
}

export function OrderSkeleton() {
  return (
    <div className="shop-loading" aria-hidden="true">
      <PanelSkeleton progress />
      <div className="pay">
        <div className="pay-main">
          <div className="card skeleton-stack">
            <span className="placeholder h-5 w-1/2" />
            <span className="placeholder h-12" />
            <span className="placeholder h-11" />
          </div>
          <div className="card skeleton-stack">
            {[1, 2, 3].map(n => <span key={n} className="placeholder h-10 w-2/3" />)}
          </div>
        </div>
        <div className="pay-side"><div className="card placeholder h-52" /></div>
      </div>
    </div>
  );
}

export function AccountSkeleton() {
  return (
    <div className="wrap account-page shop-loading" aria-hidden="true">
      <div className="mx-auto grid max-w-3xl gap-5 py-8">
        <span className="placeholder h-9 w-1/2" />
        <div className="card placeholder h-24" />
        <div className="card skeleton-stack">
          <span className="placeholder h-5 w-1/3" />
          {[1, 2, 3].map(n => <span key={n} className="placeholder h-14" />)}
        </div>
      </div>
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div className="wrap checkout-page shop-loading" aria-hidden="true">
      {/* The phone's own line (checkout-top.tsx): with it here the header and the tabs are gone from the first moment. */}
      <div className="checkout-top only-ph">
        <span className="step-back"><Icon name="caretLeft" weight="bold" className="flip" /></span>
        <span className="placeholder h-10 w-32" />
        <span className="brand"><span className="brand-bars" /><span className="brand-word">{WORDMARK}</span></span>
        <div className="perf-progress">{[1, 2, 3].map(n => <i key={n} />)}</div>
      </div>
      <span className="placeholder only-desk mb-4 h-6" />
      <span className="placeholder only-desk mb-4 h-9 w-1/2" />
      {/* On a phone, as tall as the products' card with one product in it. */}
      <div className="card placeholder mb-4 h-[355px] min-[900px]:h-20" />
      <div className="card skeleton-stack">
        {[1, 2, 3, 4].map(n => <span key={n} className="placeholder h-14" />)}
      </div>
    </div>
  );
}
