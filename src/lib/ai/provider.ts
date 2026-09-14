import type Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";
import { logger } from "@/lib/observability/logger";

/**
 * AI provider contract. Uses the Anthropic SDK types for messages/tools so the agent loop is
 * identical for the real and simulated providers.
 */
export interface AIGenerateInput {
  system: string;
  messages: Anthropic.MessageParam[];
  tools: Anthropic.Tool[];
  maxTokens: number;
  /** Extra context only the simulated provider uses to behave sensibly (never sent to a real model). */
  simulation?: SimulationHints;
}

export interface AIGenerateResult {
  content: Anthropic.ContentBlock[];
  stopReason: Anthropic.Message["stop_reason"];
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export interface AIProvider {
  readonly name: "anthropic" | "simulated";
  readonly configured: boolean;
  generate(input: AIGenerateInput): Promise<AIGenerateResult>;
}

export interface SimulationHints {
  lastCustomerMessage: string;
  collected: Record<string, string>;
  qualificationQuestions: string[];
  pricingEntries: Array<{ title: string; content: string; priceMinCents: number | null; priceMaxCents: number | null }>;
  businessName: string;
  agentName: string;
  emergencyAvailable: boolean;
  turn: number;
  toolResultsSoFar: string[];
}

class AnthropicProvider implements AIProvider {
  readonly name = "anthropic" as const;
  private client: Anthropic | null = null;

  get configured() {
    return Boolean(env().ANTHROPIC_API_KEY);
  }

  private async getClient(): Promise<Anthropic> {
    if (this.client) return this.client;
    const { default: AnthropicCtor } = await import("@anthropic-ai/sdk");
    this.client = new AnthropicCtor({ apiKey: env().ANTHROPIC_API_KEY, maxRetries: 2, timeout: 60_000 });
    return this.client;
  }

