import { z } from "zod";
import { withApi } from "@/lib/api/handler";
import { loadExport } from "@/services/export.service";

/** Signed, time-limited download. Still requires a session with exports:run in the same organization. */
export const GET = withApi({ permission: "exports:run", query: z.object({ exp: z.string().regex(/^\d+$/), sig: z.string().min(10) }) }, async ({ tenant, params, query }) => {
  const json = await loadExport(tenant(), params.id, query.exp, query.sig);
  return new Response(json, { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="revenuerecover-export-${params.id}.json"`, "cache-control": "no-store" } });
});
