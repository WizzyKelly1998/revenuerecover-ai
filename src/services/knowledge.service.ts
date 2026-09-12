import { and, asc, count, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { audit } from "@/lib/audit";
import { badRequest, notFound, planLimit } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { requirePermission, type TenantContext } from "@/lib/tenancy/context";
import { getPlanLimits } from "./billing.service";

export type KnowledgeType = (typeof schema.knowledgeEntryType.enumValues)[number];

export async function listKnowledge(ctx: TenantContext) {
  requirePermission(ctx, "knowledge:read");
  const db = await getDb();
  const [entries, documents] = await Promise.all([
    db.query.knowledgeEntries.findMany({ where: eq(schema.knowledgeEntries.organizationId, ctx.organizationId), orderBy: [asc(schema.knowledgeEntries.type), asc(schema.knowledgeEntries.sortOrder), asc(schema.knowledgeEntries.createdAt)] }),
    db.query.knowledgeDocuments.findMany({ where: eq(schema.knowledgeDocuments.organizationId, ctx.organizationId), columns: { id: true, filename: true, mimeType: true, sizeBytes: true, status: true, error: true, createdAt: true }, orderBy: [asc(schema.knowledgeDocuments.createdAt)] }),
  ]);
  return { entries, documents };
}

export interface KnowledgeEntryInput {
  type: KnowledgeType;
  title: string;
  content: string;
  priceMinCents?: number | null;
  priceMaxCents?: number | null;
  enabled?: boolean;
  sortOrder?: number;
}

export async function createKnowledgeEntry(ctx: TenantContext, input: KnowledgeEntryInput) {
  requirePermission(ctx, "knowledge:manage");
  const db = await getDb();
  const limits = await getPlanLimits(ctx.organizationId);
  const [{ n }] = await db.select({ n: count() }).from(schema.knowledgeEntries).where(eq(schema.knowledgeEntries.organizationId, ctx.organizationId));
  if (n >= limits.knowledgeEntries) throw planLimit(`Your plan allows ${limits.knowledgeEntries} knowledge entries.`);
  validatePricing(input);
  const [row] = await db.insert(schema.knowledgeEntries).values({ ...input, organizationId: ctx.organizationId }).returning();
  return row;
}

export async function updateKnowledgeEntry(ctx: TenantContext, id: string, input: Partial<KnowledgeEntryInput>) {
  requirePermission(ctx, "knowledge:manage");
  validatePricing(input);
  const db = await getDb();
  const [row] = await db
    .update(schema.knowledgeEntries)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(schema.knowledgeEntries.id, id), eq(schema.knowledgeEntries.organizationId, ctx.organizationId)))
    .returning();
  if (!row) throw notFound("Knowledge entry not found");
  return row;
}

export async function deleteKnowledgeEntry(ctx: TenantContext, id: string) {
  requirePermission(ctx, "knowledge:manage");
  const db = await getDb();
  const rows = await db.delete(schema.knowledgeEntries).where(and(eq(schema.knowledgeEntries.id, id), eq(schema.knowledgeEntries.organizationId, ctx.organizationId))).returning({ id: schema.knowledgeEntries.id });
  if (!rows.length) throw notFound("Knowledge entry not found");
}

function validatePricing(input: Partial<KnowledgeEntryInput>) {
  if (input.priceMinCents != null && input.priceMaxCents != null && input.priceMinCents > input.priceMaxCents) throw badRequest("Minimum price cannot exceed maximum price");
  if (input.type === "PRICING" && (input.priceMinCents == null || input.priceMaxCents == null)) throw badRequest("Pricing entries need a minimum and maximum so the assistant only quotes an approved range");
}

// ---------------------------------------------------------------------------------------------
// Documents (secure upload → background extraction → chunks)
// ---------------------------------------------------------------------------------------------

export const ALLOWED_DOC_TYPES: Record<string, string[]> = {
  "text/plain": [".txt"],
  "text/markdown": [".md"],
  "application/pdf": [".pdf"],
};
export const MAX_DOC_BYTES = 5 * 1024 * 1024;

function sniff(bytes: Uint8Array, declared: string): string | null {
  if (declared === "application/pdf") return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 ? "application/pdf" : null;
  // Text types: reject NUL bytes (binary masquerading as text).
  for (let i = 0; i < Math.min(bytes.length, 4096); i++) if (bytes[i] === 0) return null;
  return declared;
}

