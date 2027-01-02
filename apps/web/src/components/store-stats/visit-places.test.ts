import { describe, expect, it } from 'vitest';
import { SHOP_STAT_CITIES } from '@/shared-contract/shop-stats';
import { dotsOf, LABEL_SIZE, MAP_HEIGHT, MAP_WIDTH } from './egypt-map';

const say = (city: string, visits: number) => `${city} ${visits}`;

describe('the cities on the map', () => {
  it('puts every city we know inside the map, north above south and west before east', () => {
    const dots = dotsOf(SHOP_STAT_CITIES.map((c, i) => ({ city: c.name, visits: i + 1 })), say);
    expect(dots).toHaveLength(SHOP_STAT_CITIES.length);
    for (const d of dots) {
      expect(d.x - d.r).toBeGreaterThan(0);
      expect(d.x + d.r).toBeLessThan(MAP_WIDTH);
      expect(d.y - d.r).toBeGreaterThan(0);
      expect(d.y + d.r).toBeLessThan(MAP_HEIGHT);
    }
    const at = (city: string) => dots.find((d) => d.city === city)!;
    expect(at('Alexandria').y).toBeLessThan(at('Cairo').y);
    expect(at('Cairo').y).toBeLessThan(at('Aswan').y);
    expect(at('Cairo').x).toBeLessThan(at('Hurghada').x);
  });

  it('no name lies on another, however many cities there are', () => {
    const labels = dotsOf(SHOP_STAT_CITIES.map((c) => ({ city: c.name, visits: 5 })), say).flatMap((d) => (d.label ? [d.label] : []));
    expect(labels.length).toBeGreaterThan(5);
    const boxes = labels.map((l) => {
      const wide = l.text.length * LABEL_SIZE * 0.6;
      const left = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - wide : l.x - wide / 2;
      return { left, right: left + wide, y: l.y };
    });
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => expect(a.left < b.right && b.left < a.right && Math.abs(a.y - b.y) < LABEL_SIZE - 0.01).toBe(false)),
    );
  });

  it('a city it does not know, no city and no visit have no circle; the biggest comes first', () => {
    const dots = dotsOf([{ city: 'Tanta', visits: 1 }, { city: 'Atlantis', visits: 50 }, { city: null, visits: 9 }, { city: 'Giza', visits: 0 }, { city: 'Cairo', visits: 30 }], say);
    expect(dots.map((d) => d.city)).toEqual(['Cairo', 'Tanta']);
    expect(dots[0].r).toBeGreaterThan(dots[1].r);
    expect(dotsOf([], say)).toEqual([]);
  });

  it('each name stands for one city only', () => {
    const names = SHOP_STAT_CITIES.flatMap((c) => [c.name, ...c.also]).map((n) => n.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const twice = SHOP_STAT_CITIES.flatMap((c) => [...new Set([c.name, ...c.also].map((n) => n.toLowerCase().replace(/[^a-z0-9]/g, '')))]);
    expect(new Set(names).size).toBe(twice.length);
  });
});
