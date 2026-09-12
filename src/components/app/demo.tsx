"use client";

import * as React from "react";
import Link from "next/link";
import { Play, Sparkles } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiPost, ApiError } from "@/lib/client/api";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "./page-header";

export function DemoView() {
  const toast = useToast();
  const { data } = useApi<Array<{ key: string; label: string; steps: number }>>("/api/v1/demo");
  const [running, setRunning] = React.useState<string | null>(null);
  async function run(key: string) {
    setRunning(key);
    try {
      await apiPost("/api/v1/demo", { scenario: key });
      toast.success("Scenario started", "Watch Conversations and Leads update over the next few seconds.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not start");
    } finally {
      setTimeout(() => setRunning(null), 4000);
    }
  }
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title="Demo scenarios" description="Each scenario plays a realistic customer through the exact code path real Twilio webhooks use — with the simulated provider, so no phone is ever touched." />
      <Card className="mb-4 border-violet/30 bg-violet-soft/30"><CardBody className="flex items-start gap-3 pt-5 text-[13.5px]"><Sparkles className="mt-0.5 h-5 w-5 text-violet" /><p>The background worker must be running (<code className="rounded bg-bg-elevated px-1 font-mono text-[12px]">npm run worker</code>) for scenarios to progress. Results appear in <Link href="/app/conversations" className="font-medium underline">Conversations</Link>, <Link href="/app/leads" className="font-medium underline">Leads</Link> and the <Link href="/app" className="font-medium underline">Overview</Link>.</p></CardBody></Card>
      <div className="grid gap-3 sm:grid-cols-2">
        {data?.map((s) => (
          <Card key={s.key}>
            <CardHeader title={s.label} description={`${s.steps} simulated customer step${s.steps === 1 ? "" : "s"}`} />
            <CardBody><Button onClick={() => run(s.key)} loading={running === s.key} variant="secondary"><Play className="h-4 w-4" /> Run scenario</Button></CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}
