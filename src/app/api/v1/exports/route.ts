import { withApi } from "@/lib/api/handler";
import { exportSchema } from "@/lib/api/schemas";
import { requestExport } from "@/services/export.service";

export const POST = withApi({ permission: "exports:run", body: exportSchema }, async ({ tenant, body }) => requestExport(tenant(), body.kind));
