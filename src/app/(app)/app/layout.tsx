import type { Metadata } from "next";
import { requireAppSession } from "@/lib/auth/page-session";
import { AppShell } from "@/components/app/shell";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAppSession({ requireOrg: false });
  if (!session.organization) return <>{children}</>;
  return <AppShell session={session}>{children}</AppShell>;
}
