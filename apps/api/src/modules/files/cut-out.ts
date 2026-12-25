import sharp from 'sharp';

/** Where the product sits in its photo: the sides as parts of the photo (0 to 1), and the photo's width over its height. */
export interface CutOut {
  x: number;
  y: number;
  width: number;
  height: number;
  ratio: number;
}

/** Fainter than this is the soft edge of a cut-out, not the product. */
const SEEN = 12;

/**
 * The product inside a photo whose background was taken off, or null for a photo that still has one. Nothing on
 * file says which is which, and the empty space around a product is different in every photo.
 *
 * A cut-out is one whose edge is mostly clear. Rounded corners or one clear side do not make one.
 */
export async function cutOutOf(photo: Buffer): Promise<CutOut | null> {
  if (!(await sharp(photo).metadata()).hasAlpha) return null;
  const { data, info } = await sharp(photo)
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let [left, top, right, bottom] = [w, h, -1, -1];
  let edgeSeen = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x] <= SEEN) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edgeSeen++;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  // Nothing in it at all, or half its edge or more is picture.
  if (right < 0 || edgeSeen * 2 >= 2 * (w + h) - 4) return null;
  // One dot more on every side, so the soft edge is not cut.
  left = Math.max(0, left - 1);
  top = Math.max(0, top - 1);
  right = Math.min(w - 1, right + 1);
  bottom = Math.min(h - 1, bottom + 1);
  return {
    x: left / w,
    y: top / h,
    width: (right - left + 1) / w,
    height: (bottom - top + 1) / h,
    ratio: w / h,
  };
}
