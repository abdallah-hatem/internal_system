import type { ReactNode } from 'react';
import type { IconComponent } from '@/components/ui/icons';

/** A row's plain button: Change password, Connect, How to turn on. */
export const ROW_BUTTON =
  'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-9';

/** What opens under a row, in line with it. */
export const ROW_PANEL = 'px-4 pb-5 sm:px-6';

/** One setting: its icon, its name over a line saying what it changes, and its control at the end. */
export function SettingRow({
  icon: Icon, title, titleId, hint, children,
}: {
  icon: IconComponent;
  title: string;
  titleId?: string;
  hint: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
      <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-40">
        <h2 id={titleId} className="text-sm font-semibold text-foreground">{title}</h2>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
      {children}
    </div>
  );
}
