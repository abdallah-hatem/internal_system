import { createTranslator } from 'next-intl';
import type { SearchWords } from '@/lib/search-text';
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';

/** The words for search engines, as `getTranslations({ locale, namespace: 'search' })` gives them on the server. */
export const searchWords = (locale: 'ar' | 'en'): SearchWords =>
  createTranslator({ locale, messages: locale === 'ar' ? ar : en, namespace: 'search' }) as unknown as SearchWords;
