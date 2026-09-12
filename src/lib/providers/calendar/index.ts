/**
 * Calendar adapter contract. The default "internal" calendar confirms immediately (the appointment
 * table is the source of truth). Google/Outlook/FSM calendars can be added by implementing this
 * interface; until then, integrations UI shows them as SETUP_REQUIRED rather than pretending.
 */
export interface CalendarProvider {
  readonly name: string;
  proposeSlots(opts: { organizationId: string; from: Date; days: number; slotMinutes: number; leadTimeHours: number; businessHours: import("@/db/schema/organizations").BusinessHours | null; timeZone: string; existing: Array<{ startsAt: Date; endsAt: Date }> }): Array<{ startsAt: Date; endsAt: Date }>;
  confirm(opts: { organizationId: string; appointmentId: string; startsAt: Date; endsAt: Date; title: string }): Promise<{ eventId: string }>;
  cancel(opts: { organizationId: string; eventId: string }): Promise<void>;
}

import { localParts } from "@/lib/automation/quiet-hours";

class InternalCalendar implements CalendarProvider {
  readonly name = "internal";

  proposeSlots(opts: Parameters<CalendarProvider["proposeSlots"]>[0]) {
    const out: Array<{ startsAt: Date; endsAt: Date }> = [];
    const earliest = opts.from.getTime() + opts.leadTimeHours * 3_600_000;
    const stepMs = opts.slotMinutes * 60_000;
    // Walk in 30-minute increments across the window; keep slots that fall inside business hours
    // and do not overlap existing appointments. Cap at 12 candidates.
    const end = opts.from.getTime() + opts.days * 86_400_000;
    for (let t = Math.ceil(earliest / 1_800_000) * 1_800_000; t < end && out.length < 12; t += 1_800_000) {
      const start = new Date(t);
      const finish = new Date(t + stepMs);
      if (!inHours(start, finish, opts)) continue;
      if (opts.existing.some((e) => e.startsAt < finish && e.endsAt > start)) continue;
      // Space suggestions out: at most 3 per day.
      const sameDay = out.filter((s) => localParts(s.startsAt, opts.timeZone).day === localParts(start, opts.timeZone).day && Math.abs(s.startsAt.getTime() - start.getTime()) < 86_400_000);
      if (sameDay.length >= 3) continue;
      if (out.length && start.getTime() - out[out.length - 1].startsAt.getTime() < stepMs) continue;
      out.push({ startsAt: start, endsAt: finish });
    }
    return out;
  }

  async confirm(opts: { appointmentId: string }) {
    return { eventId: `internal:${opts.appointmentId}` };
  }

  async cancel() {
    /* nothing to release */
  }
}

function inHours(start: Date, end: Date, opts: Parameters<CalendarProvider["proposeSlots"]>[0]): boolean {
  if (!opts.businessHours) {
    const { minutes } = localParts(start, opts.timeZone);
    return minutes >= 8 * 60 && minutes + opts.slotMinutes <= 17 * 60;
  }
  const s = localParts(start, opts.timeZone);
  const h = opts.businessHours[s.day];
  if (!h || h.closed) return false;
  const toMin = (x: string) => Number(x.split(":")[0]) * 60 + Number(x.split(":")[1]);
  return s.minutes >= toMin(h.open) && s.minutes + (end.getTime() - start.getTime()) / 60_000 <= toMin(h.close);
}

const internal = new InternalCalendar();

export function getCalendarProvider(): CalendarProvider {
  return internal;
}
