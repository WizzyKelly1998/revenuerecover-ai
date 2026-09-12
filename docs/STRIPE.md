# Stripe setup (subscriptions)

Plans: **Starter $49/mo ($490/yr)**, **Business $99/mo ($990/yr)**, **Pro $249/mo ($2,490/yr)**.
Every new business starts a 14-day Business trial without a card; choosing a plan opens Stripe
Checkout. The `subscriptions` table is written **only** by verified Stripe webhooks — the browser is
never trusted for plan state.

## What you need

| Value | Where to get it | Where it goes |
|---|---|---|
| Secret key (`sk_test_…` / `sk_live_…`) | Dashboard → Developers → API keys | `STRIPE_SECRET_KEY` |
| Webhook signing secret (`whsec_…`) | Dashboard → Developers → Webhooks → your endpoint | `STRIPE_WEBHOOK_SECRET` |
| Six Price IDs (`price_…`) | Dashboard → Product catalog | `STRIPE_PRICE_{STARTER,BUSINESS,PRO}_{MONTHLY,YEARLY}` |

## Step by step

1. **Products.** Create three products (Starter, Business, Pro). For each, add two recurring prices:
   monthly and yearly, in USD, matching the amounts above (or your own — the app displays the amounts
   from `src/lib/billing/plans.ts`, so keep them in sync). Copy each price id into the matching env
   variable.
2. **Webhook endpoint.** Dashboard → Developers → Webhooks → *Add endpoint*:
   `https://<your-domain>/api/webhooks/stripe`. Select events:
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`,
   `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`,
   `invoice.finalized`, `invoice.voided`, `invoice.marked_uncollectible`.
   Copy the signing secret to `STRIPE_WEBHOOK_SECRET`.
3. **Customer portal.** Dashboard → Settings → Billing → Customer portal: enable payment method
   updates, invoice history and cancellation. The app's "Manage payment & invoices" button opens it.
4. Deploy with the variables set. Settings → Billing now shows live plan buttons.

## Local testing

```bash
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe   # prints a whsec_… for STRIPE_WEBHOOK_SECRET
```

Use test card `4242 4242 4242 4242`. After checkout, the CLI forwards the events and the
subscription becomes `ACTIVE` within a second or two (Settings → Billing).

## How the app behaves

- Upgrades apply immediately with proration; downgrades take effect on the next renewal.
- `past_due` keeps the service running and emails the owners; `canceled`/`unpaid` drops message and
  AI limits to zero (the assistant pauses gracefully and conversations route to the team).
- Duplicate or replayed webhook deliveries are ignored by event id; out-of-order events are ignored
  by `created` timestamp.
- Failed webhook processing returns 500 so Stripe retries; the admin console lists failures.

## Changing prices

Edit `src/lib/billing/plans.ts` (amounts, limits, feature bullets) **and** create matching prices in
Stripe. Existing subscribers keep their old price until you migrate them in Stripe.
