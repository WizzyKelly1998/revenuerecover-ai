import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { GET as leadsGet, POST as leadsPost } from "@/app/api/v1/leads/route";
import { GET as leadGet, PATCH as leadPatch, DELETE as leadDelete, POST as leadNote } from "@/app/api/v1/leads/[id]/route";
import { GET as convosGet } from "@/app/api/v1/conversations/route";
import { GET as convoGet } from "@/app/api/v1/conversations/[id]/route";
import { POST as convoAction } from "@/app/api/v1/conversations/[id]/[action]/route";
import { GET as apptsGet } from "@/app/api/v1/appointments/route";
import { PATCH as apptPatch } from "@/app/api/v1/appointments/[id]/route";
import { GET as estimateGet, PATCH as estimatePatch } from "@/app/api/v1/estimates/[id]/route";
import { GET as teamGet, POST as teamPost } from "@/app/api/v1/team/route";
import { PATCH as memberPatch, DELETE as memberDelete } from "@/app/api/v1/team/[id]/route";
import { GET as analyticsGet } from "@/app/api/v1/analytics/route";
import { GET as billingRoute } from "@/app/api/v1/billing/[action]/route";
import { GET as integrationsGet } from "@/app/api/v1/integrations/route";
import { PATCH as integrationPatch, DELETE as integrationDelete } from "@/app/api/v1/integrations/[resource]/[id]/route";
import { PATCH as knowledgePatch } from "@/app/api/v1/knowledge/[id]/route";
import { PATCH as automationPatch, DELETE as automationDelete } from "@/app/api/v1/automations/[id]/route";
import { GET as orgGet, PATCH as orgPatch } from "@/app/api/v1/organization/route";
import { GET as auditGet } from "@/app/api/v1/audit/route";
import { createEstimate } from "@/services/estimate.service";
import { createAppointment } from "@/services/appointment.service";
import { createLead } from "@/services/lead.service";
import { findOrCreateConversation } from "@/services/conversation.service";
import { createApiKey } from "@/lib/auth/api-keys";
import { call } from "../helpers/http";
import { addMember, createTenant } from "../helpers/factories";

/**
 * Business B must never see, change, enumerate or delete anything that belongs to Business A.
 * Every tenant-scoped endpoint is exercised with a Business-B session against Business-A ids.
 * The expected answer is 404 (not 403) so existence is not leaked.
 */
