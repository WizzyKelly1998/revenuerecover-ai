import { withApi } from "@/lib/api/handler";
import { contactFormSchema } from "@/lib/api/schemas";
import { RULES } from "@/lib/rate-limit";
import { sendEmailInBackground } from "@/lib/providers/email";
import { contactFormEmail } from "@/lib/providers/email/templates";
import { recordSupportInquiry, getSystemSetting } from "@/services/admin.service";

/** Public contact form. Honeypot field `website` must be empty. */
export const POST = withApi({ auth: "none", body: contactFormSchema, rateLimit: { rule: RULES.contactForm, name: "contact" } }, async ({ body, ip }) => {
  if (body.website) return { ok: true }; // bot: pretend success
  await recordSupportInquiry({ name: body.name, email: body.email, company: body.company, message: body.message, ip });
  const to = await getSystemSetting<string | null>("support_email", null);
  if (to) sendEmailInBackground(contactFormEmail(to, body));
  return { ok: true };
});
