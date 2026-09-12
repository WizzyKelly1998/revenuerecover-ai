import { redirect } from "next/navigation";
import { getSessionFromCookies } from "@/lib/auth/session";
import { previewInvitation } from "@/services/organization.service";
import { AcceptInvite } from "@/components/auth/forms";

export const metadata = { title: "You are invited" };

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) redirect("/login");
  const [s, preview] = await Promise.all([getSessionFromCookies(), previewInvitation(token)]);
  return <AcceptInvite token={token} signedIn={Boolean(s)} preview={preview} />;
}
