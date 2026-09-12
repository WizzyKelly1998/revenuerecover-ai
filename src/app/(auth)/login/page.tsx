import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSessionFromCookies } from "@/lib/auth/session";
import { LoginForm } from "@/components/auth/forms";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const s = await getSessionFromCookies();
  if (s) redirect("/app");
  return <Suspense><LoginForm /></Suspense>;
}
