import { SHOP_PROOF_MAX_BYTES, SHOP_PROOF_TYPES } from '@sf/shared';

export type ProofProblem = 'PROOF_TYPE' | 'PROOF_TOO_LARGE' | 'PROOF_EMPTY';

/** Checked in the browser before sending; the API checks the same again (CLAUDE.md §3). */
export function checkProofFile(file: Pick<File, 'type' | 'size' | 'name'>): ProofProblem | null {
  const type = file.type || guessType(file.name);
  if (!(SHOP_PROOF_TYPES as readonly string[]).includes(type)) return 'PROOF_TYPE';
  if (file.size <= 0) return 'PROOF_EMPTY';
  if (file.size > SHOP_PROOF_MAX_BYTES) return 'PROOF_TOO_LARGE';
  return null;
}

/** iPhones sometimes hand over HEIC with no type. */
function guessType(name: string): string {
  return /\.heic$/i.test(name) ? 'image/heic' : '';
}

export const PROOF_ACCEPT = SHOP_PROOF_TYPES.join(',');
export const PROOF_MAX_MB = SHOP_PROOF_MAX_BYTES / (1024 * 1024);
