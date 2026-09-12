import { redirect } from "next/navigation";
import { getAdminFromCookies } from "@/lib/auth/admin-session";
import { AdminLogin } from "@/components/admin/views";

export const metadata = { title: "Admin sign-in" };

export default async function OpsLoginPage() {
  const admin = await getAdminFromCookies();
  if (admin?.mfaVerified) redirect("/ops");
  return <AdminLogin />;
}
