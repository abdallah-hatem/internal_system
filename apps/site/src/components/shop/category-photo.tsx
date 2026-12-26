'use client';

import type { ShopCategory } from '@sf/shared';
import Image from 'next/image';
import { type CSSProperties, useState } from 'react';
import type { CategoryArt } from '@/lib/category-art';
import { photoLoader } from '@/lib/photo-loader';

const percent = (n: number) => `${n * 100}%`;

/**
 * The product on a category's card. The empty space around it in its photo is left out, so every product is as big as
 * its card allows and starts level with the others. A photo that still has its background is shown as a framed print,
 * and with no photo, or one that does not arrive, the card has our own picture (`ours`). The name beside it says what
 * it is, so the picture has no words of its own.
 */
export function CategoryPhoto({ src, cutOut, ours }: { src: string | null; cutOut?: ShopCategory['imageCutOut']; ours: CategoryArt }) {
  const [failed, setFailed] = useState<string>();
  const photo = src !== failed ? src : null;
  const cut = photo ? cutOut : null;
  // The whole photo is laid under a window as big as the product, moved so that the product fills it. `right` is let go:
  // with both sides set, a right-to-left page keeps to the right one and the product is cut.
  const whole = cut && { left: percent(-cut.x / cut.width), top: percent(-cut.y / cut.height), right: 'auto', bottom: 'auto', width: percent(1 / cut.width), height: percent(1 / cut.height) };
  const shown = photo ?? ours.src;
  const ratio = !photo ? ours.ratio : cut ? (cut.ratio * cut.width) / cut.height : 1;
  return (
    <span className="cat-stage">
      <span className={photo && !cut ? 'cat-pic cat-print' : 'cat-pic'} style={{ '--ratio': ratio } as CSSProperties}>
        <span className="cat-whole" style={whole ?? undefined}>
          <Image key={shown} loader={photoLoader} unoptimized={!photo} src={shown} alt="" fill sizes="(min-width: 900px) 540px, 270px" onError={() => photo && setFailed(photo)} />
        </span>
      </span>
    </span>
  );
}
