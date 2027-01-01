"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";

// ---------- Button ----------
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  block?: boolean;
};

export function Button({ variant = "secondary", block, className = "", ...props }: ButtonProps) {
  const base =
    "tap inline-flex items-center justify-center gap-2 rounded-xl px-4 font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none select-none";
  const variants = {
    primary: "bg-marigold text-on-marigold hover:brightness-95",
    secondary: "bg-surface-2 text-fg hover:brightness-95",
    ghost: "text-fg hover:bg-surface-2",
    danger: "bg-danger text-on-danger hover:brightness-95",
  };
  return <button {...props} className={`${base} ${variants[variant]} ${block ? "w-full" : ""} ${className}`} />;
}

// ---------- Field ----------
export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string | null;
  hint?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}) {
  const id = useId();
  const errId = `${id}-err`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[15px] font-medium">
        {label}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": Boolean(error) || undefined })}
      {hint && !error ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass =
  "tap w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-fg placeholder:text-muted focus:border-work";

// ---------- Sheet (modal) ----------
const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Parents pass a new onClose on most renders. Keep the latest one in a ref, so focus
  // is only moved when the sheet opens or closes, not on every re-render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Focus the first field of the form, not the close button.
    const first = panel?.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea") ?? panel?.querySelector<HTMLElement>("button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      // Tab and Shift+Tab stay inside the dialog, so keyboard users never reach the page behind it.
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) return;
      const firstItem = items[0]!;
      const lastItem = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === firstItem || !panel.contains(active))) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && (active === lastItem || !panel.contains(active))) {
        e.preventDefault();
        firstItem.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-sheet flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-surface shadow-xl md:max-w-lg md:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-5">
          <h2 id={titleId} className="font-display text-xl font-semibold">
            {title}
          </h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close" className="px-3">
            ✕
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex flex-col gap-2 border-t border-line px-5 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

// ---------- Undo toast ----------
type UndoItem = { id: number; message: string; undo?: () => void | Promise<void> };
type UndoApi = { notify: (message: string, undo?: () => void | Promise<void>) => void; feedback: (message: string) => void };

const UndoContext = createContext<UndoApi | null>(null);

export function UndoProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<UndoItem[]>([]);
  const counter = useRef(0);

  const remove = useCallback((id: number) => setItems((list) => list.filter((i) => i.id !== id)), []);

  const notify = useCallback(
    (message: string, undo?: () => void | Promise<void>) => {
      counter.current += 1;
      const id = counter.current;
      setItems((list) => [...list.slice(-2), { id, message, undo }]);
      window.setTimeout(() => remove(id), 5000);
    },
    [remove],
  );

  const feedback = useCallback(
    (message: string) => {
      counter.current += 1;
      const id = counter.current;
      setItems((list) => [...list.slice(-2), { id, message }]);
      window.setTimeout(() => remove(id), 3000);
    },
    [remove],
  );

  return (
    <UndoContext.Provider value={{ notify, feedback }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} role="status" className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl bg-fg px-4 py-3 text-bg shadow-lg">
            <span className="text-[15px]">{item.message}</span>
            {item.undo ? (
              <button
                className="tap rounded-lg px-2 font-semibold text-marigold underline"
                onClick={async () => {
                  remove(item.id);
                  await item.undo?.();
                }}
              >
                Undo
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </UndoContext.Provider>
  );
}

export function useUndo(): UndoApi {
  const ctx = useContext(UndoContext);
  if (!ctx) throw new Error("useUndo must be used inside UndoProvider");
  return ctx;
}

// ---------- State blocks ----------
export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 py-10 text-muted">
      <span className="inline-block h-4 w-4 animate-pulse rounded-full bg-marigold" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorBlock({ title, fix, onRetry }: { title: string; fix: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-danger/40 bg-surface p-5">
      <p className="font-semibold text-danger">{title}</p>
      <p className="mt-1 text-[15px]">{fix}</p>
      {onRetry ? (
        <Button className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function EmptyBlock({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface p-6 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      <p className="mt-1 text-[15px] text-muted">{text}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

// ---------- Progress ----------
/** A bar for progress through a book, course or skill. Shows nothing when there is no total to measure against. */
export function ProgressBar({ percent, label }: { percent: number | null; label: string }) {
  if (percent === null) return null;
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${value}%`} className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
      <div className="h-full rounded-full bg-marigold transition-[width] duration-200" style={{ width: `${value}%` }} />
    </div>
  );
}
