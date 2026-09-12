import { redirect } from "next/navigation";
import { getSessionFromCookies } from "@/lib/auth/session";
import { SignupForm } from "@/components/auth/forms";

export const metadata = { title: "Create your account" };

export default async function SignupPage() {
  const s = await getSessionFromCookies();
  if (s) redirect("/app");
  return <SignupForm />;
}
