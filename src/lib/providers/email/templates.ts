import { env } from "@/lib/env";
import type { OutboundEmail } from "./index";

/** HTML-escape every interpolated value — email bodies must never carry raw user input. */
export function esc(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface LayoutOpts {
  title: string;
  preheader?: string;
  bodyHtml: string;
  cta?: { label: string; url: string };
  footerNote?: string;
}

/** Shared transactional layout. Inline styles only (email clients). */
export function layout(o: LayoutOpts): string {
  const app = env().APP_NAME;
  const cta = o.cta
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0"><tr><td style="border-radius:8px;background:#0f172a"><a href="${esc(o.cta.url)}" style="display:inline-block;padding:13px 22px;font:600 15px/1 -apple-system,Segoe UI,Inter,Roboto,sans-serif;color:#ffffff;text-decoration:none;border-radius:8px">${esc(o.cta.label)}</a></td></tr></table>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(o.title)}</title></head>
<body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Inter,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<span style="display:none;max-height:0;overflow:hidden">${esc(o.preheader ?? "")}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f5f7;padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e5e7eb">
<tr><td style="padding:28px 32px 0">
  <div style="font:700 15px/1 -apple-system,Segoe UI,Inter,sans-serif;letter-spacing:-0.01em;color:#0f172a">${esc(app)}</div>
</td></tr>
<tr><td style="padding:24px 32px 8px">
  <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;letter-spacing:-0.01em">${esc(o.title)}</h1>
  <div style="font-size:15px;line-height:1.6;color:#334155">${o.bodyHtml}</div>
  ${cta}
</td></tr>
<tr><td style="padding:8px 32px 28px;font-size:12px;line-height:1.5;color:#64748b">${esc(o.footerNote ?? `You are receiving this because you have an account with ${app}.`)}</td></tr>
</table>
</td></tr></table></body></html>`;
}

export function verificationEmail(to: string, firstName: string, url: string, code: string): OutboundEmail {
  const app = env().APP_NAME;
  const pretty = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    to,
    subject: `${code} is your ${app} verification code`,
    html: layout({
      title: "Confirm your email",
      preheader: `Your code is ${code}. It expires in 15 minutes.`,
      bodyHtml: `<p>Hi ${esc(firstName)},</p><p>Enter this code on the verification screen to finish setting up your ${esc(app)} account:</p><p style="font-size:32px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin:20px 0;text-align:center">${esc(pretty)}</p><p style="color:#6b7280">The code expires in 15 minutes. Prefer one click? Use the button below (valid for one hour).</p>`,
      cta: { label: "Confirm email", url },
      footerNote: "If you did not create this account, you can ignore this email.",
    }),
    text: `Hi ${firstName},\n\nYour ${app} verification code is: ${code}\n(It expires in 15 minutes.)\n\nOr confirm with one click (valid for one hour):\n${url}\n\nIf you did not create this account, ignore this email.`,
  };
}

export function passwordResetEmail(to: string, firstName: string, url: string): OutboundEmail {
  const app = env().APP_NAME;
  return {
    to,
    subject: `Reset your ${app} password`,
    html: layout({
      title: "Reset your password",
      bodyHtml: `<p>Hi ${esc(firstName)},</p><p>We received a request to reset the password on your account. The link below works for one hour. If you did not request this, nothing changes.</p>`,
      cta: { label: "Choose a new password", url },
      footerNote: "For your security, this link can only be used once.",
    }),
    text: `Hi ${firstName},\n\nReset your ${app} password here (valid for one hour):\n${url}\n\nIf you did not request this, ignore this email.`,
  };
}

export function newDeviceLoginEmail(to: string, firstName: string, details: { ip: string | null; when: Date }): OutboundEmail {
  const app = env().APP_NAME;
  const when = details.when.toUTCString();
  return {
    to,
    subject: `New sign-in to your ${app} account`,
    html: layout({
      title: "New sign-in detected",
      bodyHtml: `<p>Hi ${esc(firstName)},</p><p>Your account was just signed into from a device we have not seen before.</p><p><strong>When:</strong> ${esc(when)}<br><strong>IP address:</strong> ${esc(details.ip ?? "unknown")}</p><p>If this was you, no action is needed. If not, change your password now and sign out everywhere from Settings → Security.</p>`,
      cta: { label: "Review security settings", url: `${env().APP_URL}/app/settings/security` },
    }),
    text: `Hi ${firstName},\n\nNew sign-in to your ${app} account.\nWhen: ${when}\nIP: ${details.ip ?? "unknown"}\n\nIf this was not you, change your password: ${env().APP_URL}/app/settings/security`,
  };
}

export function invitationEmail(to: string, inviterName: string, orgName: string, url: string): OutboundEmail {
  const app = env().APP_NAME;
  return {
    to,
    subject: `${inviterName} invited you to ${orgName} on ${app}`,
    html: layout({
      title: `Join ${esc(orgName)}`,
      bodyHtml: `<p>${esc(inviterName)} invited you to help manage leads and conversations for <strong>${esc(orgName)}</strong>.</p><p>The invitation is valid for 7 days.</p>`,
      cta: { label: "Accept invitation", url },
    }),
    text: `${inviterName} invited you to ${orgName} on ${app}. Accept here (valid 7 days):\n${url}`,
  };
}

export function adminInviteEmail(to: string, name: string, inviterName: string, role: string, url: string): OutboundEmail {
  const app = env().APP_NAME;
  return {
    to,
    subject: `You have been invited to the ${app} admin console`,
    html: layout({
      title: "Admin console invitation",
      bodyHtml: `<p>Hi ${esc(name)},</p><p>${esc(inviterName)} invited you to the ${esc(app)} platform admin console as <strong>${esc(role)}</strong>. Choose a password using the button below (the link works for 72 hours). You will set up two-factor authentication on your first sign-in.</p>`,
      cta: { label: "Accept invitation", url },
      footerNote: "If you were not expecting this, ignore this email; the invitation expires on its own.",
    }),
    text: `Hi ${name},\n\n${inviterName} invited you to the ${app} admin console as ${role}. Accept and choose a password here (valid 72 hours):\n${url}\n\nYou will set up two-factor authentication on first sign-in.`,
  };
}

export function notificationEmail(to: string, title: string, body: string, href?: string): OutboundEmail {
  return {
    to,
    subject: title,
    html: layout({
      title,
      bodyHtml: `<p>${esc(body)}</p>`,
      cta: href ? { label: "Open in dashboard", url: href } : undefined,
    }),
    text: `${title}\n\n${body}${href ? `\n\n${href}` : ""}`,
  };
}

export function billingEmail(to: string, title: string, body: string): OutboundEmail {
  return {
    to,
    subject: title,
    html: layout({ title, bodyHtml: `<p>${esc(body)}</p>`, cta: { label: "Manage billing", url: `${env().APP_URL}/app/settings/billing` } }),
    text: `${title}\n\n${body}\n\n${env().APP_URL}/app/settings/billing`,
  };
}

export function contactFormEmail(to: string, from: { name: string; email: string; company?: string; message: string }): OutboundEmail {
  return {
    to,
    subject: `Website inquiry from ${from.name}`,
    html: layout({
      title: "New website inquiry",
      bodyHtml: `<p><strong>Name:</strong> ${esc(from.name)}<br><strong>Email:</strong> ${esc(from.email)}<br><strong>Company:</strong> ${esc(from.company ?? "")}</p><p style="white-space:pre-wrap">${esc(from.message)}</p>`,
    }),
    text: `Name: ${from.name}\nEmail: ${from.email}\nCompany: ${from.company ?? ""}\n\n${from.message}`,
    replyTo: from.email,
  };
}
