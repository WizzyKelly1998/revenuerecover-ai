"use client";

import * as React from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Kind = "success" | "error" | "info";
interface Toast {
  id: number;
  kind: Kind;
  title: string;
  description?: string;
}

const ToastContext = React.createContext<{ push: (t: Omit<Toast, "id">) => void } | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const push = React.useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), t.kind === "error" ? 7000 : 4200);
  }, []);
  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6">
        {toasts.map((t) => (
          <div key={t.id} role="status" className={cn("pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-bg-elevated p-3.5 shadow-lg animate-fade-up", t.kind === "error" ? "border-rose/30" : t.kind === "success" ? "border-signal/30" : "border-border")}>
            {t.kind === "success" ? <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 text-signal" /> : t.kind === "error" ? <AlertTriangle className="mt-0.5 h-4.5 w-4.5 text-rose" /> : <Info className="mt-0.5 h-4.5 w-4.5 text-blue" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.title}</p>
              {t.description ? <p className="mt-0.5 text-[13px] text-fg-muted">{t.description}</p> : null}
            </div>
            <button aria-label="Dismiss" onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))} className="rounded-md p-1 text-fg-subtle hover:text-fg">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return {
    success: (title: string, description?: string) => ctx.push({ kind: "success", title, description }),
    error: (title: string, description?: string) => ctx.push({ kind: "error", title, description }),
    info: (title: string, description?: string) => ctx.push({ kind: "info", title, description }),
  };
}
