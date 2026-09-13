# API reference

All endpoints return JSON as `{ "data": … }` or `{ "error": { "code", "message", "details?", "requestId" } }`.
Error codes: `BAD_REQUEST` 400, `UNAUTHORIZED` 401, `PLAN_LIMIT` 402, `FORBIDDEN` 403, `NOT_FOUND` 404,
`CONFLICT` / `SETUP_REQUIRED` 409, `PAYLOAD_TOO_LARGE` 413, `VALIDATION_ERROR` 422 (with
`details` as `{ field: [messages] }`), `RATE_LIMITED` 429, `PROVIDER_ERROR` 502, `INTERNAL` 500.

Two ways to authenticate:

1. **Browser session** (the dashboard): cookie `rr_session` plus, on every mutating request, the CSRF
   double-submit header `x-csrf-token` mirroring the `rr_csrf` cookie and a same-origin `Origin`.
2. **API key** (integrations): `Authorization: Bearer rr_live_…`, created under Settings →
   Integrations & API (Business and Pro plans). Keys act as a MANAGER of their business and skip CSRF.
   Rate limit 300 requests/min per key.

Tenant scope is always derived from the session or key — never from the request body.

## Public intake (API key)

### `POST /api/v1/leads`
```json
{ "phone": "+15125550142", "firstName": "Ana", "lastName": "Ruiz", "email": "ana@example.com",
  "serviceRequested": "AC repair", "location": "4412 Oak Hollow Dr", "estimatedValueCents": 45000,
  "priority": "NORMAL", "notes": "from website form", "source": "WEB_FORM", "consentSource": "website_form" }
```
Creates the contact (deduplicated by phone) and lead, fires `NEW_LEAD` automations and the
`lead.created` webhook. Returns `{ lead, contact }`.

### `GET /api/v1/leads?status=ACTIVE&search=&page=1&pageSize=25&sort=newest`
### `GET /api/v1/leads/:id` · `PATCH /api/v1/leads/:id` · `POST /api/v1/leads/:id` (note)
### `GET|POST /api/v1/appointments` · `PATCH /api/v1/appointments/:id`
### `GET|POST /api/v1/estimates` · `GET|PATCH|POST /api/v1/estimates/:id` (POST sends a draft)

## Session-only endpoints (dashboard)

| Method & path | Purpose |
|---|---|
| `POST /api/auth/{signup,login,mfa,logout,logout-all,verify-email,verify-email-code,resend-verification,forgot-password,reset-password,change-password,mfa-enroll,mfa-confirm,mfa-disable,switch-organization,delete-account}` | Auth flows |
| `GET|PATCH /api/auth/me`, `GET /api/auth/sessions`, `GET /api/auth/csrf` | Session info (`me` includes `auth.hasPassword` and linked `auth.providers`) |
| `GET /api/auth/google`, `GET /api/auth/google/callback` | Google sign-in (browser navigations; see `docs/GOOGLE_AUTH.md`) |
| `GET|POST /api/v1/organizations`, `GET|PATCH|DELETE /api/v1/organization` | Businesses |
| `GET|POST /api/v1/team`, `PATCH|DELETE /api/v1/team/:userId` (`?kind=invitation` to revoke), `GET|POST /api/v1/invitations` | Team |
| `GET /api/v1/conversations`, `GET /api/v1/conversations/:id`, `POST /api/v1/conversations/:id/{messages,takeover,resume,pause,assign,resolve,read,notes,escalate}` | Conversations |
| `GET /api/v1/calls` | Call log |
| `GET /api/v1/analytics?range=30d&view=dashboard` | Analytics |
| `GET|PATCH /api/v1/ai`, `POST /api/v1/ai/test` | Assistant config + sandbox |
| `GET|POST /api/v1/knowledge`, `PATCH|DELETE /api/v1/knowledge/:id`, `POST /api/v1/knowledge/documents` (multipart), `DELETE /api/v1/knowledge/documents/:id` | Knowledge base |
| `GET|POST /api/v1/automations`, `PATCH|DELETE /api/v1/automations/:id` | Automations |
| `GET|POST|PATCH /api/v1/notifications` | In-app notifications & preferences |
| `GET /api/v1/billing/overview`, `POST /api/v1/billing/{checkout,portal,cancel}` | Billing |
| `GET /api/v1/integrations`, `GET|POST /api/v1/integrations/phone-numbers`, `POST /api/v1/integrations/{webhooks,api-keys}`, `PATCH|DELETE /api/v1/integrations/{phone-numbers,webhooks,api-keys}/:id` | Integrations |
| `POST /api/v1/exports`, `GET /api/v1/exports/:id?exp=&sig=` | Data export |
| `GET /api/v1/audit` | Audit log |
| `GET|POST /api/v1/demo` | Demo workspace / scenarios |
| `POST /api/contact` | Public contact form |
| `GET /api/health`, `GET /api/health?ready=1` | Health |

## Webhooks the app receives

- `POST /api/webhooks/twilio/{voice,voice-status,sms,sms-status}` — signature-verified (`X-Twilio-Signature`).
- `POST /api/webhooks/stripe` — signature-verified (`Stripe-Signature`), 5-minute tolerance.

## Outbound webhooks (to you)

Configure under Settings → Integrations. Events: `lead.created`, `lead.qualified`, `lead.status_changed`,
`conversation.needs_human`, `appointment.requested`, `appointment.confirmed`, `estimate.accepted`,
`call.missed`.

Delivery: `POST` JSON `{ id, event, createdAt, data }` with headers `x-rr-event` and
`x-rr-signature: t=<unix>,v1=<hex>` where `v1 = HMAC_SHA256(secret, "<t>.<raw body>")`. Verify by
recomputing and comparing with a timing-safe function; reject if `t` is older than 5 minutes.
Retries with backoff up to 5 times on non-2xx. URLs must be HTTPS and public (private ranges are refused).
