"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline" | "signal" | "ink";
type Size = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-medium transition-[background-color,box-shadow,transform,color,border-color] duration-150 ease-out select-none disabled:pointer-events-none disabled:opacity-50 active:translate-y-px focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

const variants: Record<Variant, string> = {
  primary: "bg-fg text-bg-elevated hover:bg-fg/90 shadow-sm",
  secondary: "bg-bg-elevated text-fg border border-border hover:bg-bg-subtle hover:border-border-strong shadow-sm",
  outline: "border border-border-strong text-fg hover:bg-bg-subtle",
  ghost: "text-fg-muted hover:text-fg hover:bg-bg-subtle",
  danger: "bg-rose text-white hover:bg-rose/90 shadow-sm",
  signal: "bg-signal text-white hover:bg-signal-strong shadow-sm shadow-signal/20",
  ink: "bg-white text-ink hover:bg-white/90 shadow-lg shadow-black/30",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px]",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-[15px] rounded-xl",
  icon: "h-9 w-9 p-0",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  href?: string;
  external?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant = "primary", size = "md", loading, href, external, children, disabled, ...props }, ref) {
  const cls = cn(base, variants[variant], sizes[size], className);
  if (href) {
    if (external) {
      return (
        <a href={href} className={cls} target="_blank" rel="noreferrer noopener">
          {children}
        </a>
      );
    }
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button ref={ref} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
});