export async function uploadDocument(ctx: TenantContext, file: { filename: string; mimeType: string; bytes: Uint8Array }) {
  requirePermission(ctx, "knowledge:manage");
  if (file.bytes.byteLength > MAX_DOC_BYTES) throw badRequest("Documents must be 5 MB or smaller");
  const allowedExt = ALLOWED_DOC_TYPES[file.mimeType];
  const ext = file.filename.toLowerCase().slice(file.filename.lastIndexOf("."));
  if (!allowedExt || !allowedExt.includes(ext)) throw badRequest("Only .txt, .md and .pdf files are supported");
  const real = sniff(file.bytes, file.mimeType);
  if (!real) throw badRequest("File content does not match its type");
  const safeName = file.filename.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const db = await getDb();
  const [doc] = await db
    .insert(schema.knowledgeDocuments)
    .values({
      organizationId: ctx.organizationId,
      filename: safeName,
      mimeType: real,
      sizeBytes: file.bytes.byteLength,
      status: "PROCESSING",
      // Text is stored directly; PDFs keep the raw bytes base64 in extractedText until processed.
      extractedText: real === "application/pdf" ? Buffer.from(file.bytes).toString("base64") : Buffer.from(file.bytes).toString("utf8"),
    })
    .returning({ id: schema.knowledgeDocuments.id, filename: schema.knowledgeDocuments.filename, status: schema.knowledgeDocuments.status });
  await enqueue({ type: "knowledge.process-document", organizationId: ctx.organizationId, idempotencyKey: `doc:${doc.id}`, payload: { documentId: doc.id }, maxAttempts: 2 });
  await audit(ctx, "ai.config_updated", { resourceType: "knowledge_document", resourceId: doc.id, metadata: { filename: safeName } });
  return doc;
}

export async function deleteDocument(ctx: TenantContext, id: string) {
  requirePermission(ctx, "knowledge:manage");
  const db = await getDb();
  const rows = await db.delete(schema.knowledgeDocuments).where(and(eq(schema.knowledgeDocuments.id, id), eq(schema.knowledgeDocuments.organizationId, ctx.organizationId))).returning({ id: schema.knowledgeDocuments.id });
  if (!rows.length) throw notFound("Document not found");
}

/** Worker: extract text and chunk. PDFs use a minimal text extraction (streams with literal text). */
export async function processDocument(documentId: string) {
  const db = await getDb();
  const doc = await db.query.knowledgeDocuments.findFirst({ where: eq(schema.knowledgeDocuments.id, documentId) });
  if (!doc) return;
  try {
    let text = doc.extractedText ?? "";
    if (doc.mimeType === "application/pdf") text = extractPdfText(Buffer.from(text, "base64"));
    text = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) throw new Error("No readable text found in the document");
    const chunks = chunk(text, 700);
    await db.update(schema.knowledgeDocuments).set({ status: "READY", extractedText: text.slice(0, 200_000), chunks: chunks.slice(0, 200), updatedAt: new Date() }).where(eq(schema.knowledgeDocuments.id, doc.id));
  } catch (err) {
    await db.update(schema.knowledgeDocuments).set({ status: "FAILED", error: err instanceof Error ? err.message : "processing failed", extractedText: null, updatedAt: new Date() }).where(eq(schema.knowledgeDocuments.id, doc.id));
  }
}

function chunk(text: string, size: number): string[] {
  const paras = text.split(/\n\s*\n/);
  const out: string[] = [];
  let cur = "";
  for (const p of paras) {
    if ((cur + "\n\n" + p).length > size && cur) {
      out.push(cur.trim());
      cur = p;
    } else cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.flatMap((c) => (c.length <= size * 2 ? [c] : c.match(new RegExp(`[\\s\\S]{1,${size}}`, "g")) ?? []));
}

/** Best-effort PDF text extraction for uncompressed text objects. Compressed streams are skipped; users are told to upload .txt/.md for best results. */
export function extractPdfText(buf: Buffer): string {
  const raw = buf.toString("latin1");
  const parts: string[] = [];
  const re = /\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]]*)\]\s*TJ/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const token = m[0];
    const strings = token.match(/\((?:\\.|[^\\)])*\)/g) ?? [];
    parts.push(strings.map((s) => s.slice(1, -1).replace(/\\\(/g, "(").replace(/\\\)/g, ")").replace(/\\n/g, "\n")).join(""));
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
