import sharp, { type Sharp } from 'sharp';

import { cutOutOf } from './cut-out';
import { processImage } from './image-pipeline';

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const canvas = (background: object, channels: 3 | 4 = 4) =>
  sharp({
    create: {
      width: 400,
      height: 200,
      channels,
      background: background as never,
    },
  });
const block = (width: number, height: number) =>
  canvas({ r: 20, g: 20, b: 20, alpha: 1 }).resize(width, height, {
    fit: 'fill',
  });
const with_ = async (
  base: Sharp,
  w: number,
  h: number,
  left: number,
  top: number,
) =>
  base
    .composite([{ input: await block(w, h).png().toBuffer(), left, top }])
    .png()
    .toBuffer();
/** As a photo is stored: through the upload, and its smallest copy. */
const stored = async (photo: Buffer) =>
  (await processImage(photo)).find((d) => d.variant === 'THUMB')!.bytes;

/** Where the product is in its photo (BUSINESS_LOGIC §24, owner 2026-12-25). */
describe('the product inside a photo', () => {
  it('is found in a photo with no background, however much empty space is around it', async () => {
    const box = await cutOutOf(
      await stored(await with_(canvas(CLEAR), 200, 50, 40, 100)),
    );
    expect(box!.ratio).toBe(2);
    expect(box!.x).toBeCloseTo(0.1, 1);
    expect(box!.y).toBeCloseTo(0.5, 1);
    expect(box!.width).toBeCloseTo(0.5, 1);
    expect(box!.height).toBeCloseTo(0.25, 1);
  });

  it('still counts as cut out when the product touches a side', async () => {
    const box = await cutOutOf(
      await stored(await with_(canvas(CLEAR), 200, 100, 0, 50)),
    );
    expect(box).toMatchObject({ x: 0 });
  });

  it.each([
    ['has no clear part', () => canvas({ r: 255, g: 255, b: 255 }, 3).png()],
    [
      'could be clear and is not',
      () => canvas({ r: 255, g: 255, b: 255, alpha: 1 }).png(),
    ],
    ['is empty', () => canvas(CLEAR).png()],
  ])('is null for a photo that %s', async (_, make) => {
    expect(await cutOutOf(await stored(await make().toBuffer()))).toBeNull();
  });

  it('is null for a photo with its background and only rounded corners, or a clear strip on one side', async () => {
    const rounded = await canvas({ r: 255, g: 255, b: 255, alpha: 1 })
      .composite([
        {
          input: Buffer.from(
            '<svg width="400" height="200"><rect width="400" height="200" rx="40"/></svg>',
          ),
          blend: 'dest-in',
        },
      ])
      .png()
      .toBuffer();
    expect(await cutOutOf(await stored(rounded))).toBeNull();
    expect(
      await cutOutOf(await stored(await with_(canvas(CLEAR), 340, 200, 60, 0))),
    ).toBeNull();
  });
});
