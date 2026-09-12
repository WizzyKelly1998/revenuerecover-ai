import { redirect } from "next/navigation";
import { ResetPasswordForm } from "@/components/auth/forms";

export const metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) redirect("/forgot-password");
  return <ResetPasswordForm token={token} />;
}
