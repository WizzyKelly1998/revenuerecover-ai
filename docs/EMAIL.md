# Email setup (transactional)

Used for: email verification, password reset, new-device sign-in alerts, team invitations, lead /
handoff / billing notifications, export links, contact-form forwarding.

## Option 1 — Resend (recommended)

| Value | Where | Env |
|---|---|---|
| API key | https://resend.com → API Keys | `RESEND_API_KEY` |
| Verified sending domain | Resend → Domains (add DNS records) | `EMAIL_FROM="RevenueRecover AI <no-reply@yourdomain.com>"` |

Set `EMAIL_PROVIDER=resend`.

## Option 2 — SMTP (Postmark, SES, SendGrid, Google Workspace…)

Set `EMAIL_PROVIDER=smtp` and `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS or 465 with `SMTP_SECURE=true`),
`SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`.

## Option 3 — console (development)

`EMAIL_PROVIDER=console` prints every email to the server log, including verification and reset
links, so you can click them locally.

## Deliverability checklist

- SPF, DKIM and DMARC records for the sending domain.
- `EMAIL_FROM` on that domain; replies to the contact form go to `support_email` (Admin → System
  settings).
- Templates live in `src/lib/providers/email/templates.ts` and HTML-escape every value.
