"use client";

import * as React from "react";
import { useApi } from "@/lib/client/use-api";
import { apiPatch, ApiError } from "@/lib/client/api";
import { Card, CardBody, CardHeader, Field, Input, Select, Switch } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

type Hours = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", { open: string; close: string; closed: boolean }>;
export interface Org { id: string; name: string; industry: string; website: string | null; email: string | null; forwardingPhone: string | null; timezone: string; addressLine1: string | null; city: string | null; state: string | null; postalCode: string | null; serviceArea: { radiusMiles?: number; zipCodes?: string[]; cities?: string[] } | null; businessHours: Hours | null; emergencyAvailable: boolean; dataRetentionDays: number; isDemo: boolean; onboardingStep: number; onboardingCompletedAt: string | null; deletionRequestedAt: string | null }

export const INDUSTRIES = [["HVAC", "HVAC"], ["PLUMBING", "Plumbing"], ["ROOFING", "Roofing"], ["ELECTRICAL", "Electrical"], ["LANDSCAPING", "Landscaping"], ["REMODELING", "Remodeling"], ["OTHER_HOME_SERVICE", "Other home service"]] as const;
export const TIMEZONES = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"];
const DAYS: Array<[keyof Hours, string]> = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
const DEFAULT_HOURS: Hours = { mon: { open: "08:00", close: "17:00", closed: false }, tue: { open: "08:00", close: "17:00", closed: false }, wed: { open: "08:00", close: "17:00", closed: false }, thu: { open: "08:00", close: "17:00", closed: false }, fri: { open: "08:00", close: "17:00", closed: false }, sat: { open: "09:00", close: "13:00", closed: true }, sun: { open: "09:00", close: "13:00", closed: true } };

export function BusinessSettings({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const { data, refetch } = useApi<Org>("/api/v1/organization");
  const [f, setF] = React.useState<Partial<Org> & { hours: Hours; cities: string; zips: string; radius: string }>({ hours: DEFAULT_HOURS, cities: "", zips: "", radius: "" });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (data) setF({ ...data, hours: data.businessHours ?? DEFAULT_HOURS, cities: data.serviceArea?.cities?.join(", ") ?? "", zips: data.serviceArea?.zipCodes?.join(", ") ?? "", radius: data.serviceArea?.radiusMiles ? String(data.serviceArea.radiusMiles) : "" });
  }, [data]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPatch("/api/v1/organization", {
        name: f.name, industry: f.industry, website: f.website || null, email: f.email || null, forwardingPhone: f.forwardingPhone || null, timezone: f.timezone,
        addressLine1: f.addressLine1 || null, city: f.city || null, state: f.state || null, postalCode: f.postalCode || null,
        serviceArea: { radiusMiles: f.radius ? Number(f.radius) : undefined, cities: f.cities ? f.cities.split(",").map((s) => s.trim()).filter(Boolean) : undefined, zipCodes: f.zips ? f.zips.split(",").map((s) => s.trim()).filter(Boolean) : undefined },
        businessHours: f.hours, emergencyAvailable: f.emergencyAvailable,
      });
      toast.success("Business settings saved");
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save", err instanceof ApiError ? Object.values(err.fieldErrors).flat()[0] : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <Card>
        <CardHeader title="Business information" description="The assistant introduces itself with this name and only states facts you enter here." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" htmlFor="b-name"><Input id="b-name" required value={f.name ?? ""} onChange={set("name")} disabled={!canManage} /></Field>
          <Field label="Industry" htmlFor="b-ind"><Select id="b-ind" value={f.industry ?? "HVAC"} onChange={set("industry")} disabled={!canManage}>{INDUSTRIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Website" htmlFor="b-web"><Input id="b-web" type="url" value={f.website ?? ""} onChange={set("website")} placeholder="https://" disabled={!canManage} /></Field>
          <Field label="Business email" htmlFor="b-email"><Input id="b-email" type="email" value={f.email ?? ""} onChange={set("email")} disabled={!canManage} /></Field>
          <Field label="Forward calls to" hint="the phone that should ring" htmlFor="b-fwd"><Input id="b-fwd" type="tel" value={f.forwardingPhone ?? ""} onChange={set("forwardingPhone")} placeholder="(512) 555-0100" disabled={!canManage} /></Field>
          <Field label="Time zone" htmlFor="b-tz"><Select id="b-tz" value={f.timezone ?? "America/New_York"} onChange={set("timezone")} disabled={!canManage}>{TIMEZONES.map((t) => <option key={t} value={t}>{t.replace("America/", "").replace("_", " ")}</option>)}</Select></Field>
          <Field label="Street address" htmlFor="b-addr" className="sm:col-span-2"><Input id="b-addr" value={f.addressLine1 ?? ""} onChange={set("addressLine1")} disabled={!canManage} /></Field>
          <Field label="City" htmlFor="b-city"><Input id="b-city" value={f.city ?? ""} onChange={set("city")} disabled={!canManage} /></Field>
          <div className="grid grid-cols-2 gap-4"><Field label="State" htmlFor="b-state"><Input id="b-state" value={f.state ?? ""} onChange={set("state")} maxLength={2} disabled={!canManage} /></Field><Field label="ZIP" htmlFor="b-zip"><Input id="b-zip" value={f.postalCode ?? ""} onChange={set("postalCode")} disabled={!canManage} /></Field></div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Service area" description="The assistant collects the address and lets your team confirm coverage; it never guesses." />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Radius (miles)" htmlFor="b-radius"><Input id="b-radius" type="number" min={1} max={500} value={f.radius} onChange={set("radius")} disabled={!canManage} /></Field>
          <Field label="Cities" hint="comma separated" htmlFor="b-cities"><Input id="b-cities" value={f.cities} onChange={set("cities")} disabled={!canManage} /></Field>
          <Field label="ZIP codes" hint="comma separated" htmlFor="b-zips"><Input id="b-zips" value={f.zips} onChange={set("zips")} disabled={!canManage} /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Business hours" description="Used for quiet hours, appointment slots and after-hours messaging." action={<div className="flex items-center gap-2 text-[13px]"><span>Emergency service after hours</span><Switch checked={Boolean(f.emergencyAvailable)} onChange={(v) => setF({ ...f, emergencyAvailable: v })} disabled={!canManage} label="Emergency service" /></div>} />
        <CardBody className="space-y-2">
          {DAYS.map(([k, label]) => {
            const h = f.hours[k];
            return (
              <div key={k} className="flex flex-wrap items-center gap-3 text-[13.5px]">
                <span className="w-24 font-medium">{label}</span>
                <Switch checked={!h.closed} onChange={(v) => setF({ ...f, hours: { ...f.hours, [k]: { ...h, closed: !v } } })} disabled={!canManage} label={`${label} open`} />
                <Input type="time" value={h.open} onChange={(e) => setF({ ...f, hours: { ...f.hours, [k]: { ...h, open: e.target.value } } })} className="h-8 w-28 text-[13px]" disabled={h.closed || !canManage} aria-label={`${label} opens`} />
                <span className="text-fg-subtle">to</span>
                <Input type="time" value={h.close} onChange={(e) => setF({ ...f, hours: { ...f.hours, [k]: { ...h, close: e.target.value } } })} className="h-8 w-28 text-[13px]" disabled={h.closed || !canManage} aria-label={`${label} closes`} />
                {h.closed ? <span className="text-fg-subtle">Closed</span> : null}
              </div>
            );
          })}
        </CardBody>
      </Card>
      {canManage ? <Button type="submit" loading={busy}>Save changes</Button> : null}
    </form>
  );
}
