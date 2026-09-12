"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn, initials as initialsOf } from "@/lib/utils";

/* ------------------------------------------------------------------ Card */
export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-[var(--radius-lg)] border border-border bg-bg-elevated shadow-sm", className)} {...props}>
      {children}
    </div>
  );
}
export function CardHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pt-5 pb-3", className)}>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h3>
        {description ? <p className="mt-0.5 text-sm text-fg-muted">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("px-5 pb-5", className)}>{children}</div>;
}

/* ------------------------------------------------------------------ Inputs */
export const inputClass =
  "h-10 w-full rounded-[10px] border border-border bg-bg-elevated px-3 text-sm text-fg placeholder:text-fg-subtle shadow-sm transition-colors hover:border-border-strong focus:border-signal focus:outline-none focus:ring-2 focus:ring-signal/25 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-rose aria-invalid:focus:ring-rose/25";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(inputClass, className)} {...props} />;
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  // Callers may pass their own min-h-*; only apply the default when they do not.
  const hasMinH = /min-h-/.test(className ?? "");
  return <textarea ref={ref} className={cn(inputClass, "h-auto py-2 leading-relaxed resize-y", !hasMinH && "min-h-[96px]", className)} {...props} />;
});

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...props }, ref) {
  return (
    <select ref={ref} className={cn(inputClass, "appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%237b8494%22 stroke-width=%222%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22><polyline points=%226 9 12 15 18 9%22/></svg>')] bg-[length:16px_16px] bg-[right_10px_center] bg-no-repeat pr-9", className)} {...props}>
      {children}
    </select>
  );
});

export function Label({ className, children, hint, ...props }: React.LabelHTMLAttributes<HTMLLabelElement> & { hint?: React.ReactNode }) {
  return (
    <label className={cn("mb-1.5 block text-[13px] font-medium text-fg", className)} {...props}>
      {children}
      {hint ? <span className="ml-1.5 font-normal text-fg-subtle">{hint}</span> : null}
    </label>
  );
}

