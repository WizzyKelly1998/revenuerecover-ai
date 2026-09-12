import { z } from "zod";
import { withApi } from "@/lib/api/handler";
import { pageQuery } from "@/lib/api/schemas";
import { listCalls } from "@/services/call.service";

export const GET = withApi({ permission: "leads:read", query: pageQuery.extend({ status: z.enum(["MISSED", "ANSWERED"]).optional() }) }, async ({ tenant, query }) => listCalls(tenant(), query));
