import { describe, expect, it } from "vitest";
import { POST as teamPost } from "@/app/api/v1/team/route";
import { PATCH as memberPatch, DELETE as memberDelete } from "@/app/api/v1/team/[id]/route";
import { PATCH as orgPatch, DELETE as orgDelete } from "@/app/api/v1/organization/route";
import { POST as billingPost } from "@/app/api/v1/billing/[action]/route";
import { PATCH as aiPatch, GET as aiGet } from "@/app/api/v1/ai/route";
import { DELETE as leadDelete } from "@/app/api/v1/leads/[id]/route";
import { POST as automationsPost } from "@/app/api/v1/automations/route";
import { POST as integrationsPost } from "@/app/api/v1/integrations/[resource]/route";
import { GET as auditGet } from "@/app/api/v1/audit/route";
import { createLead } from "@/services/lead.service";
import { ROLE_PERMISSIONS, canAssignRole } from "@/lib/rbac/permissions";
import { call } from "../helpers/http";
import { addMember, createTenant } from "../helpers/factories";

describe("role-based authorization", () => {
  it("permission matrix is monotonic: OWNER ⊇ ADMIN ⊇ MANAGER ⊇ EMPLOYEE", () => {
    const has = (r: keyof typeof ROLE_PERMISSIONS, p: string) => ROLE_PERMISSIONS[r].has(p as never);
    for (const p of ROLE_PERMISSIONS.EMPLOYEE) expect(has("MANAGER", p)).toBe(true);
    for (const p of ROLE_PERMISSIONS.MANAGER) expect(has("ADMIN", p)).toBe(true);
    for (const p of ROLE_PERMISSIONS.ADMIN) expect(has("OWNER", p)).toBe(true);
    expect(has("ADMIN", "billing:manage")).toBe(false);
    expect(has("ADMIN", "account:delete")).toBe(false);
    expect(has("MANAGER", "team:manage")).toBe(false);
    expect(has("EMPLOYEE", "leads:delete")).toBe(false);
    expect(canAssignRole("ADMIN", "OWNER")).toBe(false);
    expect(canAssignRole("MANAGER", "EMPLOYEE")).toBe(false);
  });

  it("employees and managers are refused management endpoints server-side", async () => {
    const A = await createTenant();
    const emp = await addMember(A.org.id, "EMPLOYEE");
    const mgr = await addMember(A.org.id, "MANAGER");
    const adm = await addMember(A.org.id, "ADMIN");
    const { lead } = await createLead(A.ctx, { phone: "+15125553000" });

    expect((await call(teamPost, "/api/v1/team", { session: emp.sessionToken, body: { email: "x@example.com", role: "EMPLOYEE" } })).status).toBe(403);
    expect((await call(teamPost, "/api/v1/team", { session: mgr.sessionToken, body: { email: "x@example.com", role: "EMPLOYEE" } })).status).toBe(403);
    expect((await call(orgPatch, "/api/v1/organization", { session: mgr.sessionToken, method: "PATCH", body: { name: "Renamed" } })).status).toBe(403);
    expect((await call(billingPost, "/api/v1/billing/checkout", { session: adm.sessionToken, body: { plan: "PRO", interval: "MONTH" }, params: { action: "checkout" } })).status).toBe(403);
    expect((await call(orgDelete, "/api/v1/organization", { session: adm.sessionToken, method: "DELETE" })).status).toBe(403);
    expect((await call(aiPatch, "/api/v1/ai", { session: emp.sessionToken, method: "PATCH", body: { agentName: "Bob" } })).status).toBe(403);
    expect((await call(aiGet, "/api/v1/ai", { session: emp.sessionToken })).status).toBe(200);
    expect((await call(leadDelete, `/api/v1/leads/${lead.id}`, { session: emp.sessionToken, method: "DELETE", params: { id: lead.id } })).status).toBe(403);
    expect((await call(leadDelete, `/api/v1/leads/${lead.id}`, { session: mgr.sessionToken, method: "DELETE", params: { id: lead.id } })).status).toBe(200);
    expect((await call(automationsPost, "/api/v1/automations", { session: emp.sessionToken, body: { restoreDefaults: true } })).status).toBe(403);
    expect((await call(integrationsPost, "/api/v1/integrations/api-keys", { session: mgr.sessionToken, body: { name: "zap" }, params: { resource: "api-keys" } })).status).toBe(403);
    expect((await call(auditGet, "/api/v1/audit", { session: mgr.sessionToken })).status).toBe(403);
    expect((await call(auditGet, "/api/v1/audit", { session: adm.sessionToken })).status).toBe(200);
  });

  it("prevents privilege escalation: admins cannot mint owners, members cannot promote themselves, last owner is protected", async () => {
    const A = await createTenant();
    const adm = await addMember(A.org.id, "ADMIN");
    const emp = await addMember(A.org.id, "EMPLOYEE");
    // Admin tries to make employee an OWNER
    expect((await call(memberPatch, `/api/v1/team/${emp.user.id}`, { session: adm.sessionToken, method: "PATCH", body: { role: "OWNER" }, params: { id: emp.user.id } })).status).toBe(403);
    // Admin can promote to ADMIN
    expect((await call(memberPatch, `/api/v1/team/${emp.user.id}`, { session: adm.sessionToken, method: "PATCH", body: { role: "ADMIN" }, params: { id: emp.user.id } })).status).toBe(200);
    // Employee tries to self-promote
    const emp2 = await addMember(A.org.id, "EMPLOYEE");
    expect((await call(memberPatch, `/api/v1/team/${emp2.user.id}`, { session: emp2.sessionToken, method: "PATCH", body: { role: "OWNER" }, params: { id: emp2.user.id } })).status).toBe(403);
    // Admin cannot remove or demote the owner
    expect((await call(memberDelete, `/api/v1/team/${A.user.id}`, { session: adm.sessionToken, method: "DELETE", params: { id: A.user.id } })).status).toBe(403);
    expect((await call(memberPatch, `/api/v1/team/${A.user.id}`, { session: adm.sessionToken, method: "PATCH", body: { role: "EMPLOYEE" }, params: { id: A.user.id } })).status).toBe(403);
    // Owner cannot demote themself as the last owner
    expect((await call(memberPatch, `/api/v1/team/${A.user.id}`, { session: A.sessionToken, method: "PATCH", body: { role: "ADMIN" }, params: { id: A.user.id } })).status).toBe(400);
    expect((await call(memberDelete, `/api/v1/team/${A.user.id}`, { session: A.sessionToken, method: "DELETE", params: { id: A.user.id } })).status).toBe(400);
  });
});
