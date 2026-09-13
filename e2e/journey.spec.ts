import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The complete simulated customer journey from the spec:
 * signup → verify email → create company → configure assistant → connect phone → missed call →
 * lead created → text-back → customer replies → AI qualifies → business notified → appointment →
 * revenue recorded → dashboard updates → (billing is exercised at the service level in Vitest).
 *
 * Runs against a fresh PGlite database with simulated Twilio/AI (scripts/e2e-server.cjs).
 */
const MAILBOX = path.resolve(__dirname, "..", ".data", "pglite-e2e", "mailbox.jsonl");
const email = `owner+${Date.now()}@lopezplumbing.test`;
const password = "PlumbingRocks2026";

function lastEmailLink(to: string, subjectMatch: RegExp): string {
  const lines = readFileSync(MAILBOX, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { to: string; subject: string; text: string });
  const mail = [...lines].reverse().find((m) => m.to === to && subjectMatch.test(m.subject));
  if (!mail) throw new Error(`no email to ${to} matching ${subjectMatch}`);
  const link = mail.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error("email had no link");
  return link;
}

async function csrfHeaders(page: Page) {
  await page.request.get("/api/auth/csrf");
  const cookies = await page.context().cookies();
  const csrf = cookies.find((c) => c.name === "rr_csrf")?.value ?? "";
  return { "x-csrf-token": csrf, origin: "http://localhost:3100", "content-type": "application/json" };
}

test.describe.serial("customer journey", () => {
  test("landing page renders and links to signup", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Turn missed calls into");
    await expect(page.getByRole("link", { name: /Start Recovering Revenue/ }).first()).toBeVisible();
    const res = await page.request.get("/sitemap.xml");
    expect(res.ok()).toBeTruthy();
    expect(await res.text()).toContain("/pricing");
  });

  test("signup, verification, business creation and onboarding", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("First name").fill("Maria");
    await page.getByLabel("Last name").fill("Lopez");
    await page.getByLabel("Work email").fill(email);
    await page.getByLabel("Password", { exact: false }).fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/verify-email/);

    // Unverified users are blocked from the app.
    await page.goto("/app");
    await expect(page).toHaveURL(/\/verify-email/);

    const link = lastEmailLink(email, /verification code/i);
    await page.goto(link);
    await expect(page).toHaveURL(/\/app\/create-business/, { timeout: 20_000 });

    await page.getByLabel("Business name").fill("Lopez Plumbing");
    await page.getByLabel("Industry").selectOption("PLUMBING");
    await page.getByLabel("Phone that should ring", { exact: false }).fill("(737) 555-0142");
    await page.getByRole("button", { name: "Create business" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding/);
    await expect(page.getByText("Let's get Lopez Plumbing answering every call.")).toBeVisible();

    await page.getByRole("button", { name: /Start setup/ }).click();
    await expect(page.getByRole("heading", { name: "About your business" })).toBeVisible();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByRole("heading", { name: "What you do" })).toBeVisible();
  });

  test("assistant configuration and phone connection", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app$/);

    await page.goto("/app/settings/ai");
    const name = page.getByLabel("Assistant name");
    await expect(name).toBeVisible();
    await name.fill("Sam");
    await page.getByRole("button", { name: "Save assistant settings" }).click();
    await expect(page.getByText("Assistant settings saved")).toBeVisible();

    // Knowledge: a pricing range the assistant may quote.
    await page.goto("/app/settings/knowledge");
    await page.getByRole("button", { name: "Add entry" }).click();
    await page.getByLabel("Type").selectOption("PRICING");
    await page.getByLabel("Title").fill("Diagnostic visit");
    await page.getByLabel("Minimum (USD)").fill("89");
    await page.getByLabel("Maximum (USD)").fill("129");
    await page.getByLabel("Details").fill("Waived with same-day repair.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText("Diagnostic visit").first()).toBeVisible();

    // Phone: connect a (simulated) business number.
    await page.goto("/app/settings/phone");
    await page.getByRole("button", { name: "Connect a number" }).first().click();
    await page.locator("#cn-e164").fill("(512) 555-0100");
    await page.locator("#cn-fwd").fill("(737) 555-0142");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByText("Number connected", { exact: true })).toBeVisible();
    await expect(page.getByText("(512) 555-0100", { exact: true })).toBeVisible();
  });

  test("missed call → text-back → AI qualification → appointment → revenue on the dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app$/);

    // The simulated number accepts injected calls/texts through the same service code path real
    // Twilio webhooks use (recordCallOutcome / handleInboundSms).
    const to = "+15125550100";
    const from = "+15125550142";
    const h = await csrfHeaders(page);
    let r = await page.request.post("/api/v1/integrations/simulate", { headers: h, data: { kind: "call", from, to } });
    expect(r.ok(), await r.text()).toBeTruthy();

    await page.goto("/app/leads");
    await expect(page.getByText("(512) 555-0142")).toBeVisible({ timeout: 20_000 });

    // Customer replies; the embedded worker runs the assistant.
    for (const body of ["My water heater is leaking from the bottom", "1810 Barton Springs Rd, Austin 78704", "Today if possible", "Yes the first one works"]) {
      r = await page.request.post("/api/v1/integrations/simulate", { headers: h, data: { kind: "sms", from, to, body } });
      expect(r.ok(), await r.text()).toBeTruthy();
      await page.waitForTimeout(2500);
    }

    await page.goto("/app/appointments");
    await expect(page.getByText(/request waiting for confirmation/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Confirm" }).first().click();
    await expect(page.getByText("Appointment confirmed")).toBeVisible();

    // Mark the lead won with a value; dashboard shows revenue.
    await page.goto("/app/leads");
    await page.getByRole("link", { name: /Unknown caller|\(512\) 555-0142/ }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Estimated value (USD)").fill("450");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Lead updated")).toBeVisible();
    await page.getByLabel("Status").selectOption("WON");
    await page.waitForTimeout(1000);

    await page.goto("/app");
    await expect(page.getByText(/^\$450$/).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("1 missed call caught, $450 recovered")).toBeVisible();
  });
});
