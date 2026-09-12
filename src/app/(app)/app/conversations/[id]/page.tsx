import { Suspense } from "react";
import { requireAppSession } from "@/lib/auth/page-session";
import { ConversationsView } from "@/components/app/conversations";

export const metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireAppSession();
  return (
    <Suspense>
      <ConversationsView selectedId={id} canTakeover={s.permissions.includes("conversations:takeover")} canWrite={s.permissions.includes("conversations:write")} />
    </Suspense>
  );
}
