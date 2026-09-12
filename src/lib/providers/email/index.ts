import { env } from "@/lib/env";
import { logger } from "@/lib/observability/logger";
import { captureException } from "@/lib/observability/errors";

export interface OutboundEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  tags?: Record<string, string>;
}

export interface EmailProvider {
  readonly name: string;
  send(email: OutboundEmail): Promise<{ id: string | null }>;
}

/** Development provider: logs the email. Also keeps the last N in memory so tests can assert on them. */
export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";
  static sent: OutboundEmail[] = [];
  async send(email: OutboundEmail) {
    ConsoleEmailProvider.sent.push(email);
    if (ConsoleEmailProvider.sent.length > 200) ConsoleEmailProvider.sent.shift();
    // E2E runs read emails from a file the test can open (links for verification/reset).
    if (process.env.E2E_MAILBOX) {
      const { appendFileSync } = await import("node:fs");
      appendFileSync(process.env.E2E_MAILBOX, JSON.stringify({ to: email.to, subject: email.subject, text: email.text, at: Date.now() }) + "\n");
    }
    if (process.env.NODE_ENV !== "test") {
      logger.info({ to: email.to, subject: email.subject }, "email (console provider)");
      // Print links so a developer can click verification / reset links from the terminal.
      const links = email.text.match(/https?:\/\/\S+/g);
      if (links?.length) logger.info({ links }, "email links");
    }
    return { id: null };
  }
}

class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  async send(email: OutboundEmail) {
    const { Resend } = await import("resend");
    const client = new Resend(env().RESEND_API_KEY);
    const res = await client.emails.send({
      from: env().EMAIL_FROM,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      replyTo: email.replyTo,
    });
    if (res.error) throw new Error(`Resend: ${res.error.message}`);
    return { id: res.data?.id ?? null };
  }
}

class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";
  async send(email: OutboundEmail) {
    const nodemailer = await import("nodemailer");
    const e = env();
    const transport = nodemailer.createTransport({
      host: e.SMTP_HOST,
      port: e.SMTP_PORT ?? 587,
      secure: e.SMTP_SECURE,
      auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
    });
    const info = await transport.sendMail({
      from: e.EMAIL_FROM,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      replyTo: email.replyTo,
    });
    return { id: info.messageId ?? null };
  }
}

let provider: EmailProvider | null = null;

export function getEmailProvider(): EmailProvider {
  if (provider) return provider;
  const e = env();
  if (e.EMAIL_PROVIDER === "resend" && e.RESEND_API_KEY) provider = new ResendEmailProvider();
  else if (e.EMAIL_PROVIDER === "smtp" && e.SMTP_HOST) provider = new SmtpEmailProvider();
  else {
    if (e.EMAIL_PROVIDER !== "console") logger.warn("EMAIL_PROVIDER set but credentials missing; using console provider");
    provider = new ConsoleEmailProvider();
  }
  return provider;
}

/** Fire-and-forget with error capture. Use inside request handlers where email must not block. */
export function sendEmailInBackground(email: OutboundEmail): void {
  getEmailProvider()
    .send(email)
    .catch((err) => captureException(err, { subject: email.subject, provider: getEmailProvider().name }));
}

export async function sendEmail(email: OutboundEmail): Promise<void> {
  await getEmailProvider().send(email);
}
