'use client';

import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Copy } from '@/components/ui/icons';
import { useToast } from '@/components/ui/toast';
import { storeAddress } from '@/lib/paired-store';
import { Block } from './parts';
import type { StatWords } from './words';

const subscribe = () => () => {};

/** How the partners keep their own devices out of the figures, and what the figures never hold. */
export function OwnVisits({ words }: { words: StatWords }) {
  const { t, locale } = words;
  const { addToast } = useToast();
  const store = useSyncExternalStore(subscribe, storeAddress, () => null);
  const link = store && `${store}/${locale}?count=off`;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast(t('own.copied'), 'success');
    } catch {
      addToast(t('own.notCopied'), 'info');
    }
  };
  return (
    <Block id="own-visits" testId="own-visits" title={t('own.title')} hint={link ? t('own.hint') : t('own.noStore')}>
      {link && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <code dir="ltr" className="min-w-0 select-all break-all rounded-lg bg-muted px-3 py-2.5 font-mono text-sm text-foreground">
            {link}
          </code>
          <Button type="button" className="min-h-11 cursor-pointer sm:min-h-9" onClick={() => void copy(link)}>
            <Copy aria-hidden="true" />
            {t('own.copy')}
          </Button>
        </div>
      )}
      <div className="mt-4 border-t border-border pt-4">
        <p className="max-w-prose text-sm text-muted-foreground">{t('privacy')}</p>
      </div>
    </Block>
  );
}