export function Field({ label, hint, error, children, htmlFor, className }: { label: React.ReactNode; hint?: React.ReactNode; error?: string | null; children: React.ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor} hint={hint}>
        {label}
      </Label>
      {children}
      {error ? (
        <p role="alert" className="mt-1.5 text-[13px] text-rose">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50", checked ? "bg-signal" : "bg-border-strong")}
    >
      <span className={cn("inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform", checked ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

/* ------------------------------------------------------------------ Badge */
type Tone = "neutral" | "signal" | "amber" | "rose" | "violet" | "blue" | "cyan";
const tones: Record<Tone, string> = {
  neutral: "bg-bg-subtle text-fg-muted border-border",
  signal: "bg-signal-soft text-signal-strong border-signal/20",
  amber: "bg-amber-soft text-amber-700 border-amber/30 dark:text-amber",
  rose: "bg-rose-soft text-rose border-rose/20",
  violet: "bg-violet-soft text-violet border-violet/20",
  blue: "bg-blue-soft text-blue border-blue/20",
  cyan: "bg-cyan/10 text-cyan border-cyan/20",
};
export function Badge({ tone = "neutral", className, children, dot }: { tone?: Tone; className?: string; children: React.ReactNode; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-5 tracking-[0.01em]", tones[tone], className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}

export function statusTone(status: string): Tone {
  switch (status) {
    case "WON":
    case "CONFIRMED":
    case "ACCEPTED":
    case "COMPLETED":
    case "RESOLVED":
    case "ACTIVE":
    case "DELIVERED":
      return "signal";
    case "NEEDS_HUMAN":
    case "PENDING_CONFIRMATION":
    case "PAST_DUE":
    case "URGENT":
    case "HIGH":
      return "amber";
    case "LOST":
    case "DO_NOT_CONTACT":
    case "DECLINED":
    case "CANCELLED":
    case "NO_SHOW":
    case "FAILED":
    case "CANCELED":
    case "UNDELIVERED":
    case "DEAD":
      return "rose";
    case "QUALIFIED":
    case "APPOINTMENT_BOOKED":
    case "ESTIMATE_SENT":
    case "SENT":
    case "VIEWED":
      return "blue";
    case "NEW":
    case "TRIALING":
      return "violet";
    case "WAITING_CUSTOMER":
      return "cyan";
    default:
      return "neutral";
  }
}

/* ------------------------------------------------------------------ Avatar */
export function Avatar({ first, last, size = 32, className, tone }: { first?: string | null; last?: string | null; size?: number; className?: string; tone?: "ai" | "human" | "customer" }) {
  const bg = tone === "ai" ? "bg-gradient-to-br from-signal to-cyan text-white" : tone === "human" ? "bg-fg text-bg-elevated" : "bg-bg-inset text-fg-muted";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold", bg, className)} style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }} aria-hidden>
      {initialsOf(first, last, tone === "ai" ? "AI" : "?")}
    </span>
  );
}

/* ------------------------------------------------------------------ Skeleton / Empty */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function EmptyState({ icon, title, description, action, className }: { icon?: React.ReactNode; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-dashed border-border-strong bg-bg-subtle/40 px-6 py-14 text-center", className)}>
      {icon ? <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-bg-elevated text-fg-muted shadow-sm">{icon}</div> : null}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-sm text-fg-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Dialog */
export function Dialog({ open, onClose, title, description, children, footer, size = "md" }: { open: boolean; onClose: () => void; title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; size?: "sm" | "md" | "lg" }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    el.addEventListener("cancel", onCancel);
    return () => el.removeEventListener("cancel", onCancel);
  }, [onClose]);
  const width = size === "sm" ? "max-w-md" : size === "lg" ? "max-w-3xl" : "max-w-xl";
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={cn("m-auto w-[calc(100%-2rem)] rounded-2xl border border-border bg-bg-elevated p-0 text-fg shadow-lg backdrop:bg-ink/60 backdrop:backdrop-blur-sm open:animate-fade-up", width)}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="flex items-start justify-between gap-4 px-6 pt-6">
        <div>
          <h2 id={titleId} className="text-lg font-semibold tracking-[-0.01em]">
            {title}
          </h2>
          {description ? <p className="mt-1 text-sm text-fg-muted">{description}</p> : null}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-fg-subtle hover:bg-bg-subtle hover:text-fg">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="px-6 py-5">{children}</div>
      {footer ? <div className="flex items-center justify-end gap-2 border-t border-border bg-bg-subtle/50 px-6 py-4 rounded-b-2xl">{footer}</div> : null}
    </dialog>
  );
}

/* ------------------------------------------------------------------ Tabs (link or button) */
export function SegmentedTabs<T extends string>({ value, onChange, options, className, ariaLabel }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: React.ReactNode; count?: number }>; className?: string; ariaLabel?: string }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("inline-flex items-center gap-1 rounded-xl bg-bg-subtle p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors", value === o.value ? "bg-bg-elevated text-fg shadow-sm" : "text-fg-muted hover:text-fg")}
        >
          {o.label}
          {o.count != null ? <span className={cn("rounded-full px-1.5 text-[11px] tnum", value === o.value ? "bg-bg-subtle" : "bg-bg-inset")}>{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Misc */
export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">{children}</kbd>;
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-border", className)} />;
}

export function Stat({ label, value, delta, hint, tone, icon }: { label: string; value: React.ReactNode; delta?: number | null; hint?: string; tone?: "signal" | "amber" | "neutral"; icon?: React.ReactNode }) {
  const up = delta != null && delta > 0;
  const down = delta != null && delta < 0;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-medium text-fg-muted">{label}</p>
        {icon ? <span className={cn("rounded-lg p-1.5", tone === "signal" ? "bg-signal-soft text-signal-strong" : tone === "amber" ? "bg-amber-soft text-amber" : "bg-bg-subtle text-fg-muted")}>{icon}</span> : null}
      </div>
      <p className="mt-2 text-[28px] font-semibold leading-none tracking-[-0.02em] tnum">{value}</p>
      <div className="mt-2 flex items-center gap-2 text-[12px]">
        {delta != null ? (
          <span className={cn("rounded-full px-1.5 py-0.5 font-medium tnum", up ? "bg-signal-soft text-signal-strong" : down ? "bg-rose-soft text-rose" : "bg-bg-subtle text-fg-muted")}>
            {up ? "+" : ""}
            {delta}%
          </span>
        ) : null}
        {hint ? <span className="text-fg-subtle">{hint}</span> : null}
      </div>
    </Card>
  );
}
