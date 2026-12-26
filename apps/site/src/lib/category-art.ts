import type { ShopCategory } from '@sf/shared';

/** Each kind has two pictures under its name: the cut-out here, and the card for a shared link (scripts/share-cards.mjs). */
export type CategoryKind =
  | 'headset' | 'bag' | 'screws' | 'phone-holder' | 'brake-pads' | 'brakes' | 'oil-filters' | 'exhaust' | 'helmet-road' | 'helmet-cross' | 'electronics' | 'parts';
/** A cut-out picture of our own for a kind of category, and its shape (width / height). */
export interface CategoryArt { kind: CategoryKind; src: string; ratio: number }
const art = (kind: CategoryKind, width: number, height: number): CategoryArt => ({ kind, src: `/images/categories/${kind}.webp`, ratio: width / height });

/**
 * Which picture goes with which category, from its address and its names; the first that fits, so the narrower kind
 * comes before the wider one (brake pads before brakes, full face before helmets, headphones before phone holders).
 * `always`: also when a product has a photo of its own (screws are sold in a box, and a box says nothing).
 */
const KINDS: { words: RegExp; art: CategoryArt; always?: true }[] = [
  { words: /head-?\s?(set|phone)|intercom|سماع|إنتركم/, art: art('headset', 640, 406) },
  { words: /\bbag|luggage|حقائب|حقيبة|شنط/, art: art('bag', 640, 623) },
  { words: /screw|bolt|مسامير|مسمار|براغي/, art: art('screws', 640, 442), always: true },
  { words: /phone|حوامل|حامل/, art: art('phone-holder', 514, 640) },
  { words: /\bpads?\b|تيل/, art: art('brake-pads', 580, 640) },
  { words: /brake|فرامل|مكابح/, art: art('brakes', 596, 640) },
  { words: /filter|\boils?\b|فلاتر|فلتر|زيت|زيوت/, art: art('oil-filters', 563, 640) },
  { words: /exhaust|engine|شكمان|عادم|موتور|محرك/, art: art('exhaust', 640, 382) },
  { words: /full.?face|فول فيس/, art: art('helmet-road', 640, 619) },
  { words: /helmet|خوذ/, art: art('helmet-cross', 625, 584) },
  { words: /electr|charger|إلكترون|الكترون|كهرب|شاحن|شواحن/, art: art('electronics', 640, 452) },
];
/** For a kind nobody has drawn yet, when none of its products has a photo. */
const PARTS = art('parts', 594, 640);
export const CATEGORY_ART: CategoryArt[] = [...KINDS.map((k) => k.art), PARTS];

type Named = Pick<ShopCategory, 'slug' | 'name' | 'nameAr'>;
const kindOf = (c: Named) => {
  const said = `${c.slug} ${c.name} ${c.nameAr ?? ''}`.toLowerCase();
  return KINDS.find((k) => k.words.test(said));
};

/** `known`: it is a picture of this very kind of thing, not of parts in general. */
export function categoryArt(c: Named): CategoryArt & { always: boolean; known: boolean } {
  const kind = kindOf(c);
  return { ...(kind?.art ?? PARTS), always: kind?.always ?? false, known: Boolean(kind) };
}

/** A name that says itself what kind of thing the category holds ("Y30 Headset" in Headsets). True too when nobody can tell. */
export function saysKind(name: string, c: Named): boolean {
  const kind = kindOf(c);
  return !kind || kind.words.test(name.toLowerCase());
}
