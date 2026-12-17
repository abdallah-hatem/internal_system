import type { ShopConfig, ShopProduct } from '@sf/shared';
import { CONFIG, PRODUCTS } from '../../mock/data.ts';

export const config: ShopConfig = structuredClone(CONFIG);
export const y30: ShopProduct = PRODUCTS.find((p) => p.slug === 'y30-headset')!;
export const q58: ShopProduct = PRODUCTS.find((p) => p.slug === 'q58-max-headset')!;
export const screws: ShopProduct = PRODUCTS.find((p) => p.slug === 'universal-screws-177')!;
