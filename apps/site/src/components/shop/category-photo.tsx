'use client';

import type { ShopCategory } from '@sf/shared';
import Image from 'next/image';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { photoLoader } from '@/lib/photo-loader';

const percent = (n: number) => `${n * 100}%`;

/**
 * The product on a category's card. The empty space around it in its photo is left out, so every product is as big as
 * its card allows and starts level with the others. A photo that still has its background is shown as a framed print
 * instead, and a category with no photo, or whose photo does not arrive, shows its icon. The name beside it says what
 * it is, so the picture has no words of its own.
 */
export function CategoryPhoto({ src, cutOut, icon }: { src: string | null; cutOut?: ShopCategory['imageCutOut']; icon: ReactNode }) {
  const [failed, setFailed] = useState<string>();
  if (!src || src === failed) return <span className="cat-stage cat-icon">{icon}</span>;
  // The whole photo is laid under a window as big as the product, moved so that the product fills it. `right` is let go:
  // with both sides set, a right-to-left page keeps to the right one and the product is cut.
  const whole = cutOut && { left: percent(-cutOut.x / cutOut.width), top: percent(-cutOut.y / cutOut.height), right: 'auto', bottom: 'auto', width: percent(1 / cutOut.width), height: percent(1 / cutOut.height) };
  return (
    <span className="cat-stage">
      <span
        className={cutOut ? 'cat-pic' : 'cat-pic cat-print'}
        style={cutOut ? ({ '--ratio': (cutOut.ratio * cutOut.width) / cutOut.height } as CSSProperties) : undefined}
      >
        <span className="cat-whole" style={whole ?? undefined}>
          <Image loader={photoLoader} src={src} alt="" fill sizes="(min-width: 900px) 540px, 270px" onError={() => setFailed(src)} />
        </span>
      </span>
    </span>
  );
}
