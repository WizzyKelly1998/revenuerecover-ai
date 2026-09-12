import type Anthropic from "@anthropic-ai/sdk";
import { and, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { getCalendarProvider } from "@/lib/providers/calendar";
import type { TenantContext } from "@/lib/tenancy/context";
import { logger } from "@/lib/observability/logger";

/**
 * Narrow, tenant-scoped tools exposed to the agent. Every input is validated with zod and every
 * side effect is confined to the current organization, lead and conversation. There is no
 * generic query tool.
 */

export interface ToolContext {
  ctx: TenantContext;
  conversationId: string;
  leadId: string | null;
  contactId: string;
  org: typeof schema.organizations.$inferSelect;
  ai: typeof schema.aiConfigurations.$inferSelect;
  /** Mutable flags the agent loop reads after the turn. */
  outcome: { handoff: { reason: string; urgency: "normal" | "urgent" } | null; notInterested: boolean; appointmentRequested: boolean; qualified: boolean; proposedSlots: string[] };
}

const updateLeadDetails = z.object({
  firstName: z.string().max(60).optional(),
  lastName: z.string().max(60).optional(),
  serviceRequested: z.string().max(200).optional(),
  problemDescription: z.string().max(500).optional(),
  address: z.string().max(200).optional(),
  urgency: z.string().max(60).optional(),
  preferredTime: z.string().max(120).optional(),
  isEmergency: z.boolean().optional(),
  other: z.record(z.string(), z.string().max(200)).optional(),
});

const qualifyLead = z.object({
  qualified: z.boolean(),
  summary: z.string().max(300),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  estimatedValueDollars: z.number().min(0).max(1_000_000).optional(),
});

const requestHandoff = z.object({ reason: z.string().max(300), urgency: z.enum(["normal", "urgent"]).default("normal") });
const requestAppointment = z.object({ startsAtIso: z.string().max(40), note: z.string().max(200).optional() });
const markNotInterested = z.object({ reason: z.string().max(200).optional() });
const lookupKnowledge = z.object({ query: z.string().min(2).max(120) });

export const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: "update_lead_details",
    description: "Record facts the customer shared (name, service needed, address, urgency, preferred time, problem description). Call this whenever you learn something new. Only include fields the customer actually stated.",
    input_schema: {
      type: "object",
      properties: {
        firstName: { type: "string" },
        lastName: { type: "string" },
        serviceRequested: { type: "string", description: "Short label, e.g. 'AC not cooling', 'water heater replacement'" },
        problemDescription: { type: "string" },
        address: { type: "string", description: "Street address and/or ZIP as stated" },
        urgency: { type: "string", description: "e.g. 'today', 'this week', 'no rush'" },
        preferredTime: { type: "string" },
        isEmergency: { type: "boolean" },
        other: { type: "object", additionalProperties: { type: "string" } },
      },
      additionalProperties: false,
    },
  },
  {
    name: "qualify_lead",
    description: "Mark the lead qualified once you know the service needed, the job address and the urgency. Include a one-sentence summary for the team.",
    input_schema: {
      type: "object",
      properties: {
        qualified: { type: "boolean" },
        summary: { type: "string" },
        priority: { type: "string", enum: ["LOW", "NORMAL", "HIGH", "URGENT"] },
        estimatedValueDollars: { type: "number", description: "Only if pricing guidance gives a clear range for this job" },
      },
      required: ["qualified", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_appointment_slots",
    description: "Get 2–3 available appointment windows to offer the customer. Only after the lead is qualified. Returns ISO timestamps with friendly labels. You must tell the customer the team will confirm.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "request_appointment",
    description: "The customer chose one of the proposed windows. Creates an appointment REQUEST for the team to confirm — it is not confirmed yet.",
    input_schema: {
      type: "object",
      properties: { startsAtIso: { type: "string", description: "The ISO timestamp from propose_appointment_slots" }, note: { type: "string" } },
      required: ["startsAtIso"],
      additionalProperties: false,
    },
  },
  {
    name: "request_human_handoff",
    description: "Hand the conversation to a person at the business. Use for emergencies, complaints, pricing you cannot answer, anything outside the knowledge base, or when the customer asks for a human. After calling this, send one short message saying someone will reach out.",
    input_schema: {
      type: "object",
      properties: { reason: { type: "string" }, urgency: { type: "string", enum: ["normal", "urgent"] } },
      required: ["reason"],
      additionalProperties: false,
    },
  },
  {
    name: "mark_not_interested",
    description: "The customer said they do not need service (wrong number, already hired someone, not interested). Ends follow-ups.",
    input_schema: { type: "object", properties: { reason: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "lookup_knowledge",
    description: "Search the business knowledge base (FAQs, services, policies, documents) for a topic before answering a factual question.",
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false },
  },
];

export async function executeTool(name: string, rawInput: unknown, t: ToolContext): Promise<string> {
  const db = await getDb();
  try {
    switch (name) {
      case "update_lead_details": {
        const input = updateLeadDetails.parse(rawInput);
        if (!t.leadId) return "No lead attached to this conversation.";
        const lead = await db.query.leads.findFirst({ where: and(eq(schema.leads.id, t.leadId), eq(schema.leads.organizationId, t.ctx.organizationId)) });
        if (!lead) return "Lead not found.";
        const details: Record<string, string> = { ...lead.details };
        for (const [k, v] of Object.entries({ address: input.address, urgency: input.urgency, preferredTime: input.preferredTime, serviceRequested: input.serviceRequested, ...(input.other ?? {}) })) {
          if (typeof v === "string" && v.trim()) details[k] = v.trim();
        }
        const now = new Date();
        await db
          .update(schema.leads)
          .set({
            details,
            serviceRequested: input.serviceRequested ?? lead.serviceRequested,
            problemDescription: input.problemDescription ?? lead.problemDescription,
            location: input.address ?? lead.location,
            isEmergency: input.isEmergency ?? lead.isEmergency,
            priority: input.isEmergency ? "URGENT" : lead.priority,
            status: lead.status === "NEW" ? "CONTACTED" : lead.status,
            updatedAt: now,
          })
          .where(eq(schema.leads.id, lead.id));
        if (input.firstName || input.lastName) {
          await db
            .update(schema.contacts)
            .set({ firstName: input.firstName ?? undefined, lastName: input.lastName ?? undefined, updatedAt: now })
            .where(and(eq(schema.contacts.id, t.contactId), eq(schema.contacts.organizationId, t.ctx.organizationId)));
        }
        return `Recorded: ${Object.keys(input).filter((k) => k !== "other").join(", ")}.`;
      }
      case "qualify_lead": {
        const input = qualifyLead.parse(rawInput);
        if (!t.leadId) return "No lead attached.";
        const { addActivity } = await import("@/services/lead.service");
        await db
          .update(schema.leads)
          .set({
            status: input.qualified ? "QUALIFIED" : "CONTACTED",
            priority: input.priority ?? undefined,
            estimatedValueCents: input.estimatedValueDollars != null ? Math.round(input.estimatedValueDollars * 100) : undefined,
            updatedAt: new Date(),
          })
          .where(and(eq(schema.leads.id, t.leadId), eq(schema.leads.organizationId, t.ctx.organizationId), inArray(schema.leads.status, ["NEW", "CONTACTED", "QUALIFIED"])));
        await addActivity(db, { ...t.ctx, actorLabel: t.ai.agentName }, t.leadId, "AI_QUALIFIED", `Assistant ${input.qualified ? "qualified" : "updated"} the lead: ${input.summary}`);
        t.outcome.qualified = input.qualified;
        if (input.qualified) {
          const { notifyOrganization } = await import("@/services/notification.service");
          await notifyOrganization(t.ctx.organizationId, { type: "NEW_LEAD", title: "Lead qualified by assistant", body: input.summary, href: `/app/leads/${t.leadId}`, roles: ["OWNER", "ADMIN", "MANAGER"], dedupeKey: `qualified:${t.leadId}` });
        }
        return `Lead marked ${input.qualified ? "QUALIFIED" : "CONTACTED"}.`;
      }
      case "propose_appointment_slots": {
        if (!t.ai.bookingRules.aiCanProposeSlots) return "Proposing slots is disabled for this business. Tell the customer the team will reach out to schedule.";
        const existing = await db.query.appointments.findMany({
          where: and(eq(schema.appointments.organizationId, t.ctx.organizationId), gte(schema.appointments.startsAt, new Date()), inArray(schema.appointments.status, ["CONFIRMED", "PENDING_CONFIRMATION"])),
          columns: { startsAt: true, endsAt: true },
        });
        const slots = getCalendarProvider().proposeSlots({
          organizationId: t.ctx.organizationId,
          from: new Date(),
          days: t.ai.bookingRules.maxDaysOut,
          slotMinutes: t.ai.bookingRules.slotDurationMinutes,
          leadTimeHours: t.ai.bookingRules.leadTimeHours,
          businessHours: t.org.businessHours,
          timeZone: t.org.timezone,
          existing,
        });
        const top = slots.slice(0, 3);
        if (!top.length) return "No open windows in the next few days. Tell the customer the team will reach out with times.";
        const labels = top.map((s) => `${s.startsAt.toISOString()} (${s.startsAt.toLocaleString("en-US", { timeZone: t.org.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})`);
        t.outcome.proposedSlots = top.map((s) => s.startsAt.toISOString());
        if (t.leadId) {
          const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, t.leadId), columns: { details: true } });
          await db.update(schema.leads).set({ details: { ...(lead?.details ?? {}), proposedSlots: t.outcome.proposedSlots.join("|") } }).where(eq(schema.leads.id, t.leadId));
        }
        return `Available slots: ${labels.join(" | ")}. Present the friendly labels; the team must confirm.`;
      }
      case "request_appointment": {
        const input = requestAppointment.parse(rawInput);
        const startsAt = new Date(input.startsAtIso);
        if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now()) return "That time is not valid. Ask the customer to pick one of the proposed windows.";
        const { createAppointment } = await import("@/services/appointment.service");
        const appt = await createAppointment(
          t.ctx,
          {
            contactId: t.contactId,
            leadId: t.leadId,
            title: "Service visit",
            startsAt,
            endsAt: new Date(startsAt.getTime() + t.ai.bookingRules.slotDurationMinutes * 60_000),
            notes: input.note,
            status: t.ai.bookingRules.requireHumanConfirmation ? "PENDING_CONFIRMATION" : "CONFIRMED",
            createdBy: "AI",
          },
        );
        t.outcome.appointmentRequested = true;
        return `Appointment requested (id ${appt.id}) for ${startsAt.toISOString()} — status ${appt.status}. Tell the customer the team will confirm by text.`;
      }
      case "request_human_handoff": {
        const input = requestHandoff.parse(rawInput);
        t.outcome.handoff = { reason: input.reason, urgency: input.urgency };
        return `Handoff requested (${input.urgency}). Send one brief closing message.`;
      }
      case "mark_not_interested": {
        const input = markNotInterested.parse(rawInput);
        t.outcome.notInterested = true;
        if (t.leadId) {
          await db
            .update(schema.leads)
            .set({ status: "LOST", lostAt: new Date(), lostReason: input.reason ?? "Not interested", updatedAt: new Date() })
            .where(and(eq(schema.leads.id, t.leadId), eq(schema.leads.organizationId, t.ctx.organizationId)));
        }
        return "Marked not interested; follow-ups will stop.";
      }
      case "lookup_knowledge": {
        const input = lookupKnowledge.parse(rawInput);
        const terms = input.query.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
        const entries = await db.query.knowledgeEntries.findMany({ where: and(eq(schema.knowledgeEntries.organizationId, t.ctx.organizationId), eq(schema.knowledgeEntries.enabled, true)) });
        const docs = await db.query.knowledgeDocuments.findMany({ where: and(eq(schema.knowledgeDocuments.organizationId, t.ctx.organizationId), eq(schema.knowledgeDocuments.status, "READY")), columns: { filename: true, chunks: true } });
        const score = (text: string) => terms.reduce((n, w) => n + (text.toLowerCase().includes(w) ? 1 : 0), 0);
        const hits = [
          ...entries.map((e) => ({ s: score(`${e.title} ${e.content}`), text: `${e.type}: ${e.title} — ${e.content}` })),
          ...docs.flatMap((d) => d.chunks.map((c) => ({ s: score(c), text: `${d.filename}: ${c.slice(0, 400)}` }))),
        ]
          .filter((h) => h.s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, 4);
        return hits.length ? hits.map((h) => h.text).join("\n") : "Nothing relevant in the knowledge base. Hand off rather than guess.";
      }
      default:
        return `Unknown tool ${name}.`;
    }
  } catch (err) {
    if (err instanceof z.ZodError) return `Invalid input: ${err.issues.map((i) => i.message).join("; ")}`;
    logger.error({ err, tool: name }, "tool execution failed");
    return "The tool failed. Continue without it or hand off.";
  }
}
