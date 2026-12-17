import type { ShopProduct } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';

/**
 * Drawn product art — glowing blueprint wireframes, ported from the Night
 * ride mockup. Used whenever a product has no photo yet. Colours come from
 * the theme (.art classes in night-ride.css), so the same drawing is white
 * on the night dash and ink on the day one.
 */
export type ArtKind = 'q58' | 'y30' | 'y30-side' | 'mic' | 'spk' | 'su8' | 'leg' | 'waist' | 'screws' | 'box';

function ticks(cx: number, cy: number, r1: number, r2: number, n: number, cls: string): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    s += `<line class="${cls}" x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cy + Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cy + Math.sin(a) * r2).toFixed(1)}"/>`;
  }
  return s;
}
/** The drawings' words, in the reader's language. Model codes (Q58 MAX, Y30, SU8) and brands stay as printed on the product. */
interface ArtWords {
  side: string;
  mic: string;
  hard: string;
  pieces: string;
  rtl: boolean;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A word under a drawing, centred on x, in the reader's direction. */
function word(x: number, y: number, text: string, w: ArtWords): string {
  return `<text class="lb${w.rtl ? ' ar' : ''}" x="${x}" y="${y}" text-anchor="middle"${w.rtl ? ' direction="rtl"' : ''}>${esc(text)}</text>`;
}

function speaker(cx: number, cy: number, r: number): string {
  return `<circle class="w fw" cx="${cx}" cy="${cy}" r="${r}"/><circle class="t" cx="${cx}" cy="${cy}" r="${(r * 0.62).toFixed(1)}"/><circle class="t" cx="${cx}" cy="${cy}" r="${(r * 0.25).toFixed(1)}"/>`;
}

const ARTS: Record<ArtKind, (w: ArtWords) => string> = {
  q58: () =>
    '<path class="t d" d="M92 148 L94 182 L136 178 L134 144"/>' +
    '<path class="w fw" d="M58 72 C58 56 68 48 84 47 L138 43 C156 42 164 52 165 68 L169 118 C170 134 160 142 146 143 L86 148 C70 149 61 140 60 126 Z"/>' +
    '<path class="t" d="M66 76 C66 63 74 56 86 55 L136 51 C150 50 156 58 157 70 L160 116 C161 128 154 134 144 135 L88 139 C76 140 69 133 68 122 Z"/>' +
    '<circle class="r" cx="113" cy="96" r="35" stroke-dasharray="150 70" transform="rotate(-205 113 96)"/>' +
    '<circle class="w" cx="113" cy="96" r="29"/><circle class="t" cx="113" cy="96" r="20"/>' +
    ticks(113, 96, 22, 27, 30, 't') +
    '<circle class="rf" cx="113" cy="96" r="4"/>' +
    '<rect class="w" x="72" y="60" width="16" height="7" rx="3.5"/><rect class="w" x="140" y="127" width="16" height="7" rx="3.5"/>' +
    '<path class="w" d="M150 46 L170 22"/><circle class="rf" cx="171" cy="20" r="3.4"/>' +
    '<path class="w" d="M66 136 C52 152 40 166 26 170"/><ellipse class="w d" cx="18" cy="171" rx="11" ry="8"/>' +
    '<path class="t" d="M152 141 C160 150 158 156 160 156"/>' +
    speaker(172, 170, 15) +
    '<text class="lb" x="80" y="132">Q58 MAX</text>',
  y30: () =>
    '<path class="w fw" d="M50 100 C50 66 76 50 104 50 C136 50 156 70 156 98 C156 128 134 146 104 146 C74 146 50 132 50 100Z"/>' +
    '<path class="t" d="M60 100 C60 72 80 60 104 60 C130 60 146 76 146 98 C146 122 128 136 104 136 C78 136 60 126 60 100Z"/>' +
    '<circle class="r" cx="104" cy="96" r="28" stroke-dasharray="120 56" transform="rotate(150 104 96)"/>' +
    '<circle class="w" cx="104" cy="96" r="22"/><circle class="t" cx="104" cy="96" r="14"/>' +
    '<path class="w" d="M98 96h12M104 90v12"/>' +
    '<circle class="rf" cx="136" cy="70" r="3"/>' +
    '<path class="w" d="M130 54 L150 34 L156 40 L142 58"/>' +
    '<rect class="w" x="44" y="86" width="7" height="24" rx="3.5"/>' +
    '<path class="w" d="M60 126 C48 142 36 156 24 160"/><ellipse class="w d" cx="17" cy="161" rx="10" ry="7.5"/>' +
    '<path class="t" d="M140 134 C150 144 152 150 156 154"/>' +
    speaker(170, 164, 15) +
    '<text class="lb" x="94" y="130">Y30</text>',
  'y30-side': (w) =>
    '<path class="w fw" d="M74 54 C92 46 120 48 132 58 L140 134 C128 146 98 148 80 140 Z"/>' +
    '<path class="t" d="M84 62 L90 134"/><path class="t" d="M124 64 L130 132"/>' +
    '<rect class="r" x="96" y="80" width="18" height="40" rx="9"/>' +
    '<path class="w" d="M120 54 L136 30"/><circle class="rf" cx="137" cy="28" r="3"/>' +
    '<path class="t d" d="M70 150 L140 150"/><path class="t" d="M70 146 v8 M140 146 v8"/>' +
    word(104, 166, w.side, w),
  mic: (w) =>
    '<path class="w" d="M160 40 C140 70 120 96 90 120 C76 131 62 138 50 142"/>' +
    '<path class="t" d="M166 44 C146 74 126 100 96 124"/>' +
    '<ellipse class="w fw d" cx="40" cy="146" rx="22" ry="16"/><ellipse class="t" cx="40" cy="146" rx="12" ry="8"/>' +
    '<rect class="r" x="150" y="28" width="26" height="18" rx="5" transform="rotate(30 163 37)"/>' +
    word(105, 160, w.mic, w),
  spk: () =>
    speaker(66, 96, 34) +
    speaker(140, 112, 34) +
    '<path class="t" d="M66 130 C70 160 120 170 140 146"/><path class="r" d="M84 182 h36"/>' +
    '<text class="lb" x="84" y="196">x2</text>',
  su8: () =>
    '<rect class="w fw" x="70" y="34" width="60" height="116" rx="24"/><rect class="t" x="78" y="44" width="44" height="96" rx="18"/>' +
    '<circle class="r" cx="100" cy="70" r="14"/><circle class="w" cx="100" cy="70" r="8"/>' +
    '<rect class="w" x="90" y="92" width="20" height="36" rx="10"/><path class="t" d="M95 104h10M95 116h10"/>' +
    '<path class="w" d="M118 38 L132 18"/><circle class="rf" cx="133" cy="16" r="3"/>' +
    '<path class="w" d="M78 142 C66 158 50 170 34 172"/><ellipse class="w d" cx="26" cy="173" rx="10" ry="7.5"/>' +
    '<path class="t" d="M128 136 C140 146 146 152 154 156"/>' +
    speaker(168, 164, 14) +
    '<text class="lb" x="90" y="138">SU8</text>',
  leg: () =>
    '<path class="w" d="M82 50 L80 24 L124 22 L124 48"/>' +
    '<path class="w fw" d="M60 50 L140 46 C148 46 152 52 152 60 L148 158 C148 166 142 170 134 170 L74 172 C66 172 60 166 60 158 Z"/>' +
    '<path class="w" d="M60 90 L151 85"/><rect class="r" x="94" y="80" width="22" height="15" rx="3"/>' +
    '<path class="t" stroke-dasharray="11 5" d="M70 110 L142 106M70 124 L142 120M70 138 L141 134M70 152 L140 148"/>' +
    '<path class="t" d="M68 66 L142 62"/>' +
    '<path class="w" d="M60 122 C40 124 30 134 28 146"/><path class="w" d="M150 118 C168 120 176 130 178 140"/>' +
    '<rect class="r" x="170" y="138" width="14" height="10" rx="2"/>' +
    '<text class="lb" x="80" y="186">TACTICAL KNIGHT</text>',
  waist: (w) =>
    '<path class="w" d="M36 100 L10 104"/><path class="w" d="M164 100 L190 104"/><rect class="w" x="176" y="98" width="14" height="12" rx="2"/>' +
    '<path class="w fw" d="M36 98 C36 70 62 58 100 58 C138 58 164 70 164 98 C164 130 138 144 100 144 C62 144 36 130 36 98Z"/>' +
    '<path class="t" d="M50 80 C70 70 130 70 150 80M48 120 C70 132 130 132 152 120"/>' +
    '<path class="r" d="M42 98 C62 86 138 86 158 98"/><rect class="w" x="146" y="88" width="8" height="14" rx="2"/>' +
    word(98, 116, w.hard, w),
  screws: (w) => {
    let s =
      '<path class="t" d="M30 52 L46 34 L186 34 L170 52"/><path class="t" d="M186 34 L186 138 L170 156"/>' +
      '<rect class="w fw" x="30" y="52" width="140" height="104" rx="8"/>';
    for (let c = 1; c < 5; c++) s += `<path class="t" d="M${30 + c * 28} 56 V152"/>`;
    for (let r = 1; r < 4; r++) s += `<path class="t" d="M34 ${52 + r * 26} H166"/>`;
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 5; x++) {
        const cx = 44 + x * 28;
        const cy = 65 + y * 26;
        const red = (x + y) % 3 === 0;
        s += `<circle class="${red ? 'r' : 'w'}" cx="${cx}" cy="${cy}" r="6.5"/><path class="t" d="M${cx - 3} ${cy}h6M${cx} ${cy - 3}v6"/>`;
      }
    return s + word(90, 176, w.pieces, w);
  },
  box: () =>
    '<path class="t" d="M40 62 L100 34 L160 62"/>' +
    '<path class="w fw" d="M40 62 L100 90 L160 62 L160 140 L100 168 L40 140 Z"/>' +
    '<path class="w" d="M100 90 V168"/><path class="r" d="M70 48 L130 76 V104"/>' +
    '<path class="t d" d="M40 140 L100 112 L160 140"/>' +
    '<text class="lb" x="80" y="190">S&amp;F</text>',
};

