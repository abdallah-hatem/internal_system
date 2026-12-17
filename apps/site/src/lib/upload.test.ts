import { SHOP_PROOF_MAX_BYTES } from '@sf/shared';
import { describe, expect, it } from 'vitest';
import { checkProofFile } from './upload';

const f = (type: string, size: number, name = 'x') => ({ type, size, name });

describe('payment proof file, checked before sending', () => {
  it('accepts images and PDF up to 5 MB exactly', () => {
    for (const t of ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']) expect(checkProofFile(f(t, 1000))).toBeNull();
    expect(checkProofFile(f('image/png', SHOP_PROOF_MAX_BYTES))).toBeNull();
    expect(checkProofFile(f('', 1000, 'IMG_1.HEIC'))).toBeNull();
  });
  it('refuses other types, one byte over the limit, and an empty file', () => {
    expect(checkProofFile(f('image/gif', 1000))).toBe('PROOF_TYPE');
    expect(checkProofFile(f('text/html', 1000))).toBe('PROOF_TYPE');
    expect(checkProofFile(f('', 1000, 'proof.exe'))).toBe('PROOF_TYPE');
    expect(checkProofFile(f('image/png', SHOP_PROOF_MAX_BYTES + 1))).toBe('PROOF_TOO_LARGE');
    expect(checkProofFile(f('image/png', 0))).toBe('PROOF_EMPTY');
  });
});
