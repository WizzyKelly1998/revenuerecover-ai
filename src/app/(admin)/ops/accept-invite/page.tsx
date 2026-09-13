import { AdminAcceptInvite } from "@/components/admin/team";

export const metadata = { title: "Accept admin invitation" };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <AdminAcceptInvite token={token ?? null} />;
}
