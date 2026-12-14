import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { motionPresets } from '../motion';
import { cn } from '../utils/cn';

// The toast is ink-coloured, so its focus ring uses the page background colour for >= 3:1 contrast.
const toastFocus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bg';

export type ToastTone = 'neutral' | 'success' | 'error';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** One action only, e.g. { label: 'Undo', onClick }. */
  action?: { label: string; onClick: () => void };
  /** Default 5000ms; errors default to 8000ms. Paused while hovered or focused. */
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastApi {
  show: (opts: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastCtx = createContext<ToastApi | null>(null);

/** Use toasts for the result of an action ("Removed. Undo"), never for explanations or validation. */
export function useToast(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

export interface ToastProviderProps {
  children: ReactNode;
  /** Max visible at once; oldest drops first. */
  max?: number;
  /**
   * Extra bottom offset on mobile so toasts sit above a sticky action bar, e.g. "5rem".
   * Desktop places toasts bottom-right.
   */
  mobileBottomOffset?: string;
}

export function ToastProvider({ children, max = 3, mobileBottomOffset = '5rem' }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (opts: ToastOptions) => {
      const id = nextId.current++;
      setItems((xs) => [...xs, { ...opts, id }].slice(-max));
      return id;
    },
    [max],
  );
  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  const polite = items.filter((t) => t.tone !== 'error');
  const assertive = items.filter((t) => t.tone === 'error');

  const region = 'pointer-events-none fixed inset-x-0 z-toast flex flex-col items-center gap-2 px-4 lg:inset-x-auto lg:right-6 lg:items-end';

  return (
    <ToastCtx.Provider value={api}>
      <MotionConfig reducedMotion="user">
      {children}
      <div role="status" aria-live="polite" className={region} style={{ bottom: `calc(${mobileBottomOffset} + env(safe-area-inset-bottom))` }}>
        <AnimatePresence initial={false}>
          {polite.map((t) => (
            <Toast key={t.id} {...t} onDismiss={() => dismiss(t.id)} />
          ))}
        </AnimatePresence>
      </div>
      <div role="alert" aria-live="assertive" className={region} style={{ bottom: `calc(${mobileBottomOffset} + env(safe-area-inset-bottom))` }}>
        <AnimatePresence initial={false}>
          {assertive.map((t) => (
            <Toast key={t.id} {...t} onDismiss={() => dismiss(t.id)} />
          ))}
        </AnimatePresence>
      </div>
      </MotionConfig>
    </ToastCtx.Provider>
  );
}

export interface ToastProps extends ToastOptions {
  onDismiss: () => void;
}

/** Presentational toast. Normally rendered by ToastProvider; exported for previews and tests. */
export function Toast({ title, description, tone = 'neutral', action, durationMs, onDismiss }: ToastProps) {
  const [paused, setPaused] = useState(false);
  const duration = durationMs ?? (tone === 'error' ? 8000 : 5000);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (paused || duration <= 0) return;
    const t = setTimeout(() => dismissRef.current(), duration);
    return () => clearTimeout(t);
  }, [paused, duration]);

  const Icon = tone === 'error' ? AlertCircle : tone === 'success' ? CheckCircle2 : null;
  const p = motionPresets.toast;

  return (
    <motion.div
      layout
      initial={p.initial}
      animate={p.animate}
      exit={p.exit}
      transition={p.transition}
      className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card bg-ink py-3.5 pl-4 pr-2 text-bg shadow-e4 ring-1 ring-inset ring-on-dusk/10"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {Icon && <Icon aria-hidden className={cn('mt-0.5 h-5 w-5 shrink-0', tone === 'success' ? 'text-sage-300' : 'text-rose-300')} />}
      <div className="min-w-0 flex-1">
        <p className="text-small font-medium">{title}</p>
        {description && <p className="text-small text-on-dusk-muted">{description}</p>}
      </div>
      {action && (
        <button
          type="button"
          onClick={() => {
            action.onClick();
            onDismiss();
          }}
          className={cn('min-h-[36px] rounded-control px-2.5 text-small font-semibold text-gold-on-dusk underline decoration-gold-on-dusk/50 underline-offset-4 hover:decoration-gold-on-dusk', toastFocus)}
        >
          {action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-fast hover:bg-on-dusk/10', toastFocus)}
      >
        <X aria-hidden className="h-4 w-4" />
      </button>
    </motion.div>
  );
}
