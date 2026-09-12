/** Marketing copy shared by server and client components (must not be a "use client" module). */
export const FAQS: Array<{ q: string; a: string }> = [
  { q: "Does the assistant answer my calls?", a: "No. Your phone rings first, every time. The assistant only texts callers you did not answer — no-answer, busy, or straight to voicemail." },
  { q: "Can it quote prices or promise a time?", a: "Only ranges you enter in your knowledge base, always phrased as a range. It cannot promise arrival times, guarantees, discounts, or tell a customer they are booked. Those rules are enforced in code, not just in the prompt, and anything outside them is handed to a person." },
  { q: "What happens when a customer texts STOP?", a: "They are opted out immediately and permanently. No automated or manual message can be sent to that number until they text START." },
  { q: "Do I need a new phone number?", a: "You need a business number in your Twilio account (we walk you through it). Calls to it forward to your existing phone; texts go out from it. You can use it on your website and truck without changing anything else." },
  { q: "What about texting regulations?", a: "Opt-outs, consent tracking, quiet hours and message logs are built in. A2P 10DLC registration through Twilio is a one-time step we document. TCPA and state law depend on your situation — the platform gives you the controls but does not certify compliance." },
  { q: "Can my team take over a conversation?", a: "Yes. Every thread shows whether the assistant or a person is handling it. Reply and you take over automatically; hand it back whenever you like." },
  { q: "Does it integrate with ServiceTitan, Housecall Pro or Jobber?", a: "Not natively yet — those need partner credentials. Today you connect through outbound webhooks and the API (Zapier or Make work well). We will not show you a connector that does not really exist." },
  { q: "How is my data isolated from other businesses?", a: "Every record carries your business id, every query is filtered by it on the server, and an automated test suite tries to read one business's data as another on every endpoint. See the Security page." },
];
