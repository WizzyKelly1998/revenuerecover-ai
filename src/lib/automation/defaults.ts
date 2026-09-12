import type { AutomationAction, AutomationConditions } from "@/db/schema/automation";

type AutomationSeed = {
  name: string;
  description: string;
  trigger: "MISSED_CALL" | "NEW_LEAD" | "INBOUND_SMS" | "NO_RESPONSE" | "ESTIMATE_SENT" | "ESTIMATE_NOT_ACCEPTED" | "APPOINTMENT_CREATED" | "APPOINTMENT_MISSED";
  conditions: AutomationConditions;
  actions: AutomationAction[];
  enabled: boolean;
};

/**
 * Sensible defaults created for every new organization. Owners can edit or disable each one.
 * Templates use {{firstName}}, {{businessName}}, {{serviceRequested}}, {{estimateTitle}}, {{estimateAmount}}.
 */
export function defaultAutomationsFor(businessName: string): AutomationSeed[] {
  void businessName;
  return [
    {
      name: "Missed call → instant text-back",
      description: "When a call to your business number is not answered, text the caller within seconds and let the assistant take it from there.",
      trigger: "MISSED_CALL",
      conditions: {},
      actions: [
        { type: "SEND_SMS", template: "Hi{{#firstName}} {{firstName}}{{/firstName}}, this is {{businessName}}. Sorry we missed your call! How can we help you today?" },
        { type: "START_AI" },
        { type: "NOTIFY_USER", roles: ["OWNER", "ADMIN", "MANAGER"], message: "Missed call from {{phone}} — text-back sent, assistant is following up." },
        { type: "SCHEDULE_FOLLOWUP", days: [1, 3], template: "Hi{{#firstName}} {{firstName}}{{/firstName}}, just checking in from {{businessName}}. Still need a hand? Reply here and we will get you sorted.", cancelOnReply: true },
      ],
      enabled: true,
    },
    {
      name: "New lead → notify team",
      description: "Alert the team when a lead arrives from a form, the API or a manual entry.",
      trigger: "NEW_LEAD",
      conditions: { leadSources: ["WEB_FORM", "API", "MANUAL", "IMPORT", "REFERRAL", "OTHER"] },
      actions: [{ type: "NOTIFY_USER", roles: ["OWNER", "ADMIN", "MANAGER"], message: "New lead: {{firstName}} {{lastName}} ({{serviceRequested}})." }],
      enabled: true,
    },
    {
      name: "Estimate sent → follow-up sequence",
      description: "Chase unanswered estimates on day 2, 5, 10 and 21. Stops the moment the customer replies or the estimate is accepted or declined.",
      trigger: "ESTIMATE_SENT",
      conditions: {},
      actions: [
        {
          type: "SCHEDULE_FOLLOWUP",
          days: [2, 5, 10, 21],
          template: "Hi{{#firstName}} {{firstName}}{{/firstName}}, following up on the {{estimateTitle}} estimate from {{businessName}} ({{estimateAmount}}). Any questions we can answer? Reply here anytime.",
          cancelOnReply: true,
        },
      ],
      enabled: true,
    },
    {
      name: "Appointment booked → confirm by text",
      description: "Send the customer a confirmation once an appointment is confirmed by your team.",
      trigger: "APPOINTMENT_CREATED",
      conditions: {},
      actions: [{ type: "SEND_SMS", template: "You are booked with {{businessName}} for {{appointmentTime}}. Reply here if anything changes." }],
      enabled: true,
    },
    {
      name: "Appointment missed → re-engage",
      description: "If a customer no-shows, reach out to reschedule.",
      trigger: "APPOINTMENT_MISSED",
      conditions: {},
      actions: [
        { type: "SEND_SMS", template: "Hi{{#firstName}} {{firstName}}{{/firstName}}, we missed you today. Want to pick a new time with {{businessName}}? Reply here and we will sort it out." },
        { type: "NOTIFY_USER", roles: ["OWNER", "ADMIN", "MANAGER"], message: "No-show: {{firstName}} {{lastName}}. Re-engagement text sent." },
      ],
      enabled: true,
    },
  ];
}
