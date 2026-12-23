import { expect, it } from 'vitest';
import { heroPicture } from './hero-picture';
import { photoLoader } from './photo-loader';

it('is the media domain’s picture, at a size that exists there, when there is one', () => {
  const { src, onMedia } = heroPicture('https://media.example.com/');
  expect(onMedia).toBe(true);
  expect(src).toBe('https://media.example.com/site/hero-headset-v1-card.webp');
  expect(photoLoader({ src, width: 640 })).toBe(src);
  expect(photoLoader({ src, width: 1080 })).toBe('https://media.example.com/site/hero-headset-v1-original.webp');
});

it.each([undefined, ''])('is our own file when the media domain is %p', (media) => {
  expect(heroPicture(media)).toEqual({ src: '/images/hero-headset.png', onMedia: false });
});
