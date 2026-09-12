"use client";

import { useRouter } from "next/navigation";
import { Building2, Plus } from "lucide-react";
import { apiPost } from "@/lib/client/api";
import { Badge, Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/marketing/logo";

export function SwitchOrganization({ organizations }: { organizations: Array<{ id: string; name: string; role: string; isDemo: boolean }> }) {
  const router = useRouter();
  async function pick(id: string) {
    await apiPost("/api/auth/switch-organization", { organizationId: id });
    router.push("/app");
    router.refresh();
  }
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <div className="mb-6 flex items-center gap-2"><Logo /><span className="font-semibold">RevenueRecover</span></div>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Choose a business</h1>
      <div className="mt-5 space-y-2">
        {organizations.map((o) => (
          <Card key={o.id} className="p-0">
            <button onClick={() => pick(o.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-bg-subtle">
              <Building2 className="h-5 w-5 text-fg-subtle" />
              <span className="flex-1"><span className="block font-medium">{o.name}</span><span className="text-[12px] text-fg-muted">{o.role.toLowerCase()}</span></span>
              {o.isDemo ? <Badge tone="violet">Demo</Badge> : null}
            </button>
          </Card>
        ))}
      </div>
      <Button href="/app/create-business" variant="secondary" className="mt-4"><Plus className="h-4 w-4" /> Add a business</Button>
    </div>
  );
}