describe("tenant isolation", () => {
  it("blocks every cross-tenant read, write, enumerate and delete", async () => {
    const A = await createTenant({ name: "Alpha Plumbing" });
    const B = await createTenant({ name: "Beta Roofing" });
    const db = await getDb();

    // Seed Business A with one of everything.
    const { lead, contact } = await createLead(A.ctx, { phone: "+15125551000", firstName: "Alice", serviceRequested: "Water heater", estimatedValueCents: 90000 });
    const { conversation } = await findOrCreateConversation(db, A.ctx, { contactId: contact.id, leadId: lead.id, phoneNumberId: A.number!.id });
    const appt = await createAppointment(A.ctx, { contactId: contact.id, leadId: lead.id, title: "Install", startsAt: new Date(Date.now() + 86_400_000) });
    const est = await createEstimate(A.ctx, { contactId: contact.id, leadId: lead.id, title: "Heater", amountCents: 90000 });
    const [know] = await db.insert(schema.knowledgeEntries).values({ organizationId: A.org.id, type: "FAQ", title: "Q", content: "A" }).returning();
    const auto = await db.query.automations.findFirst({ where: eq(schema.automations.organizationId, A.org.id) });
    const [hook] = await db.insert(schema.integrations).values({ organizationId: A.org.id, kind: "OUTBOUND_WEBHOOK", name: "Zap", status: "ACTIVE", config: { url: "https://example.com/h", events: ["lead.created"] } }).returning();
    const memberA = await addMember(A.org.id, "EMPLOYEE");

    const s = B.sessionToken;
    const p = (id: string, extra: Record<string, string> = {}) => ({ id, ...extra });

    // Reads
    expect((await call(leadGet, `/api/v1/leads/${lead.id}`, { session: s, params: p(lead.id) })).status).toBe(404);
    expect((await call(convoGet, `/api/v1/conversations/${conversation.id}`, { session: s, params: p(conversation.id) })).status).toBe(404);
    expect((await call(estimateGet, `/api/v1/estimates/${est.id}`, { session: s, params: p(est.id) })).status).toBe(404);

    // Writes
    expect((await call(leadPatch, `/api/v1/leads/${lead.id}`, { session: s, method: "PATCH", body: { status: "WON", recoveredValueCents: 1 }, params: p(lead.id) })).status).toBe(404);
    expect((await call(leadNote, `/api/v1/leads/${lead.id}`, { session: s, body: { note: "hi" }, params: p(lead.id) })).status).toBe(404);
    for (const action of ["messages", "takeover", "resume", "pause", "resolve", "read", "notes", "assign", "escalate"]) {
      const body = action === "messages" ? { body: "hello" } : action === "notes" ? { note: "n" } : action === "assign" ? { userId: null } : action === "resolve" ? { resolved: true } : undefined;
      const r = await call(convoAction, `/api/v1/conversations/${conversation.id}/${action}`, { session: s, method: "POST", body: body ?? {}, params: p(conversation.id, { action }) });
      expect(r.status, `conversation ${action}`).toBe(404);
    }
    expect((await call(apptPatch, `/api/v1/appointments/${appt.id}`, { session: s, method: "PATCH", body: { status: "CANCELLED" }, params: p(appt.id) })).status).toBe(404);
    expect((await call(estimatePatch, `/api/v1/estimates/${est.id}`, { session: s, method: "PATCH", body: { status: "ACCEPTED" }, params: p(est.id) })).status).toBe(404);
    expect((await call(knowledgePatch, `/api/v1/knowledge/${know.id}`, { session: s, method: "PATCH", body: { title: "pwned" }, params: p(know.id) })).status).toBe(404);
    expect((await call(automationPatch, `/api/v1/automations/${auto!.id}`, { session: s, method: "PATCH", body: { enabled: false }, params: p(auto!.id) })).status).toBe(404);
    expect((await call(integrationPatch, `/api/v1/integrations/webhooks/${hook.id}`, { session: s, method: "PATCH", body: { name: "pwned" }, params: p(hook.id, { resource: "webhooks" }) })).status).toBe(404);
    expect((await call(memberPatch, `/api/v1/team/${memberA.user.id}`, { session: s, method: "PATCH", body: { role: "ADMIN" }, params: p(memberA.user.id) })).status).toBe(404);

    // Deletes
    expect((await call(leadDelete, `/api/v1/leads/${lead.id}`, { session: s, method: "DELETE", params: p(lead.id) })).status).toBe(404);
    expect((await call(automationDelete, `/api/v1/automations/${auto!.id}`, { session: s, method: "DELETE", params: p(auto!.id) })).status).toBe(404);
    expect((await call(integrationDelete, `/api/v1/integrations/webhooks/${hook.id}`, { session: s, method: "DELETE", params: p(hook.id, { resource: "webhooks" }) })).status).toBe(404);
    expect((await call(integrationDelete, `/api/v1/integrations/phone-numbers/${A.number!.id}`, { session: s, method: "DELETE", params: p(A.number!.id, { resource: "phone-numbers" }) })).status).toBe(404);
    expect((await call(memberDelete, `/api/v1/team/${memberA.user.id}`, { session: s, method: "DELETE", params: p(memberA.user.id) })).status).toBe(404);

    // Enumeration: B sees only its own (empty) data.
    const leads = await call<{ items: unknown[] }>(leadsGet, "/api/v1/leads", { session: s });
    expect(leads.data.items).toHaveLength(0);
    const convos = await call<{ items: unknown[] }>(convosGet, "/api/v1/conversations", { session: s });
    expect(convos.data.items).toHaveLength(0);
    const appts = await call<{ items: unknown[] }>(apptsGet, "/api/v1/appointments", { session: s });
    expect(appts.data.items).toHaveLength(0);
    const team = await call<{ members: Array<{ userId: string }> }>(teamGet, "/api/v1/team", { session: s });
    expect(team.data.members.map((m) => m.userId)).not.toContain(memberA.user.id);
    const analytics = await call<{ current: { missedCalls: number; newLeads: number } }>(analyticsGet, "/api/v1/analytics?view=dashboard", { session: s });
    expect(analytics.data.current.newLeads).toBe(0);
    const integ = await call<{ phoneNumbers: Array<{ e164: string }>; integrations: unknown[] }>(integrationsGet, "/api/v1/integrations", { session: s });
    expect(integ.data.phoneNumbers.map((n) => n.e164)).not.toContain(A.number!.e164);
    expect(integ.data.integrations).toHaveLength(0);
    const org = await call<{ id: string }>(orgGet, "/api/v1/organization", { session: s });
    expect(org.data.id).toBe(B.org.id);
    const auditB = await call<Array<{ organizationId: string }>>(auditGet, "/api/v1/audit", { session: s });
    expect(auditB.data.every((a) => a.organizationId === B.org.id)).toBe(true);

    // Nothing in A changed.
    const freshLead = await db.query.leads.findFirst({ where: eq(schema.leads.id, lead.id) });
    expect(freshLead?.status).toBe("APPOINTMENT_BOOKED"); // set by A seeding a confirmed appointment; B attempted WON
    expect(freshLead?.deletedAt).toBeNull();
    const freshHook = await db.query.integrations.findFirst({ where: eq(schema.integrations.id, hook.id) });
    expect(freshHook?.name).toBe("Zap");
  });

  it("ignores organizationId smuggled in bodies and queries", async () => {
    const A = await createTenant();
    const B = await createTenant();
    const r = await call<{ lead: { organizationId: string } }>(leadsPost, "/api/v1/leads", { session: B.sessionToken, body: { phone: "+15125551234", organizationId: A.org.id, serviceRequested: "x" } });
    expect(r.status).toBe(200);
    expect(r.data.lead.organizationId).toBe(B.org.id);
    const list = await call<{ items: unknown[] }>(leadsGet, `/api/v1/leads?organizationId=${A.org.id}`, { session: A.sessionToken });
    expect(list.data.items).toHaveLength(0);
  });

  it("scopes API keys to their organization", async () => {
    const A = await createTenant();
    const B = await createTenant();
    await createLead(A.ctx, { phone: "+15125552000", serviceRequested: "A lead" });
    const { plaintext } = await createApiKey({ organizationId: B.org.id, name: "zap", createdByUserId: B.user.id });
    const list = await call<{ items: unknown[] }>(leadsGet, "/api/v1/leads", { apiKey: plaintext });
    expect(list.status).toBe(200);
    expect(list.data.items).toHaveLength(0);
    const bad = await call(leadsGet, "/api/v1/leads", { apiKey: "rr_live_" + "a".repeat(43) });
    expect(bad.status).toBe(401);
    const tooShort = await call(leadsGet, "/api/v1/leads", { apiKey: "rr_live_abc" });
    expect(tooShort.status).toBe(401);
  });

  it("a session whose membership was removed loses access immediately", async () => {
    const A = await createTenant();
    const m = await addMember(A.org.id, "MANAGER");
    expect((await call(leadsGet, "/api/v1/leads", { session: m.sessionToken })).status).toBe(200);
    const removed = await call(memberDelete, `/api/v1/team/${m.user.id}`, { session: A.sessionToken, method: "DELETE", params: { id: m.user.id } });
    expect(removed.status).toBe(200);
    expect((await call(leadsGet, "/api/v1/leads", { session: m.sessionToken })).status).toBe(403);
  });

  it("billing endpoints are per-organization and read-only for non-owners", async () => {
    const A = await createTenant();
    const emp = await addMember(A.org.id, "EMPLOYEE");
    const r = await call(billingRoute, "/api/v1/billing/overview", { session: emp.sessionToken, params: { action: "overview" } });
    expect(r.status).toBe(403);
    const ok = await call<{ subscription: { planCode: string } }>(billingRoute, "/api/v1/billing/overview", { session: A.sessionToken, params: { action: "overview" } });
    expect(ok.status).toBe(200);
    expect(ok.data.subscription.planCode).toBe("BUSINESS");
    void orgPatch;
    void teamPost;
  });
});
