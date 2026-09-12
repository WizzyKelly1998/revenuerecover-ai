import { z } from "zod";
import { normalizePhone } from "@/lib/phone";

/** Shared request schemas. Keep them here so the client forms and the API agree. */

export const phoneSchema = z
  .string()
  .trim()
  .min(7)
  .max(20)
  .refine((v) => normalizePhone(v) !== null, "Enter a valid U.S. phone number");

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const uuidSchema = z.string().uuid();
export const pageQuery = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });
export const dateString = z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

// ---- auth --------------------------------------------------------------------------------------
export const signupSchema = z.object({
  email: emailSchema,
  password: z.string().min(10).max(256),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  acceptTerms: z.literal(true, { error: "You must accept the terms" }),
});
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(256) });
export const mfaLoginSchema = z.object({ mfaToken: z.string().min(20), code: z.string().trim().min(6).max(12) });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ token: z.string().min(20), password: z.string().min(10).max(256) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(256) });
export const mfaCodeSchema = z.object({ code: z.string().trim().min(6).max(12) });
export const passwordConfirmSchema = z.object({ password: z.string().min(1) });
export const profileSchema = z.object({ firstName: z.string().trim().min(1).max(60).optional(), lastName: z.string().trim().min(1).max(60).optional(), phone: phoneSchema.nullable().optional() });

// ---- organization ----------------------------------------------------------------------------
export const industrySchema = z.enum(["HVAC", "PLUMBING", "ROOFING", "ELECTRICAL", "LANDSCAPING", "REMODELING", "OTHER_HOME_SERVICE"]);
const hours = z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/), closed: z.boolean() });
export const businessHoursSchema = z.object({ mon: hours, tue: hours, wed: hours, thu: hours, fri: hours, sat: hours, sun: hours });
export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  industry: industrySchema,
  timezone: z.string().max(64).optional(),
  forwardingPhone: phoneSchema.optional(),
  website: z.string().trim().url().max(200).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(40).optional(),
  postalCode: z.string().trim().max(12).optional(),
});
export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  industry: industrySchema.optional(),
  website: z.string().trim().url().max(200).nullable().optional().or(z.literal("")),
  email: emailSchema.nullable().optional(),
  forwardingPhone: phoneSchema.nullable().optional(),
  timezone: z.string().max(64).optional(),
  addressLine1: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  state: z.string().trim().max(40).nullable().optional(),
  postalCode: z.string().trim().max(12).nullable().optional(),
  serviceArea: z.object({ radiusMiles: z.number().min(1).max(500).optional(), zipCodes: z.array(z.string().max(10)).max(200).optional(), cities: z.array(z.string().max(60)).max(100).optional() }).nullable().optional(),
  businessHours: businessHoursSchema.optional(),
  emergencyAvailable: z.boolean().optional(),
  onboardingStep: z.number().int().min(0).max(12).optional(),
  onboardingCompleted: z.boolean().optional(),
  dataRetentionDays: z.number().int().min(30).max(3650).optional(),
});
export const roleSchema = z.enum(["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"]);
export const inviteSchema = z.object({ email: emailSchema, role: roleSchema });
export const memberUpdateSchema = z.object({ role: roleSchema.optional(), notifySms: z.boolean().optional(), notifyEmail: z.boolean().optional(), title: z.string().max(60).nullable().optional() });

