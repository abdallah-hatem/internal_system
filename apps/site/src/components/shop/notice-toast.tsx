'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Icon } from '@/components/ui/icons';
import { useNotice } from '@/lib/notice';

const SHOWN_MS = 3200;
/** Long enough to read it, change your mind and reach the button. */
const WITH_ACTION_MS = 6000;

/** Above whichever bar is fixed at the bottom: --bar-space is set where the page has one (mobile.css). */
export function NoticeToast() {
  const t = useTranslations();
  const { notice, dismiss } = useNotice();
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(dismiss, notice.action ? WITH_ACTION_MS : SHOWN_MS);
    return () => clearTimeout(id);
  }, [notice, dismiss]);
  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(12px+var(--tab-space,env(safe-area-inset-bottom))+var(--bar-space,0px))] z-50 flex justify-center px-4">
      {notice && (
        <div key={notice.id} className={`notice ${notice.tone} toast-in pointer-events-auto max-w-md bg-panel shadow-lg`}>
          <Icon name={notice.tone === 'good' ? 'checkCircle' : 'warning'} />
          <span>{t(notice.key, notice.values)}</span>
          {notice.action && (
            <button type="button" className="toast-do" onClick={() => { dismiss(); notice.action!.run(); }}>
              {t(notice.action.key)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
