"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BarChart3, Bell, Building2, CalendarDays, ChevronsUpDown, FileText, LayoutDashboard, LogOut, Menu, MessageSquare, PhoneMissed, Settings, Sparkles, Users, Workflow, X, Zap } from "lucide-react";
import { cn, setDisplayTimezone, timeAgo } from "@/lib/utils";
import { apiPost } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import type { AppSession } from "@/lib/auth/page-session";
import { Logo } from "@/components/marketing/logo";
import { Badge } from "@/components/ui/primitives";

const NAV = [
  { href: "/app", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/app/conversations", label: "Conversations", icon: MessageSquare, badge: "needsHuman" as const },
  { href: "/app/leads", label: "Leads", icon: Users },
  { href: "/app/calls", label: "Calls", icon: PhoneMissed },
  { href: "/app/appointments", label: "Appointments", icon: CalendarDays },
  { href: "/app/estimates", label: "Estimates", icon: FileText },
  { href: "/app/automations", label: "Automations", icon: Workflow },
  { href: "/app/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/app/settings", label: "Settings", icon: Settings },
];

const MOBILE_NAV = [
  { href: "/app", label: "Home", icon: LayoutDashboard, exact: true },
  { href: "/app/conversations", label: "Inbox", icon: MessageSquare },
  { href: "/app/leads", label: "Leads", icon: Users },
  { href: "/app/appointments", label: "Calendar", icon: CalendarDays },
  { href: "/app/settings", label: "More", icon: Menu },
];

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export function AppShell({ session, children }: { session: AppSession; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [orgOpen, setOrgOpen] = React.useState(false);
  const notifications = useApi<{ items: Notification[]; unread: number }>("/api/v1/notifications?limit=20", { pollMs: 30_000 });
  const inbox = useApi<{ total: number }>("/api/v1/conversations?filter=needs_human&pageSize=1", { pollMs: 30_000 });
  const org = session.organization!;
  // Set synchronously so the first client render of child pages already formats in the business timezone.
  setDisplayTimezone(org.timezone);
  React.useEffect(() => {
    setDisplayTimezone(org.timezone);
  }, [org.timezone]);

  React.useEffect(() => {
    setDrawer(false);
    setNotifOpen(false);
    setOrgOpen(false);
  }, [pathname]);

  const isActive = (href: string, exact?: boolean) => (exact ? pathname === href : pathname === href || pathname.startsWith(href + "/"));

  async function switchOrg(id: string) {
    await apiPost("/api/auth/switch-organization", { organizationId: id });
    router.push("/app");
    router.refresh();
  }
  async function logout() {
    await apiPost("/api/auth/logout");
    router.push("/login");
    router.refresh();
  }
  async function markAllRead() {
    await apiPost("/api/v1/notifications", {});
    notifications.refetch();
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <Link href="/app" className="flex items-center gap-2" aria-label="RevenueRecover AI home">
          <Logo className="h-6 w-6" />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">RevenueRecover</span>
        </Link>
        <button className="rounded-lg p-1.5 text-fg-subtle hover:bg-bg-subtle lg:hidden" onClick={() => setDrawer(false)} aria-label="Close menu">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-3">
        <button type="button" onClick={() => setOrgOpen((v) => !v)} aria-expanded={orgOpen} className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-bg-elevated px-3 py-2 text-left shadow-sm hover:border-border-strong">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-fg text-[11px] font-semibold text-bg-elevated">{org.name.slice(0, 2).toUpperCase()}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{org.name}</span>
            <span className="block text-[11px] text-fg-subtle">{org.isDemo ? "Demo workspace" : session.role?.toLowerCase()}</span>
          </span>
          <ChevronsUpDown className="h-4 w-4 text-fg-subtle" />
        </button>
        {orgOpen ? (
          <div className="mt-1 rounded-xl border border-border bg-bg-elevated p-1 shadow-md">
            {session.organizations.map((o) => (
              <button key={o.id} onClick={() => switchOrg(o.id)} className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-bg-subtle", o.id === org.id && "bg-bg-subtle font-medium")}>
                <Building2 className="h-3.5 w-3.5 text-fg-subtle" />
                <span className="truncate">{o.name}</span>
                {o.isDemo ? <Badge tone="violet" className="ml-auto">Demo</Badge> : null}
              </button>
            ))}
            <Link href="/app/create-business" className="mt-1 block rounded-lg px-2.5 py-2 text-[13px] text-fg-muted hover:bg-bg-subtle">
              + Add a business
            </Link>
          </div>
        ) : null}
      </div>

      <nav className="mt-4 flex-1 space-y-0.5 px-3" aria-label="Main">
        {NAV.map((item) => {
          const active = isActive(item.href, item.exact);
          const count = item.badge === "needsHuman" ? (inbox.data?.total ?? 0) : 0;
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={cn("group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors", active ? "bg-bg-elevated text-fg shadow-sm" : "text-fg-muted hover:bg-bg-elevated/70 hover:text-fg")}>
              <item.icon className={cn("h-4 w-4", active ? "text-signal-strong" : "text-fg-subtle group-hover:text-fg-muted")} />
              <span className="flex-1">{item.label}</span>
              {count > 0 ? <span className="rounded-full bg-amber px-1.5 text-[11px] font-semibold text-white tnum">{count}</span> : null}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-2 px-3 pb-4">
        {!org.onboardingCompleted && !org.isDemo ? (
          <Link href="/app/onboarding" className="block rounded-xl border border-signal/30 bg-signal-soft/60 p-3 text-[13px]">
            <span className="flex items-center gap-1.5 font-semibold text-signal-strong">
              <Sparkles className="h-3.5 w-3.5" /> Finish setup
            </span>
            <span className="mt-0.5 block text-fg-muted">Step {Math.min(org.onboardingStep + 1, 11)} of 11 — go live in minutes.</span>
          </Link>
        ) : null}
        {org.isDemo ? (
          <Link href="/app/demo" className="block rounded-xl border border-violet/30 bg-violet-soft/60 p-3 text-[13px]">
            <span className="flex items-center gap-1.5 font-semibold text-violet">
              <Zap className="h-3.5 w-3.5" /> Run a scenario
            </span>
            <span className="mt-0.5 block text-fg-muted">Simulate a missed call and watch the assistant work.</span>
          </Link>
        ) : null}
        <div className="flex items-center gap-2 rounded-xl px-2 py-1.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-bg-inset text-[12px] font-semibold text-fg-muted">{(session.user.firstName[0] ?? "") + (session.user.lastName[0] ?? "")}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">
              {session.user.firstName} {session.user.lastName}
            </span>
            <span className="block truncate text-[11px] text-fg-subtle">{session.user.email}</span>
          </span>
          <button onClick={logout} className="rounded-lg p-1.5 text-fg-subtle hover:bg-bg-subtle hover:text-fg" aria-label="Sign out" title="Sign out">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-bg">
      <aside className="hidden w-[248px] shrink-0 border-r border-border bg-bg-subtle/60 lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>
      {drawer ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-ink/50" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-[280px] bg-bg-subtle shadow-lg animate-fade-up">{sidebar}</div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border glass px-4 sm:px-6">
          <button className="rounded-lg p-1.5 text-fg-muted hover:bg-bg-subtle lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex-1" />
          {org.isDemo ? (
            <Badge tone="violet" dot>
              Demo mode — no real messages are sent
            </Badge>
          ) : null}
          <div className="relative">
            <button onClick={() => setNotifOpen((v) => !v)} aria-label="Notifications" aria-expanded={notifOpen} className="relative rounded-lg p-2 text-fg-muted hover:bg-bg-subtle hover:text-fg">
              <Bell className="h-[18px] w-[18px]" />
              {(notifications.data?.unread ?? 0) > 0 ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber ring-2 ring-bg-elevated" /> : null}
            </button>
            {notifOpen ? (
              <div className="absolute right-0 mt-2 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-bg-elevated shadow-lg animate-fade-up">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <p className="text-sm font-semibold">Notifications</p>
                  <button onClick={markAllRead} className="text-[12px] font-medium text-fg-muted hover:text-fg">
                    Mark all read
                  </button>
                </div>
                <ul className="max-h-[420px] overflow-y-auto scrollbar-thin">
                  {notifications.data?.items.length ? (
                    notifications.data.items.map((n) => (
                      <li key={n.id}>
                        <Link href={n.href ?? "/app"} className={cn("block px-4 py-3 hover:bg-bg-subtle", !n.readAt && "bg-signal-soft/30")}>
                          <p className="text-[13px] font-medium">{n.title}</p>
                          <p className="mt-0.5 line-clamp-2 text-[12.5px] text-fg-muted">{n.body}</p>
                          <p className="mt-1 text-[11px] text-fg-subtle">{timeAgo(n.createdAt)}</p>
                        </Link>
                      </li>
                    ))
                  ) : (
                    <li className="px-4 py-10 text-center text-sm text-fg-muted">You are all caught up.</li>
                  )}
                </ul>
              </div>
            ) : null}
          </div>
        </header>

        <main className="flex-1 px-4 pb-24 pt-5 sm:px-6 lg:px-8 lg:pb-10">{children}</main>

        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t border-border glass lg:hidden" aria-label="Mobile">
          {MOBILE_NAV.map((item) => {
            const active = isActive(item.href, item.exact);
            return (
              <Link key={item.href} href={item.href} className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium", active ? "text-signal-strong" : "text-fg-muted")}>
                <item.icon className="h-5 w-5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
