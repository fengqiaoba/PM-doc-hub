import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastMessage {
  id: number;
  kind: ToastKind;
  text: string;
}

interface ToastContextValue {
  toast: {
    success: (text: string) => void;
    error: (text: string) => void;
    info: (text: string) => void;
  };
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, text: string) => {
      setItems((prev) => {
        // Deduplicate identical active toasts so concurrent failed requests don't stack duplicates.
        const existing = prev.find((t) => t.kind === kind && t.text === text);
        if (existing) {
          const oldTimer = timersRef.current.get(existing.id);
          if (oldTimer !== undefined) window.clearTimeout(oldTimer);
          const refreshedTimer = window.setTimeout(() => dismiss(existing.id), 3400);
          timersRef.current.set(existing.id, refreshedTimer);
          return prev;
        }

        const id = Date.now() + Math.random();
        const timer = window.setTimeout(() => dismiss(id), 3400);
        timersRef.current.set(id, timer);
        return [...prev.slice(-3), { id, kind, text }];
      });
    },
    [dismiss],
  );

  const contextValue = useMemo<ToastContextValue>(
    () => ({
      toast: {
        success: (text: string) => push('success', text),
        error: (text: string) => push('error', text),
        info: (text: string) => push('info', text),
      },
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex flex-col items-center gap-2 pointer-events-none">
        {items.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-medium shadow-[0_12px_28px_-8px_rgba(28,25,23,0.35)] max-w-md ${
              item.kind === 'error'
                ? 'bg-[#c4320a] text-white'
                : 'bg-[#1c1917] text-[#fafaf9]'
            }`}
          >
            {item.kind === 'success' && <CheckCircle2 className="w-4 h-4 text-[#2dd4bf] shrink-0" />}
            {item.kind === 'error' && <AlertCircle className="w-4 h-4 text-white shrink-0" />}
            {item.kind === 'info' && <Info className="w-4 h-4 text-[#5eead4] shrink-0" />}
            <span className="leading-snug">{item.text}</span>
            <button
              type="button"
              data-no-cooldown
              onClick={() => dismiss(item.id)}
              className="opacity-65 hover:opacity-100 ml-1 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx.toast;
}
