"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Logo } from "./logo";

const LINKS = [
  { href: "/features", label: "Features" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/industries", label: "Industries" },
  { href: "/pricing", label: "Pricing" },
  { href: "/security", label: "Security" },
];

export function MarketingNav() {
  const [open, setOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);
  const pathname = usePathname();
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);
  return (
    <header className={cn("fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-300", scrolled || open ? "glass-ink border-b" : "border-b border-transparent")}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 text-ink-fg" aria-label="RevenueRecover AI home">
          <Logo />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">RevenueRecover<span className="text-signal"> AI</span></span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={cn("rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors", pathname === l.href ? "text-white" : "text-ink-fg-muted hover:text-white")}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          <Link href="/login" className="rounded-lg px-3 py-2 text-[13.5px] font-medium text-ink-fg-muted hover:text-white">Sign in</Link>
          <Button href="/signup" variant="ink" size="md">Start Recovering Revenue</Button>
        </div>
        <button className="rounded-lg p-2 text-ink-fg md:hidden" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Toggle menu">{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
      </div>
      {open ? (
        <div className="border-t border-ink-border px-5 pb-5 pt-2 md:hidden">
          {LINKS.map((l) => <Link key={l.href} href={l.href} className="block rounded-lg px-2 py-2.5 text-[15px] font-medium text-ink-fg">{l.label}</Link>)}
          <div className="mt-3 flex flex-col gap-2"><Button href="/signup" variant="ink" size="lg">Start Recovering Revenue</Button><Button href="/login" variant="ghost" className="text-ink-fg-muted hover:text-white hover:bg-white/5">Sign in</Button></div>
        </div>
      ) : null}
    </header>
  );
}

export function MarketingFooter() {
  const cols = [
    { title: "Product", links: [["/features", "Features"], ["/how-it-works", "How it works"], ["/pricing", "Pricing"], ["/security", "Security"], ["/faq", "FAQ"]] },
    { title: "Industries", links: [["/hvac", "HVAC"], ["/plumbing", "Plumbing"], ["/roofing", "Roofing"], ["/electrical", "Electrical"], ["/landscaping", "Landscaping"]] },
    { title: "Company", links: [["/contact", "Contact"], ["/terms", "Terms of service"], ["/privacy", "Privacy policy"], ["/login", "Sign in"]] },
  ];
  return (
    <footer className="border-t border-ink-border bg-ink text-ink-fg">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5"><Logo /><span className="font-semibold">RevenueRecover AI</span></div>
          <p className="mt-3 max-w-xs text-[13.5px] leading-relaxed text-ink-fg-muted">Missed-call recovery, two-way follow-up and estimate chasing for home-service businesses.</p>
          <p className="mt-6 text-[12px] text-ink-fg-muted">© {new Date().getFullYear()} RevenueRecover AI. Message and data rates may apply to your customers. Reply STOP to opt out.</p>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-ink-fg-muted">{c.title}</p>
            <ul className="mt-3 space-y-2">{c.links.map(([href, label]) => <li key={href}><Link href={href} className="text-[14px] text-ink-fg/90 hover:text-white">{label}</Link></li>)}</ul>
          </div>
        ))}
      </div>
    </footer>
  );
}
