"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, AlertTriangle, Building2, Flag, LifeBuoy, ListChecks, LogOut, ScrollText, Settings2, ShieldAlert, Sparkles, UserCog, Users, Webhook } from "lucide-react";
import { cn } from "@/lib/utils";
import { apiPost } from "@/lib/client/api";
import { Logo } from "@/components/marketing/logo";

const NAV = [
  { href: "/ops", label: "Overview", icon: Activity, exact: true },
  { href: "/ops/organizations", label: "Businesses", icon: Building2 },
  { href: "/ops/users", label: "Users", icon: Users },
  { href: "/ops/jobs", label: "Failed jobs", icon: AlertTriangle },
  { href: "/ops/webhooks", label: "Webhooks", icon: Webhook },
  { href: "/ops/ai-usage", label: "AI usage", icon: Sparkles },
  { href: "/ops/security", label: "Security events", icon: ShieldAlert },
  { href: "/ops/support", label: "Support inbox", icon: LifeBuoy },
  { href: "/ops/audit", label: "Admin audit log", icon: ScrollText },
  { href: "/ops/flags", label: "Feature flags", icon: Flag },
  { href: "/ops/settings", label: "System settings", icon: Settings2 },
  { href: "/ops/team", label: "Admin team", icon: UserCog, ownerOnly: true },
];

export function AdminShell({ admin, children }: { admin: { name: string; email: string; role: string }; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  async function logout() {
    await apiPost("/api/admin/logout");
    router.push("/ops/login");
    router.refresh();
  }
  return (
    <div className="dark flex min-h-screen bg-bg text-fg">
      <aside className="hidden w-[232px] shrink-0 border-r border-border bg-bg-subtle/60 lg:block">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-14 items-center gap-2 px-4"><Logo className="h-6 w-6" /><span className="text-[14px] font-semibold">Platform Ops</span><span className="ml-auto rounded bg-rose/20 px-1.5 text-[10px] font-semibold uppercase text-rose">admin</span></div>
          <nav className="flex-1 space-y-0.5 px-3" aria-label="Admin">
            {NAV.filter((n) => !n.ownerOnly || admin.role === "SUPER_ADMIN").map((n) => {
              const active = n.exact ? pathname === n.href : pathname.startsWith(n.href);
              return <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium", active ? "bg-bg-elevated text-fg shadow-sm" : "text-fg-muted hover:bg-bg-elevated/60 hover:text-fg")}><n.icon className="h-4 w-4" />{n.label}</Link>;
            })}
          </nav>
          <div className="flex items-center gap-2 px-4 py-4 text-[12.5px]"><ListChecks className="h-4 w-4 text-fg-subtle" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{admin.name}</span><span className="block truncate text-fg-subtle">{admin.role.toLowerCase().replace("_", " ")}</span></span><button onClick={logout} aria-label="Sign out" className="rounded-lg p-1.5 text-fg-subtle hover:bg-bg-elevated hover:text-fg"><LogOut className="h-4 w-4" /></button></div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex h-14 items-center gap-3 border-b border-border px-4 lg:hidden"><Logo className="h-6 w-6" /><span className="font-semibold">Platform Ops</span><select className="ml-auto rounded-lg border border-border bg-bg-elevated px-2 py-1 text-[13px]" value={pathname} onChange={(e) => router.push(e.target.value)} aria-label="Navigate">{NAV.filter((n) => !n.ownerOnly || admin.role === "SUPER_ADMIN").map((n) => <option key={n.href} value={n.href}>{n.label}</option>)}</select></header>
        <main className="px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
