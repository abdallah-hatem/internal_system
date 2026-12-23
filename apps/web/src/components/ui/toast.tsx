'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { CheckCircle, XCircle, AlertTriangle, Info, X } from '@/components/ui/icons';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  toasts: Toast[];
  addToast: (type: ToastType, message: string) => void;
  removeToast: (id: string) => void;
}

// ---------------------------------------------------------------------------
// Styling maps
// ---------------------------------------------------------------------------

/** Each kind's colour, on a surface that is dark in both themes. */
const toastConfig: Record<ToastType, { tone: string; Icon: typeof CheckCircle }> = {
  success: { tone: 'text-toast-success', Icon: CheckCircle },
  error: { tone: 'text-toast-error', Icon: XCircle },
  warning: { tone: 'text-toast-warning', Icon: AlertTriangle },
  info: { tone: 'text-toast-info', Icon: Info },
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

const DISMISS_MS = 5_000;

/** Exported for its test: the container must never be wider than the screen. */
export const TOAST_VIEWPORT_CLASS =
  'pointer-events-none fixed inset-x-4 top-[calc(1rem+env(safe-area-inset-top,0px))] z-[100] flex flex-col gap-3 print:hidden sm:inset-x-auto sm:end-4 sm:w-96 sm:max-w-[calc(100vw-2rem)]';

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idCounter = useRef(0);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (type: ToastType, message: string) => {
      const id = `toast-${++idCounter.current}`;
      setToasts((prev) => [...prev, { id, type, message }]);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}

      {/* Toast container. On a phone it spans the screen less 16px each side
          (inset-x-4); `w-full` beside `end-4` made it the full viewport plus
          16px, clipping its start border (UI audit 2026-10-10, #3). From `sm`
          up it is a 24rem column pinned to the inline end. */}
      <div
        data-testid="toast-viewport"
        className={TOAST_VIEWPORT_CLASS}
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Individual toast
// ---------------------------------------------------------------------------

/**
 * "Race stripes" (owner 2026-12-22): the three S&F stripes shoot in first in
 * the kind's colour, the message follows, and a rev strip along the bottom
 * runs down with the time left. The icon stays, so the kind is never said by
 * colour alone.
 */
function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: string) => void;
}) {
  const { tone, Icon } = toastConfig[toast.type];
  const tc = useTranslations('common');

  // The timer belongs to the toast, so it stops when the toast goes away.
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), DISMISS_MS);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  return (
    <div
      role="alert"
      data-kind={toast.type}
      className={`toast-slide-in pointer-events-auto relative flex min-h-16 w-full items-center gap-3 overflow-hidden rounded-md border border-night-line bg-toast pb-5 pe-2 ps-[4.75rem] pt-3 shadow-xl ${tone}`}
    >
      <span aria-hidden="true" className="toast-stripes">
        <i />
        <i />
        <i />
      </span>
      <Icon className="size-5 shrink-0" />
      <p className="min-w-0 flex-1 text-sm font-semibold text-night-text break-words [overflow-wrap:anywhere]">{toast.message}</p>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="-my-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-night-soft transition-colors hover:text-night-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night-text"
        aria-label={tc('close')}
      >
        <X className="size-4" />
      </button>
      <span aria-hidden="true" className="toast-rev" style={{ animationDuration: `${DISMISS_MS}ms` }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

interface UseToastReturn {
  /** The imperative toast function (callable directly: `toast("msg", "error")`) */
  toast: ((message: string, type?: ToastType) => void) & {
    success: (message: string) => void;
    error: (message: string) => void;
    warning: (message: string) => void;
    info: (message: string) => void;
  };
  /** Shorthand methods for backward compat (e.g. `const { error } = useToast()`) */
  success: (message: string) => void;
  error: (message: string) => void;
  warning: (message: string) => void;
  info: (message: string) => void;
  /** Alias for backward compat */
  addToast: (message: string, type?: ToastType) => void;
  /** Raw state */
  toasts: Toast[];
  removeToast: (id: string) => void;
}

export function useToast(): UseToastReturn {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');

  const imperative = Object.assign(
    (message: string, type: ToastType = 'error') => ctx.addToast(type, message),
    {
      success: (message: string) => ctx.addToast('success', message),
      error: (message: string) => ctx.addToast('error', message),
      warning: (message: string) => ctx.addToast('warning', message),
      info: (message: string) => ctx.addToast('info', message),
    },
  );

  return {
    toast: imperative,
    success: (message: string) => ctx.addToast('success', message),
    error: (message: string) => ctx.addToast('error', message),
    warning: (message: string) => ctx.addToast('warning', message),
    info: (message: string) => ctx.addToast('info', message),
    addToast: (message: string, type: ToastType = 'error') =>
      ctx.addToast(type, message),
    toasts: ctx.toasts,
    removeToast: ctx.removeToast,
  };
}

// ---------------------------------------------------------------------------
// Imperative API (works outside React components, e.g. onError callbacks)
// ---------------------------------------------------------------------------

let _addToast: ((type: ToastType, message: string) => void) | null = null;

/** Bridge component – renders inside the provider to wire up the imperative API. */
export function ToastBridge() {
  const ctx = useContext(ToastContext);

  useEffect(() => {
    if (ctx) {
      _addToast = ctx.addToast;
      return () => {
        _addToast = null;
      };
    }
  }, [ctx]);

  return null;
}

/**
 * Imperative toast object – safe to call from any module.
 *
 * @example
 * import { toast } from '@/components/ui/toast';
 *
 * // Inside a React Query onError callback:
 * onError: (err) => {
 *   toast.error(err.message ?? 'Something went wrong');
 * },
 */
export const toast = {
  success: (message: string) => _addToast?.('success', message),
  error: (message: string) => _addToast?.('error', message),
  warning: (message: string) => _addToast?.('warning', message),
  info: (message: string) => _addToast?.('info', message),
};
