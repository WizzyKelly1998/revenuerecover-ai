# Assistant (Anthropic Claude) setup

The lead-recovery assistant runs on Claude through the official `@anthropic-ai/sdk`. Without a key
the app uses a deterministic **simulated** assistant (rule-based, same tool interface) so demos and
tests work offline.

## What you need

| Value | Where to get it | Where it goes |
|---|---|---|
| API key (`sk-ant-…`) | https://console.anthropic.com → API Keys | `ANTHROPIC_API_KEY` |
| Model id | Default `claude-opus-5`; any current Claude model id works | `ANTHROPIC_MODEL` |

Set `AI_PROVIDER=anthropic`. Restart/redeploy. Settings → Integrations shows "Claude (model)" as
configured.

## How the agent is built (src/lib/ai)

- **prompt.ts** — system prompt layered as platform rules → business configuration (name, hours,
  service area, pricing guidance, knowledge base, tone, escalation and booking rules) → current
  lead state. Customer text never enters the system prompt.
- **guardrails.ts** — customer messages are wrapped in `<customer_message>` tags and described as
  data; injection heuristics log a security event. Every reply is checked in code: prices must fall
  in configured ranges, no guarantees / licenses / discounts / arrival-time promises / booking
  confirmations, only allow-listed links, ≤ 480 chars. A non-compliant reply is replaced with a safe
  message and the conversation is handed to a person.
- **tools.ts** — narrow, zod-validated, tenant-scoped tools: `update_lead_details`, `qualify_lead`,
  `propose_appointment_slots`, `request_appointment` (creates a *pending* request), `request_human_handoff`,
  `mark_not_interested`, `lookup_knowledge`. No generic data access.
- **agent.ts** — the loop (max 4 tool rounds), usage accounting, handoff, and cost caps.

## Cost controls

- Plan limits: AI conversations/month and tokens/month per business (`src/lib/billing/plans.ts`).
  At the limit the assistant pauses, routes to the team and notifies owners.
- Per-conversation cap (`maxAiTurns`, default 25, editable per business), 30 requests/min per
  business, flood guard (>6 inbound texts/min pauses replies), `max_tokens` 2048.
- Every call writes `ai_usage_records` (tokens, latency, tool calls, outcome). Admin → AI usage.
- Prompt caching is enabled on the system prompt block.

## Tuning

- Effort is `medium` with adaptive thinking (`src/lib/ai/provider.ts`). Raise to `high` for harder
  trades or lower to `low` for cheaper, terser replies.
- Test changes in Settings → Assistant → *Test conversation* (real configuration, no SMS).

## Data sent to Anthropic

The system prompt (business configuration + knowledge base), the conversation history for that
customer, and tool results. No other tenants' data. Disclose this in your privacy policy (the draft
already lists Anthropic as a processor).
