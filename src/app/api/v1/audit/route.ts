import { z } from "zod";
import { withApi } from "@/lib/api/handler";
import { listAuditLogs } from "@/services/settings.service";

export const GET = withApi({ permission: "audit:read", query: z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }) }, async ({ tenant, query }) => listAuditLogs(tenant(), query.limit));
