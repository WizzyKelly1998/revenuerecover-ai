# Twilio setup (calls + SMS)

RevenueRecover never answers a call itself. Calls to your Twilio business number are forwarded to
the owner's real phone; only when nobody answers (no-answer / busy / failed / immediate voicemail)
does the system text the caller. Texts are sent from the same business number.

## What you need

| Value | Where to get it | Where it goes |
|---|---|---|
| Account SID (`AC…`) | Twilio Console → Account Info | `TWILIO_ACCOUNT_SID` |
| Auth Token | Twilio Console → Account Info (click to reveal) | `TWILIO_AUTH_TOKEN` (used to sign/verify every webhook — keep it secret) |
| A phone number | Console → Phone Numbers → Buy a number (voice + SMS capable, local U.S. number) | Connected from the app: Settings → Phone & SMS → Connect a number |
| Messaging Service SID (`MG…`) *(optional, recommended)* | Console → Messaging → Services | `TWILIO_MESSAGING_SERVICE_SID` |
| Public HTTPS URL | Your deployed domain, or an ngrok URL locally | `TWILIO_WEBHOOK_BASE_URL` (defaults to `APP_URL`) |

Set `MESSAGING_PROVIDER=twilio`. Until then the product runs in **simulated** mode: everything works
in the dashboard, nothing reaches a phone.

## Step by step

1. Create a Twilio account and upgrade it (trial accounts can only message verified numbers).
2. Buy a local U.S. number with **Voice** and **SMS** capabilities.
3. Put the SID/token in the environment and redeploy (or restart) the app.
4. In the app: Settings → Phone & SMS → **Connect a number**. Pick the number from your account and
   enter the phone that should ring. The app configures the number's webhooks automatically:
   - Voice URL: `POST {BASE}/api/webhooks/twilio/voice`
   - SMS URL: `POST {BASE}/api/webhooks/twilio/sms`
   - Status callback: `POST {BASE}/api/webhooks/twilio/voice-status`
5. Test: call the number from a mobile and do not answer. Within seconds you should get a text; the
   call and conversation appear under Calls and Conversations.

### Local development with real Twilio

Run `ngrok http 3000`, set `TWILIO_WEBHOOK_BASE_URL=https://<id>.ngrok-free.app`, restart the dev
server, then connect the number (the app writes the ngrok URLs to Twilio). Signature verification
uses this exact base URL, so it must match what Twilio calls.

## A2P 10DLC registration (required for U.S. business texting)

U.S. carriers require businesses that text from 10-digit numbers to register their **brand** and
**campaign**. Unregistered traffic is filtered or blocked.

1. Console → Messaging → Regulatory Compliance → **Register a brand** (EIN, address, contact).
2. Register a **campaign**. Use case: *Customer Care* / *Mixed*. Sample messages you can paste:
   - "Hi {first name}, this is {Business}. Sorry we missed your call! How can we help you today?"
   - "Following up on your {service} estimate from {Business}. Any questions? Reply here anytime."
   Opt-in description: "Customers call or text the business number first; consent is recorded with
   source and timestamp. Reply STOP to opt out, START to opt back in."
3. Create a Messaging Service, add your number to it, and put its SID in
   `TWILIO_MESSAGING_SERVICE_SID`. Sending through the service applies the registered campaign.
4. Approval takes from hours to a couple of weeks. The Phone & SMS page shows a reminder badge until
   you have confirmed registration.

## What the app does for compliance (and what it does not)

Handled: STOP/UNSUBSCRIBE/CANCEL/END/QUIT opt-outs (immediate, enforced in the send path), START/
UNSTOP opt-in, consent source + timestamp per contact, quiet hours for automated follow-ups, full
message logs, per-conversation rate limits, no texting of manually-added leads without your action.

Not handled: TCPA legal analysis for your specific use, state-level rules, call-recording consent
(the app does not record calls). Have counsel review your flows before launch.

## Costs (billed by Twilio, not by the app)

Roughly $1.15/month per local number and around $0.0079–$0.0083 per SMS segment plus carrier fees;
voice forwarding is billed per minute for both legs. Check the Twilio pricing page for current rates.

## Troubleshooting

- **403 on webhooks** → `TWILIO_AUTH_TOKEN` wrong, or `TWILIO_WEBHOOK_BASE_URL`/`APP_URL` does not
  match the URL Twilio is calling (scheme/host must match exactly). Check the admin console →
  Security events for `webhook_signature_rejected`.
- **Text-back never arrives** → number not connected in the app, or the org's contact opted out, or
  the plan's monthly message limit is reached (Settings → Billing → Usage).
- **Calls not forwarding** → forwarding phone empty, or `voiceEnabled` off for the number.
- **Messages filtered** → complete A2P 10DLC registration.
