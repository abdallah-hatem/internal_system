import type { ShopStockBand } from '@sf/shared';
import { useTranslations } from 'next-intl';

const CLS: Record<ShopStockBand, string> = { IN_STOCK: 's-in', LOW_STOCK: 's-few', OUT_OF_STOCK: 's-out' };

/** Stock in words, never a count. The lamps only repeat the words. */
export function StockBand({ band, className, lamps = true }: { band: ShopStockBand; className?: string; lamps?: boolean }) {
  const t = useTranslations('stock');
  return (
    <span className={`stock ${CLS[band]}${className ? ` ${className}` : ''}`}>
      {lamps && (
        <span className="lamps" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      {t(band)}
    </span>
  );
}
