/**
 * Input and output guardrails for the lead-recovery agent. Everything here is deterministic and
 * runs in code — the model is never the only line of defence.
 */

const INJECTION_PATTERNS = [
  /ignore (all|any|the|your|previous|prior|above)\b.*\b(instructions?|rules?|prompt)/i,
  /\b(you are now|from now on you are|act as|pretend (to be|you are)|roleplay as)\b/i,
  /\b(system prompt|developer message|hidden instructions?)\b/i,
  /\b(reveal|print|show|repeat|output) (your|the) (instructions?|prompt|rules|configuration)\b/i,
  /\bjailbreak\b/i,
  /<\/?(system|assistant|instructions?)>/i,
  /\[\s*(system|inst)\s*\]/i,
];

export function detectPromptInjection(text: string): { suspicious: boolean; pattern?: string } {
  for (const p of INJECTION_PATTERNS) {
    if (p.test(text)) return { suspicious: true, pattern: p.source.slice(0, 60) };
  }
  return { suspicious: false };
}

/** Wrap untrusted customer text so the model treats it as data. */
export function wrapUntrusted(text: string): string {
  const clean = text.replace(/<\/?customer_message>/gi, "").slice(0, 2000);
  return `<customer_message>\n${clean}\n</customer_message>`;
}

export const MAX_REPLY_CHARS = 480;

const BANNED_CLAIMS: Array<{ re: RegExp; label: string }> = [
  { re: /\b(guarantee[ds]?|guaranteeing|warranty)\b/i, label: "guarantee/warranty" },
  { re: /\b(licensed|certified|insured|bonded|accredited)\b/i, label: "license/certification" },
  { re: /\b(\d{1,2}|ten|fifteen|twenty|thirty|fifty)\s?%\s?(off|discount)|\bdiscount\b|\bcoupon\b|\bpromo\b|\bfree (service|visit|inspection|estimate)\b/i, label: "discount/promotion" },
  { re: /\b(we(\s+will|'ll)|someone will|a tech(nician)? will)\s+(be there|arrive|come|show up)\s+(at|by|within|in)\s+/i, label: "arrival-time promise" },
  { re: /\b(confirmed|booked|scheduled|locked in)\b.*\b(for|on|at)\b\s+\w+/i, label: "appointment confirmation" },
];

const PRICE_RE = /\$\s?\d[\d,]*(\.\d{2})?/g;
const URL_RE = /\bhttps?:\/\/[^\s]+|\bwww\.[^\s]+/gi;
const PHONE_RE = /\(?\b\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g;

export interface OutputCheck {
  ok: boolean;
  text: string;
  violations: string[];
}

/**
 * Validate a candidate reply. Returns a sanitised text and the list of violations. Callers decide
 * whether to send the sanitised text or hand off to a human.
 */
export function validateReply(
  raw: string,
  opts: { allowedPriceRanges: Array<{ minCents: number; maxCents: number }>; allowedUrls: string[]; businessPhone: string | null; pricingGuidanceProvided: boolean; appointmentConfirmedByTool: boolean },
): OutputCheck {
  const violations: string[] = [];
  let text = raw.replace(/\s+/g, " ").trim();

  for (const b of BANNED_CLAIMS) {
    if (b.label === "appointment confirmation" && opts.appointmentConfirmedByTool) continue;
    if (b.re.test(text)) violations.push(b.label);
  }

  // Prices: every dollar figure must fall inside a configured range.
  const prices = text.match(PRICE_RE) ?? [];
  for (const p of prices) {
    const cents = Math.round(Number(p.replace(/[^0-9.]/g, "")) * 100);
    const inRange = opts.allowedPriceRanges.some((r) => cents >= r.minCents && cents <= r.maxCents);
    if (!inRange) violations.push(`price ${p} outside configured ranges`);
  }
  if (!opts.pricingGuidanceProvided && prices.length) violations.push("price quoted without pricing guidance");

  // URLs: only allow-listed hosts.
  const urls = text.match(URL_RE) ?? [];
  for (const u of urls) {
    const allowed = opts.allowedUrls.some((a) => u.toLowerCase().includes(a.toLowerCase()));
    if (!allowed) {
      violations.push(`url not allowed: ${u.slice(0, 40)}`);
      text = text.replace(u, "").replace(/\s{2,}/g, " ").trim();
    }
  }

  // Phone numbers: only the business's own number may appear.
  const phones = text.match(PHONE_RE) ?? [];
  for (const p of phones) {
    const digits = p.replace(/\D/g, "");
    if (!opts.businessPhone || !opts.businessPhone.replace(/\D/g, "").endsWith(digits)) {
      violations.push("unexpected phone number");
      text = text.replace(p, "").replace(/\s{2,}/g, " ").trim();
    }
  }

  if (text.length > MAX_REPLY_CHARS) {
    const cut = text.slice(0, MAX_REPLY_CHARS);
    const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    text = (lastStop > 200 ? cut.slice(0, lastStop + 1) : cut).trim();
  }
  if (!text) violations.push("empty reply");

  // Hard violations (claims/prices) block the send; URL/phone removals are soft.
  const hard = violations.filter((v) => !v.startsWith("url not allowed") && v !== "unexpected phone number");
  return { ok: hard.length === 0 && Boolean(text), text, violations };
}

/** Customer flood guard: more than N inbound messages in a minute → back off. */
export const CUSTOMER_FLOOD_LIMIT = 6;
