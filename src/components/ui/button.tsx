"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline" | "signal" | "ink";
type Size = "sm" | "md" | "lg" | "icon";

/* Buttons are ghost by discipline: transparent fill, one hairline border, white label. Hover
   brightens the border rather than filling the shape — no colour is ever used as a button fill. */
const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] font-medium transition-[background-color,color,border-color] duration-150 ease-out select-none disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

const variants: Record<Variant, string> = {
  primary: "border border-border bg-transparent text-fg-strong hover:border-border-strong",
  secondary: "border border-border bg-transparent text-fg hover:border-border-strong hover:text-fg-strong",
  outline: "border border-border bg-transparent text-fg hover:border-border-strong hover:text-fg-strong",
  ghost: "border border-transparent bg-transparent text-fg-muted hover:bg-bg-subtle hover:text-fg-strong",
  danger: "border border-rose/40 bg-transparent text-rose hover:border-rose",
  signal: "border border-signal/40 bg-transparent text-signal hover:border-signal",
  ink: "border border-border bg-transparent text-fg-strong hover:border-border-strong",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px]",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-[15px]",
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
