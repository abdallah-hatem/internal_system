'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Icon } from '@/components/ui/icons';
import { useNotice } from '@/lib/notice';

export function NoticeToast() {
  const t = useTranslations();
  const { notice, dismiss } = useNotice();
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(dismiss, 3200);
    return () => clearTimeout(id);
  }, [notice, dismiss]);
  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(16px+var(--tab-space,env(safe-area-inset-bottom)))] z-50 flex justify-center px-4">
      {notice && (
        <div key={notice.id} className={`notice ${notice.tone} toast-in pointer-events-auto max-w-md bg-panel shadow-lg`}>
          <Icon name={notice.tone === 'good' ? 'checkCircle' : 'warning'} />
          <span>{t(notice.key, notice.values)}</span>
        </div>
      )}
    </div>
  );
}
