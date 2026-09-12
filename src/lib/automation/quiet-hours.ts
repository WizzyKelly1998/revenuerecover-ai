import type { BusinessHours } from "@/db/schema/organizations";

type DayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

/** Local wall-clock parts for a timezone. */
export function localParts(date: Date, timeZone: string): { day: DayKey; minutes: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = get("weekday").toLowerCase().slice(0, 3) as DayKey;
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return { day: weekday, minutes: hour * 60 + minute };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** True when `date` is within the configured quiet window (e.g. 21:00 → 08:00). */
export function isQuietHours(date: Date, timeZone: string, start: string | null | undefined, end: string | null | undefined): boolean {
  if (!start || !end) return false;
  const { minutes } = localParts(date, timeZone);
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === e) return false;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

/** Next moment outside quiet hours (same timezone). Returns `date` if already outside. */
export function nextAllowedTime(date: Date, timeZone: string, start: string | null | undefined, end: string | null | undefined): Date {
  if (!isQuietHours(date, timeZone, start, end)) return date;
  // Step forward in 15-minute increments until we leave the window (max 24h).
  let t = date.getTime();
  for (let i = 0; i < 96; i++) {
    t += 15 * 60_000;
    if (!isQuietHours(new Date(t), timeZone, start, end)) return new Date(t);
  }
  return new Date(t);
}

export function isWithinBusinessHours(date: Date, timeZone: string, hours: BusinessHours | null | undefined): boolean {
  if (!hours) return true;
  const { day, minutes } = localParts(date, timeZone);
  const h = hours[day];
  if (!h || h.closed) return false;
  return minutes >= toMinutes(h.open) && minutes < toMinutes(h.close);
}
