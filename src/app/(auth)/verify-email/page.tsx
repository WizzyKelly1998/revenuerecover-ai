import { getSessionFromCookies } from "@/lib/auth/session";
import { VerifyEmail } from "@/components/auth/forms";

export const metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const s = await getSessionFromCookies();
  return <VerifyEmail token={token ?? null} alreadyVerified={Boolean(s?.user.emailVerifiedAt)} />;
}