// ---- leads -------------------------------------------------------------------------------------
export const leadStatusSchema = z.enum(["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT", "WON", "LOST", "DO_NOT_CONTACT"]);
export const leadPrioritySchema = z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]);
export const leadSourceSchema = z.enum(["MISSED_CALL", "INBOUND_SMS", "WEB_FORM", "MANUAL", "API", "IMPORT", "REFERRAL", "OTHER"]);
export const leadListQuery = pageQuery.extend({
  status: leadStatusSchema.or(z.literal("ACTIVE")).optional(),
  search: z.string().trim().max(100).optional(),
  assignedTo: uuidSchema.optional(),
  source: leadSourceSchema.optional(),
  priority: leadPrioritySchema.optional(),
  sort: z.enum(["newest", "oldest", "value", "followup"]).optional(),
});
export const createLeadSchema = z.object({
  phone: phoneSchema,
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  email: emailSchema.optional(),
  source: leadSourceSchema.optional(),
  serviceRequested: z.string().trim().max(200).optional(),
  problemDescription: z.string().trim().max(2000).optional(),
  location: z.string().trim().max(200).optional(),
  priority: leadPrioritySchema.optional(),
  estimatedValueCents: z.number().int().min(0).max(100_000_000).optional(),
  assignedToUserId: uuidSchema.optional(),
  notes: z.string().trim().max(5000).optional(),
  isEmergency: z.boolean().optional(),
  consentSource: z.string().max(60).optional(),
});
export const updateLeadSchema = z.object({
  status: leadStatusSchema.optional(),
  priority: leadPrioritySchema.optional(),
  serviceRequested: z.string().trim().max(200).nullable().optional(),
  problemDescription: z.string().trim().max(2000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  assignedToUserId: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  estimatedValueCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  recoveredValueCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  nextFollowUpAt: z.coerce.date().nullable().optional(),
  lostReason: z.string().trim().max(300).nullable().optional(),
  isEmergency: z.boolean().optional(),
  details: z.record(z.string().max(40), z.string().max(300)).optional(),
  contact: z
    .object({
      firstName: z.string().trim().max(60).nullable().optional(),
      lastName: z.string().trim().max(60).nullable().optional(),
      email: emailSchema.nullable().optional(),
      addressLine1: z.string().trim().max(120).nullable().optional(),
      city: z.string().trim().max(80).nullable().optional(),
      state: z.string().trim().max(40).nullable().optional(),
      postalCode: z.string().trim().max(12).nullable().optional(),
    })
    .optional(),
});
export const noteSchema = z.object({ note: z.string().trim().min(1).max(5000) });

// ---- conversations ---------------------------------------------------------------------------
export const conversationListQuery = pageQuery.extend({ filter: z.enum(["all", "needs_human", "ai", "human", "unread", "resolved"]).optional(), search: z.string().trim().max(100).optional() });
export const sendMessageSchema = z.object({ body: z.string().trim().min(1).max(1200) });
export const assignSchema = z.object({ userId: uuidSchema.nullable() });
export const resolveSchema = z.object({ resolved: z.boolean().default(true) });

// ---- appointments ----------------------------------------------------------------------------
export const appointmentStatusSchema = z.enum(["PROPOSED", "PENDING_CONFIRMATION", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW", "RESCHEDULED"]);
export const appointmentListQuery = pageQuery.extend({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), status: appointmentStatusSchema.optional(), assignedTo: uuidSchema.optional(), pageSize: z.coerce.number().int().min(1).max(200).default(50) });
export const createAppointmentSchema = z.object({
  contactId: uuidSchema,
  leadId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(1).max(120),
  serviceType: z.string().trim().max(120).optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional(),
  location: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(2000).optional(),
  assignedToUserId: uuidSchema.nullable().optional(),
  status: z.enum(["PENDING_CONFIRMATION", "CONFIRMED"]).optional(),
});
export const updateAppointmentSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  serviceType: z.string().trim().max(120).nullable().optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  assignedToUserId: uuidSchema.nullable().optional(),
  status: appointmentStatusSchema.optional(),
  cancellationReason: z.string().trim().max(300).optional(),
});

// ---- estimates --------------------------------------------------------------------------------
export const estimateStatusSchema = z.enum(["DRAFT", "SENT", "VIEWED", "ACCEPTED", "DECLINED", "EXPIRED"]);
export const createEstimateSchema = z.object({
  contactId: uuidSchema,
  leadId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(3000).optional(),
  amountCents: z.number().int().min(1).max(100_000_000),
  lineItems: z.array(z.object({ description: z.string().trim().min(1).max(200), amountCents: z.number().int().min(0).max(100_000_000) })).max(50).optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  followUpSchedule: z.array(z.number().int().min(0).max(90)).max(8).optional(),
  sendNow: z.boolean().optional(),
  sendSmsSummary: z.boolean().optional(),
});
export const estimateStatusUpdateSchema = z.object({ status: z.enum(["ACCEPTED", "DECLINED", "VIEWED", "EXPIRED"]), reason: z.string().trim().max(300).optional() });

