import { requireAppSession } from "@/lib/auth/page-session";
import { CallsView } from "@/components/app/calls";

export const metadata = { title: "Calls" };

export default async function CallsPage() {
  await requireAppSession();
  return <CallsView />;
}
