"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { PageHeader } from "../page-header";
import type { Permission } from "@/lib/rbac/permissions";
import { SETTINGS_TABS } from "@/lib/settings-tabs";


export function SettingsLayout({ children, permissions }: { children: React.ReactNode; permissions: Permission[] }) {
  const pathname = usePathname();
  const tabs = SETTINGS_TABS.filter((t) => !t.permission || permissions.includes(t.permission));
  const groups = [...new Set(tabs.map((t) => t.group))];
  return (
    <div className="mx-auto max-w-[1180px]">
      <PageHeader title="Settings" className="mb-4" />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Settings" className="-mx-1 flex gap-1 overflow-x-auto pb-2 lg:mx-0 lg:block lg:space-y-5 lg:overflow-visible lg:pb-0">
          {groups.map((g) => (
            <div key={g} className="flex gap-1 lg:block lg:space-y-0.5">
              <p className="hidden px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-subtle lg:block">{g}</p>
              {tabs.filter((t) => t.group === g).map((t) => {
                const href = t.slug === "automations" ? "/app/automations" : `/app/settings/${t.slug}`;
                const active = pathname === href;
                return (
                  <Link key={t.slug} href={href} aria-current={active ? "page" : undefined} className={cn("block whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13.5px]", active ? "bg-bg-elevated font-medium text-fg shadow-sm" : "text-fg-muted hover:bg-bg-elevated/70 hover:text-fg")}>
                    {t.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">{children}</div>
      </div>
    </div>
  );
}