/** Which drawing fits a product, from its name, code and category. */
export function artKind(p: Pick<ShopProduct, 'name' | 'sku'> & { category?: { slug: string } | null }): ArtKind {
  const s = `${p.name} ${p.sku} ${p.category?.slug ?? ''}`.toLowerCase();
  if (/q58/.test(s)) return 'q58';
  if (/su8/.test(s)) return 'su8';
  if (/y30/.test(s)) return 'y30';
  if (/screw|bolt|مسامير/.test(s)) return 'screws';
  if (/waist|hard/.test(s)) return 'waist';
  if (/leg|thigh|bag/.test(s)) return 'leg';
  if (/headset|intercom|سماعة/.test(s)) return 'y30';
  return 'box';
}

/** The drawn "photos" a product's gallery shows when it has none. */
export function artViews(kind: ArtKind): ArtKind[] {
  if (kind === 'y30' || kind === 'q58' || kind === 'su8') return [kind, 'y30-side', 'mic', 'spk'];
  return [kind];
}

export function ProductArt({ kind, label, className }: { kind: ArtKind; label: string; className?: string }) {
  const t = useTranslations('art');
  const words: ArtWords = { side: t('side'), mic: t('mic'), hard: t('hard'), pieces: t('pieces', { n: 177 }), rtl: useLocale() === 'ar' };
  return (
    <svg
      className={className ? `art ${className}` : 'art'}
      viewBox="0 0 200 200"
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: ARTS[kind](words) }}
    />
  );
}
