'use client';

import { useState } from 'react';
import { hasArabicDigits } from './phone';

/**
 * A field that takes English digits only (owner 2026-12-24). Arabic or Persian
 * digits, typed or pasted, leave the field as it is and `asked` turns on, so
 * the page can say so under the field; it turns off once the value changes.
 */
export function useEnglishDigits() {
  const [asked, setAsked] = useState(false);
  /** What the field holds after `raw` was entered over `previous`; `next` is the field's own rule. */
  const take = (previous: string, raw: string, next: (previous: string, raw: string) => string = (_, r) => r): string => {
    if (hasArabicDigits(raw)) {
      setAsked(true);
      return previous;
    }
    const value = next(previous, raw);
    if (value !== previous) setAsked(false);
    return value;
  };
  return { asked, take };
}
