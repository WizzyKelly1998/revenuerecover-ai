import { z } from "zod";
import { withApi } from "@/lib/api/handler";
import { notificationPrefsSchema } from "@/lib/api/schemas";
import { listNotifications, markNotificationsRead, unreadCount, updateNotificationPreferences } from "@/services/notification.service";

export const GET = withApi({ requireOrg: true, query: z.object({ unread: z.enum(["1", "0"]).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }) }, async ({ tenant, query }) => {
  const ctx = tenant();
  const [items, unread] = await Promise.all([listNotifications(ctx, { unreadOnly: query.unread === "1", limit: query.limit }), unreadCount(ctx)]);
  return { items, unread };
});

/** POST { ids?: string[] } marks read (all when omitted). PATCH updates delivery preferences. */
export const POST = withApi({ requireOrg: true, body: z.object({ ids: z.array(z.string().uuid()).max(200).optional() }) }, async ({ tenant, body }) => {
  await markNotificationsRead(tenant(), body.ids);
  return { ok: true };
});

export const PATCH = withApi({ requireOrg: true, body: notificationPrefsSchema }, async ({ tenant, body }) => {
  await updateNotificationPreferences(tenant(), body);
  return { ok: true };
});
