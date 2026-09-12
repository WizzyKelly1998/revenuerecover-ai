import { withApi } from "@/lib/api/handler";
import { badRequest } from "@/lib/errors";
import { MAX_DOC_BYTES, uploadDocument } from "@/services/knowledge.service";

/** POST multipart/form-data with a single `file` field (.txt, .md, .pdf ≤ 5 MB). */
export const POST = withApi({ permission: "knowledge:manage", maxBodyBytes: MAX_DOC_BYTES + 64 * 1024 }, async ({ tenant, req }) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("Attach a file in the `file` field");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return uploadDocument(tenant(), { filename: file.name, mimeType: file.type || "text/plain", bytes });
});
