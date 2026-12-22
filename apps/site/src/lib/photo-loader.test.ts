import { expect, it } from 'vitest';
import { photoLoader } from './photo-loader';

const at = (name: string) => `https://media.sfmotostore.com/products/p-card.webp/${name}`;

it.each([
  [96, 'a1-thumb.webp'],
  [256, 'a1-thumb.webp'],
  [384, 'a1-card.webp'],
  [828, 'a1-card.webp'],
  [1080, 'a1-original.webp'],
  [3840, 'a1-original.webp'],
])('at %i wide, takes %s', (width, name) => {
  for (const from of ['thumb', 'card', 'original']) {
    expect(photoLoader({ src: at(`a1-${from}.webp`), width })).toBe(at(name));
  }
});

it.each(['/images/hero-headset.png', 'https://example.com/a-card.jpg', 'https://example.com/a-card.webp?v=2', at('discard.webp')])(
  'leaves %s as it is',
  (src) => expect(photoLoader({ src, width: 96 })).toBe(src),
);
