'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Check, Loader2, PencilLine, type IconComponent } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { SideTabs } from '@/components/ui/tab-bar';

export interface CmsSection<K extends string> {
  key: K;
  title: string;
  hint?: string;
  icon: IconComponent;
  /** It holds an edit that is not saved yet. */
  edited: boolean;
  /** It holds a field that stopped the save. */
  error: boolean;
  content: ReactNode;
}

/** The first of `keys` when the address or the page asks for a section that is not one. */
export const sectionOf = <K extends string>(keys: readonly K[], asked: string | undefined): K =>
  keys.find((k) => k === asked) ?? keys[0];

/** Where a refused save sends the reader: the open section when it is at fault, else the first that is. */
export const sectionAtFault = <K extends string>(keys: readonly K[], open: K, faulty: (key: K) => boolean): K =>
  faulty(open) ? open : (keys.find(faulty) ?? open);

/**
 * Puts the cursor in the first field at fault, once its section is on screen: a
 * field in a hidden section cannot take it. Call the answer after opening the section.
 */
export function useFocusFault() {
  const [asked, setAsked] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asked) body.current?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) [aria-invalid="true"]')?.focus();
  }, [asked]);
  return { body, focusFault: () => setAsked((n) => n + 1) };
}

/**
 * One long Website form as sections, one on screen at a time (owner 2026-12-27,
 * "sections at the side"): a list down the side on a computer, a dropdown on a
 * phone. It is still one form with one Save. Every section stays mounted and is
 * only hidden, so moving between them loses nothing, and one that holds an
 * unsaved edit or a field to fix says so in the list.
 */
export function CmsSections<K extends string>({
  label,
  sections,
  open,
  onOpen,
  body,
  footer,
}: {
  /** What the list is, for a screen reader and over the phone's dropdown. */
  label: string;
  sections: CmsSection<K>[];
  open: K;
  onOpen: (key: K) => void;
  body: ReturnType<typeof useFocusFault>['body'];
  footer: ReactNode;
}) {
  const t = useTranslations('website.sections');
  const pickerId = useId();
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
      <div className="hidden lg:sticky lg:top-0 lg:block lg:w-60 lg:shrink-0">
        <SideTabs
          label={label}
          value={open}
          onChange={onOpen}
          tabs={sections.map((s) => ({
            key: s.key,
            label: s.title,
            icon: s.icon,
            mark: s.error
              ? { icon: AlertTriangle, label: t('fix'), className: 'text-destructive' }
              : s.edited
                ? { icon: PencilLine, label: t('edited'), className: 'text-warning' }
                : undefined,
          }))}
        />
      </div>
      <div data-testid="section-picker" className="lg:hidden">
        <label htmlFor={pickerId} className="sr-only">{label}</label>
        <Select
          id={pickerId}
          kind="type"
          title={label}
          placeholder={label}
          searchable={false}
          value={open}
          onChange={(key) => onOpen(key as K)}
          options={sections.map((s) => ({
            value: s.key,
            label: s.title,
            icon: s.icon,
            ...(s.error
              ? { end: t('fix'), endTone: 'loss' as const }
              : s.edited
                ? { end: t('edited'), endTone: 'warning' as const }
                : {}),
          }))}
        />
      </div>

      <div ref={body} className="min-w-0 flex-1 space-y-4">
        {sections.map((s) => (
          <section
            key={s.key}
            role="tabpanel"
            aria-labelledby={`tab-${s.key}`}
            data-testid={`section-${s.key}`}
            hidden={s.key !== open}
            className="space-y-4 rounded-[10px] border border-border bg-card p-4 sm:p-6"
          >
            <div>
              <h2 className="apex-heading text-lg font-bold text-foreground">{s.title}</h2>
              {s.hint && <p className="mt-0.5 text-sm text-muted-foreground">{s.hint}</p>}
            </div>
            {s.content}
          </section>
        ))}
        {footer}
      </div>
    </div>
  );
}

/** Save, for every section at once. Pinned while a long section scrolls: it is never only at the end. */
export function CmsSaveBar({
  refusal,
  refusalTestId,
  edited,
  disabled,
  pending,
  save,
  saving,
  children,
}: {
  refusal: string | null;
  refusalTestId: string;
  edited: boolean;
  disabled: boolean;
  pending: boolean;
  save: string;
  saving: string;
  /** Before Save: "Discard changes". */
  children?: ReactNode;
}) {
  const t = useTranslations('shopSettings');
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-[10px] border border-border bg-card/95 px-3 py-2 sm:px-4 sm:py-3 shadow-lg backdrop-blur max-md:bottom-[calc(5.25rem+var(--phone-bar-inset))]">
      {refusal ? (
        <p role="alert" data-testid={refusalTestId} className="me-auto text-sm font-medium text-destructive">
          {refusal}
        </p>
      ) : (
        edited && <span className="me-auto text-sm text-warning">{t('unsaved')}</span>
      )}
      {children}
      <button
        type="submit"
        disabled={disabled}
        className="main-button inline-flex cursor-pointer items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        {pending ? saving : save}
      </button>
    </div>
  );
}