// ---- ai / knowledge / automations ---------------------------------------------------------
export const aiConfigSchema = z.object({
  enabled: z.boolean().optional(),
  agentName: z.string().trim().min(1).max(40).optional(),
  tone: z.enum(["FRIENDLY", "PROFESSIONAL", "DIRECT", "WARM"]).optional(),
  greetingTemplate: z.string().trim().min(5).max(400).optional(),
  pricingGuidance: z.string().trim().max(2000).nullable().optional(),
  prohibitedClaims: z.array(z.string().trim().max(200)).max(50).optional(),
  escalationRules: z.object({ onPricingQuestions: z.boolean(), onEmergency: z.boolean(), onComplaint: z.boolean(), onUnknownQuestion: z.boolean(), keywords: z.array(z.string().trim().max(60)).max(50) }).optional(),
  bookingRules: z.object({ aiCanProposeSlots: z.boolean(), slotDurationMinutes: z.number().int().min(15).max(480), leadTimeHours: z.number().int().min(0).max(168), maxDaysOut: z.number().int().min(1).max(60), requireHumanConfirmation: z.boolean() }).optional(),
  qualificationQuestions: z.array(z.string().trim().min(3).max(200)).min(1).max(10).optional(),
  maxAiTurns: z.number().int().min(1).max(100).optional(),
  quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  respectQuietHours: z.boolean().optional(),
  allowedUrls: z.array(z.string().trim().max(200)).max(10).optional(),
});
export const knowledgeEntrySchema = z.object({
  type: z.enum(["FAQ", "SERVICE", "PRICING", "SERVICE_AREA", "POLICY", "BUSINESS_INFO"]),
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(4000),
  priceMinCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  priceMaxCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  enabled: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
const automationAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("SEND_SMS"), template: z.string().trim().min(1).max(600), delayMinutes: z.number().int().min(0).max(10080).optional() }),
  z.object({ type: z.literal("SEND_EMAIL"), subject: z.string().trim().min(1).max(150), template: z.string().trim().min(1).max(3000), delayMinutes: z.number().int().min(0).max(10080).optional() }),
  z.object({ type: z.literal("NOTIFY_USER"), userId: uuidSchema.optional(), roles: z.array(roleSchema).optional(), message: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal("ASSIGN_LEAD"), userId: uuidSchema }),
  z.object({ type: z.literal("CREATE_TASK"), title: z.string().trim().min(1).max(200), assignToUserId: uuidSchema.optional(), dueInHours: z.number().int().min(1).max(720).optional() }),
  z.object({ type: z.literal("SCHEDULE_FOLLOWUP"), days: z.array(z.number().int().min(0).max(90)).min(1).max(8), template: z.string().trim().min(1).max(600), cancelOnReply: z.boolean() }),
  z.object({ type: z.literal("PAUSE_AI") }),
  z.object({ type: z.literal("START_AI") }),
  z.object({ type: z.literal("ESCALATE"), reason: z.string().trim().min(1).max(300) }),
]);
export const automationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).nullable().optional(),
  trigger: z.enum(["MISSED_CALL", "NEW_LEAD", "INBOUND_SMS", "NO_RESPONSE", "ESTIMATE_SENT", "ESTIMATE_NOT_ACCEPTED", "APPOINTMENT_CREATED", "APPOINTMENT_MISSED"]),
  conditions: z.object({ onlyOutsideBusinessHours: z.boolean().optional(), onlyDuringBusinessHours: z.boolean().optional(), leadSources: z.array(leadSourceSchema).optional(), minEstimateCents: z.number().int().min(0).optional() }).optional(),
  actions: z.array(automationAction).min(1).max(10),
  enabled: z.boolean().optional(),
});

// ---- billing / integrations -----------------------------------------------------------
export const checkoutSchema = z.object({ plan: z.enum(["STARTER", "BUSINESS", "PRO"]), interval: z.enum(["MONTH", "YEAR"]).default("MONTH") });
export const connectNumberSchema = z.object({ e164: phoneSchema, forwardingPhone: phoneSchema, friendlyName: z.string().trim().max(60).optional(), ringTimeoutSeconds: z.number().int().min(5).max(60).optional() });
export const updateNumberSchema = z.object({ forwardingPhone: phoneSchema.optional(), friendlyName: z.string().trim().max(60).nullable().optional(), ringTimeoutSeconds: z.number().int().min(5).max(60).optional(), smsEnabled: z.boolean().optional(), voiceEnabled: z.boolean().optional() });
export const webhookEventSchema = z.enum(["lead.created", "lead.qualified", "lead.status_changed", "conversation.needs_human", "appointment.requested", "appointment.confirmed", "estimate.accepted", "call.missed"]);
export const createWebhookSchema = z.object({ name: z.string().trim().min(2).max(60), url: z.string().trim().url().max(500), events: z.array(webhookEventSchema).min(1) });
export const updateWebhookSchema = z.object({ name: z.string().trim().min(2).max(60).optional(), url: z.string().trim().url().max(500).optional(), events: z.array(webhookEventSchema).min(1).optional(), status: z.enum(["ACTIVE", "DISABLED"]).optional() });
export const apiKeySchema = z.object({ name: z.string().trim().min(2).max(60) });
export const notificationPrefsSchema = z.object({ email: z.boolean(), sms: z.boolean(), inApp: z.boolean() });
export const exportSchema = z.object({ kind: z.enum(["leads", "conversations", "full"]) });
export const contactFormSchema = z.object({ name: z.string().trim().min(2).max(80), email: emailSchema, company: z.string().trim().max(120).optional(), message: z.string().trim().min(10).max(3000), website: z.string().max(0).optional() });
export const rangeQuery = z.object({ range: z.enum(["today", "yesterday", "7d", "30d", "custom"]).default("30d"), from: z.coerce.date().optional(), to: z.coerce.date().optional(), tz: z.coerce.number().int().min(-840).max(840).optional() });
export const aiTestSchema = z.object({ message: z.string().trim().min(1).max(1000), reset: z.boolean().optional() });
