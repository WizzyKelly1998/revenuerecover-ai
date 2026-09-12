import { headers } from "next/headers";
import { getAdminFromCookies } from "@/lib/auth/admin-session";
import { AdminShell } from "@/components/admin/shell";

export const metadata = { title: "Platform Ops", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function OpsLayout({ children }: { children: React.ReactNode }) {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
  const admin = await getAdminFromCookies(ip);
  // The login page renders without the shell; everything else requires an MFA-verified admin.
  if (!admin || !admin.mfaVerified) return <>{children}</>;
  return <AdminShell admin={{ name: admin.name, email: admin.email, role: admin.role }}>{children}</AdminShell>;
}