  async generate(input: AIGenerateInput): Promise<AIGenerateResult> {
    const client = await this.getClient();
    const model = env().ANTHROPIC_MODEL;
    const response = await client.messages.create({
      model,
      max_tokens: input.maxTokens,
      system: [{ type: "text", text: input.system, cache_control: { type: "ephemeral" } }],
      messages: input.messages,
      tools: input.tools,
      // SMS replies are short and well-specified; adaptive thinking at medium effort keeps latency low.
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
    });
    if (response.stop_reason === "refusal") {
      logger.warn({ category: response.stop_details?.category }, "ai refusal");
    }
    return {
      content: response.content,
      stopReason: response.stop_reason,
      model: response.model,
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }
}

// ---------------------------------------------------------------------------------------------
// Simulated provider: deterministic, rule-based, emits the same tool_use blocks a real model
// would, so demo mode and tests exercise the full agent loop without an API key.
// ---------------------------------------------------------------------------------------------

const EMERGENCY = /\b(gas (smell|leak)|smell(s|ing)? gas|flood(ing|ed)?|burst|sparking|sparks|smoke|fire|no heat|no ac|no air|carbon monoxide|electrocut|sewage|backing up)\b/i;
const PRICE = /\b(price|pricing|cost|how much|quote|estimate|rate|charge|fee)\b/i;
const HUMAN = /\b(speak|talk|call) (to|with) (a |an )?(person|human|someone|owner|manager|real)\b|\bcall me\b|\bstop texting\b/i;
const NOT_INTERESTED = /\b(not interested|no thanks|no thank you|wrong number|never mind|nevermind|already (hired|found|fixed)|found someone)\b/i;
const YES = /^\s*(yes|yep|yeah|sure|ok|okay|sounds good|that works|perfect|book it|works for me)\b/i;
const ADDRESS = /\b\d{2,6}\s+[A-Za-z0-9.'\- ]{3,40}\b(st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|way|ct|court|pl|place|cir|circle|hwy|trail|trl)\b\.?/i;
const ZIP = /\b\d{5}\b/;

class SimulatedProvider implements AIProvider {
  readonly name = "simulated" as const;
  readonly configured = true;

  async generate(input: AIGenerateInput): Promise<AIGenerateResult> {
    const h = input.simulation;
    if (!h) return this.text("Thanks for reaching out! Could you tell me a bit about what you need help with?");
    const msg = h.lastCustomerMessage;
    const tools = new Set(input.tools.map((t) => t.name));
    const lastUser = input.messages[input.messages.length - 1];
    const isToolTurn = Array.isArray(lastUser?.content) && lastUser.content.some((b) => typeof b === "object" && b.type === "tool_result");

    // After tool results we finish the turn with a short text.
    if (isToolTurn) {
      const results = h.toolResultsSoFar.join(" ");
      if (/handoff/i.test(results)) return this.text(`Got it — I have flagged this for the ${h.businessName} team and someone will reach out shortly.`);
      const friendly = h.toolResultsSoFar.find((r) => r.startsWith("FRIENDLY_SLOTS="));
      if (friendly !== undefined) {
        const slots = friendly.slice("FRIENDLY_SLOTS=".length).split("|").map((s) => s.trim()).filter(Boolean).slice(0, 3);
        if (slots.length) return this.text(`Great — here are a few times ${h.businessName} could come out: ${slots.join(", ")}. Would any of those work? Once you pick one, the team will confirm it.`);
        return this.text(`Thanks! The team will reach out to confirm a time that works for you.`);
      }
      if (/appointment requested/i.test(results)) return this.text(`Perfect, I have requested that time with the team. They will confirm shortly by text.`);
      if (/marked not interested/i.test(results)) return this.text(`No problem at all — if anything comes up, just text this number. Take care!`);
      return this.text(this.nextQuestion(h) ?? `Thanks, that is everything I need. The ${h.businessName} team will follow up shortly.`);
    }

    if (HUMAN.test(msg)) return this.tool("request_human_handoff", { reason: "Customer asked to speak with a person", urgency: "normal" });
    if (NOT_INTERESTED.test(msg)) return this.tool("mark_not_interested", { reason: msg.slice(0, 120) });
    if (EMERGENCY.test(msg)) {
      const blocks: Anthropic.ContentBlock[] = [];
      if (tools.has("update_lead_details")) blocks.push(this.toolBlock("update_lead_details", { problemDescription: msg.slice(0, 200), isEmergency: true }));
      blocks.push(this.toolBlock("request_human_handoff", { reason: `Possible emergency: ${msg.slice(0, 120)}`, urgency: "urgent" }));
      return { content: blocks, stopReason: "tool_use", model: "simulated", usage: { inputTokens: 300, outputTokens: 60 } };
    }
    if (PRICE.test(msg)) {
      if (h.pricingEntries.length) {
        const p = h.pricingEntries[0];
        const range = p.priceMinCents != null && p.priceMaxCents != null ? ` — typically $${(p.priceMinCents / 100).toFixed(0)}–$${(p.priceMaxCents / 100).toFixed(0)}` : "";
        return this.text(`Good question. ${p.title}${range}. ${p.content} The exact number depends on what we find on site, so the team confirms before any work starts. ${this.nextQuestion(h) ?? ""}`.trim());
      }
      return this.tool("request_human_handoff", { reason: "Customer asked about pricing and no pricing guidance is configured", urgency: "normal" });
    }
    if (h.collected.proposedSlots) {
      // Pick a slot from "yes", "the first one", "the 2nd", "9am", or a weekday name.
      const slots = h.collected.proposedSlots.split("|").map((x) => x.trim()).filter(Boolean);
      let idx = -1;
      const ordinal = msg.match(/\b(first|1st|second|2nd|third|3rd|last)\b/i)?.[1]?.toLowerCase();
      if (ordinal) idx = ordinal === "first" || ordinal === "1st" ? 0 : ordinal === "second" || ordinal === "2nd" ? 1 : ordinal === "last" ? slots.length - 1 : 2;
      const hour = msg.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/i);
      if (idx < 0 && hour) {
        let hh = Number(hour[1]);
        if (hour[2].toLowerCase() === "pm" && hh < 12) hh += 12;
        if (hour[2].toLowerCase() === "am" && hh === 12) hh = 0;
        idx = slots.findIndex((iso) => new Date(iso).getHours() === hh);
      }
      const day = msg.match(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i)?.[1]?.toLowerCase();
      if (idx < 0 && day) {
        const matches = slots.filter((iso) => new Date(iso).toString().slice(0, 3).toLowerCase() === day);
        if (matches.length === 1) idx = slots.indexOf(matches[0]);
        else if (matches.length > 1) return this.text(`Sure — which time works best? Reply with the time, for example "9 AM".`);
      }
      if (idx < 0 && YES.test(msg)) idx = 0;
      if (idx >= 0 && slots[idx]) return this.tool("request_appointment", { startsAtIso: slots[idx], note: `Customer chose proposed slot ${idx + 1}` });
    }

    // Extract details from the message.
    const details: Record<string, unknown> = {};
    const addr = msg.match(ADDRESS)?.[0] ?? (ZIP.test(msg) ? msg.match(ZIP)?.[0] : null);
    if (addr && !h.collected.address) details.address = addr;
    if (!h.collected.serviceRequested && msg.length > 3 && h.turn <= 2) details.serviceRequested = msg.slice(0, 120);
    const URGENCY = /\b(urgent|emergency|asap|right away|now|today|tomorrow|this week|next week|whenever|no rush|not urgent|soon)\b/i;
    const askedUrgency = Boolean(h.collected.serviceRequested && h.collected.address && !h.collected.urgency);
    if (!h.collected.urgency && URGENCY.test(msg)) details.urgency = msg.match(URGENCY)![0];
    // A bare "yes" to "Is this urgent…?" means urgent; a bare "no" means sometime this week.
    else if (askedUrgency && /^\s*(yes|yeah|yep|y)\b/i.test(msg)) details.urgency = "urgent";
    else if (askedUrgency && /^\s*(no|nope|nah)\b/i.test(msg)) details.urgency = "this week";

    const merged = { ...h.collected, ...(details as Record<string, string>) };
    const done = merged.serviceRequested && merged.address && merged.urgency;
    if (Object.keys(details).length) {
      const blocks: Anthropic.ContentBlock[] = [this.toolBlock("update_lead_details", details)];
      if (done) {
        blocks.push(this.toolBlock("qualify_lead", { qualified: true, summary: `${merged.serviceRequested} at ${merged.address} (${merged.urgency})`, priority: /urgent|asap|today/i.test(merged.urgency) ? "HIGH" : "NORMAL" }));
        if (tools.has("propose_appointment_slots")) blocks.push(this.toolBlock("propose_appointment_slots", {}));
      }
      return { content: blocks, stopReason: "tool_use", model: "simulated", usage: { inputTokens: 300, outputTokens: 80 } };
    }
    return this.text(this.nextQuestion({ ...h, collected: merged }) ?? `Thanks! The ${h.businessName} team will follow up shortly.`);
  }

  private nextQuestion(h: SimulationHints): string | null {
    if (!h.collected.serviceRequested) return `Thanks for reaching out to ${h.businessName}! What can we help you with today?`;
    if (!h.collected.address) return `Got it. What is the address for the job?`;
    if (!h.collected.urgency) return `Thanks. Is this urgent, or would sometime this week work?`;
    return null;
  }

  private text(t: string): AIGenerateResult {
    return { content: [{ type: "text", text: t, citations: null }], stopReason: "end_turn", model: "simulated", usage: { inputTokens: 250, outputTokens: Math.ceil(t.length / 4) } };
  }

  private toolBlock(name: string, input: Record<string, unknown>): Anthropic.ToolUseBlock {
    return { type: "tool_use", id: `toolu_sim_${Math.random().toString(36).slice(2, 10)}`, name, input, caller: null } as unknown as Anthropic.ToolUseBlock;
  }

  private tool(name: string, input: Record<string, unknown>): AIGenerateResult {
    return { content: [this.toolBlock(name, input)], stopReason: "tool_use", model: "simulated", usage: { inputTokens: 300, outputTokens: 50 } };
  }
}

const anthropic = new AnthropicProvider();
const simulated = new SimulatedProvider();

export function getAIProvider(opts: { isDemo: boolean }): AIProvider {
  if (opts.isDemo) return simulated;
  if (env().AI_PROVIDER === "anthropic" && anthropic.configured) return anthropic;
  return simulated;
}
