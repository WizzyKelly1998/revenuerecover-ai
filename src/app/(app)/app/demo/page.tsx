import { redirect } from "next/navigation";
import { requireAppSession } from "@/lib/auth/page-session";
import { DemoView } from "@/components/app/demo";

export const metadata = { title: "Demo" };

export default async function DemoPage() {
  const s = await requireAppSession();
  if (!s.organization!.isDemo) redirect("/app");
  return <DemoView />;
}
