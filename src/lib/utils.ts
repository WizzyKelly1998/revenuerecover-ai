export type ClassValue = string | number | null | false | undefined | ClassValue[] | Record<string, boolean | null | undefined>;

/** Tiny class joiner (no runtime dependency). */
export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];
  const walk = (v: ClassValue) => {
    if (!v) return;
    if (typeof v === "string" || typeof v === "number") out.push(String(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else for (const [k, on] of Object.entries(v)) if (on) out.push(k);
  };
  inputs.forEach(walk);
  return out.join(" ");
}

export function formatMoney(cents: number | null | undefined, opts: { compact?: boolean } = {}): string {
  const v = (cents ?? 0) / 100;
  if (opts.compact && Math.abs(v) >= 10000) return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(v);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
}

export function formatNumber(n: number | null | undefined): string {
  return new Intl.NumberFormat("en-US").format(n ?? 0);
}

export function formatPercent(v: number | null | undefined): string {
  return v == null ? "—" : `${v.toFixed(v >= 10 ? 0 : 1)}%`;
}

export function timeAgo(date: string | Date | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  const diff = Date.now() - d.getTime();
  const s = Math.round(diff / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * All customer-facing times in the dashboard are shown in the business's timezone (the one the
 * assistant uses when it proposes windows), not the viewer's browser timezone. The app shell
 * sets it once per session.
 */
let displayTimeZone: string | undefined;
export function setDisplayTimezone(tz: string | undefined) {
  displayTimeZone = tz;
}
export function getDisplayTimezone(): string | undefined {
  return displayTimeZone;
}

export function formatDateTime(date: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = {}): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  try {
    return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: displayTimeZone, ...opts });
  } catch {
    return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...opts });
  }
}

export function formatTime(date: string | Date): string {
  return formatDateTime(date, { month: undefined, day: undefined, hour: "numeric", minute: "2-digit" });
}

/** Calendar-day key (YYYY-MM-DD) and day-of-month in the display timezone. */
export function dayKey(date: string | Date): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: displayTimeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function initials(first?: string | null, last?: string | null, fallback = "?"): string {
  const s = `${(first ?? "").trim().charAt(0)}${(last ?? "").trim().charAt(0)}`.toUpperCase();
  return s || fallback;
}

export const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  APPOINTMENT_BOOKED: "Booked",
  ESTIMATE_SENT: "Estimate sent",
  WON: "Won",
  LOST: "Lost",
  DO_NOT_CONTACT: "Do not contact",
  OPEN: "Open",
  WAITING_CUSTOMER: "Waiting on customer",
  NEEDS_HUMAN: "Needs you",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
  PROPOSED: "Proposed",
  PENDING_CONFIRMATION: "Needs confirmation",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No-show",
  RESCHEDULED: "Rescheduled",
  DRAFT: "Draft",
  SENT: "Sent",
  VIEWED: "Viewed",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "Expired",
  MISSED_CALL: "Missed call",
  INBOUND_SMS: "Text",
  WEB_FORM: "Web form",
  MANUAL: "Manual",
  API: "API",
  IMPORT: "Import",
  REFERRAL: "Referral",
  OTHER: "Other",
};

export { formatPhone, normalizePhone } from "./phone";
