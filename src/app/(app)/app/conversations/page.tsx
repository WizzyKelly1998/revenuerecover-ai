import { Suspense } from "react";
import { requireAppSession } from "@/lib/auth/page-session";
import { ConversationsView } from "@/components/app/conversations";

export const metadata = { title: "Conversations" };

export default async function ConversationsPage() {
  const s = await requireAppSession();
  return (
    <Suspense>
      <ConversationsView canTakeover={s.permissions.includes("conversations:takeover")} canWrite={s.permissions.includes("conversations:write")} />
    </Suspense>
  );
}
