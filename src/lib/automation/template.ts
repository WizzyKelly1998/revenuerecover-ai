/**
 * Minimal, safe template renderer for SMS/notification text.
 *
 *   {{name}}                    → value or ""
 *   {{#name}}...{{/name}}       → section rendered only when value is non-empty
 *
 * No code execution, no nested lookups, output is plain text.
 */
export type TemplateVars = Record<string, string | number | null | undefined>;

export function renderTemplate(template: string, vars: TemplateVars): string {
  const get = (k: string) => {
    const key = k.trim();
    // Own properties only — never walk the prototype chain ({{constructor}}, {{__proto__}}).
    if (!Object.prototype.hasOwnProperty.call(vars, key)) return "";
    const v = vars[key];
    return v === null || v === undefined ? "" : String(v);
  };
  let out = template.replace(/\{\{#([\w.]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, key: string, inner: string) => (get(key) ? inner : ""));
  out = out.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => get(key));
  return out.replace(/[ \t]{2,}/g, " ").trim();
}

/** Variable names available to business-authored templates (surfaced in the UI). */
export const TEMPLATE_VARIABLES = [
  "firstName",
  "lastName",
  "phone",
  "businessName",
  "serviceRequested",
  "estimateTitle",
  "estimateAmount",
  "appointmentTime",
  "agentName",
] as const;
