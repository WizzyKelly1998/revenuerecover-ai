"use client";

import * as React from "react";
import { BookOpen, FileUp, Plus, Trash2 } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { api, apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { formatMoney } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Select, Switch, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

interface Entry { id: string; type: string; title: string; content: string; priceMinCents: number | null; priceMaxCents: number | null; enabled: boolean }
interface Doc { id: string; filename: string; mimeType: string; sizeBytes: number; status: string; error: string | null; createdAt: string }
const TYPES: Record<string, string> = { SERVICE: "Service", PRICING: "Pricing range", FAQ: "FAQ", POLICY: "Policy", SERVICE_AREA: "Service area note", BUSINESS_INFO: "Business info" };

export function KnowledgeSettings({ canManage, embedded, onChanged }: { canManage: boolean; embedded?: boolean; onChanged?: () => void }) {
  const toast = useToast();
  const [poll, setPoll] = React.useState<number | undefined>(undefined);
  const { data, refetch } = useApi<{ entries: Entry[]; documents: Doc[] }>("/api/v1/knowledge", { pollMs: poll });
  const processing = Boolean(data?.documents.some((d) => d.status === "PROCESSING"));
  React.useEffect(() => {
    setPoll(processing ? 3000 : undefined);
  }, [processing]);
  const [editing, setEditing] = React.useState<Entry | "new" | null>(null);
  const [f, setF] = React.useState({ type: "SERVICE", title: "", content: "", min: "", max: "" });
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (editing === "new") setF({ type: "SERVICE", title: "", content: "", min: "", max: "" });
    else if (editing) setF({ type: editing.type, title: editing.title, content: editing.content, min: editing.priceMinCents != null ? String(editing.priceMinCents / 100) : "", max: editing.priceMaxCents != null ? String(editing.priceMaxCents / 100) : "" });
  }, [editing]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { type: f.type, title: f.title, content: f.content, priceMinCents: f.type === "PRICING" && f.min ? Math.round(Number(f.min) * 100) : null, priceMaxCents: f.type === "PRICING" && f.max ? Math.round(Number(f.max) * 100) : null };
      if (editing === "new") await apiPost("/api/v1/knowledge", body);
      else if (editing) await apiPatch(`/api/v1/knowledge/${editing.id}`, body);
      toast.success("Saved");
      setEditing(null);
      refetch();
      onChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    try {
      await api("/api/v1/knowledge/documents", { formData: fd });
      toast.success("Document uploaded", "We are extracting the text now.");
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Upload failed");
    }
  }
  const grouped = Object.keys(TYPES).map((t) => ({ type: t, items: data?.entries.filter((e) => e.type === t) ?? [] }));

  return (
    <>
      <Card>
        <CardHeader title="Knowledge base" description="Facts the assistant may use. It answers only from here; anything else goes to a person." action={canManage ? <Button size="sm" onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add entry</Button> : null} />
        <CardBody className="space-y-5">
          {!data ? <div className="skeleton h-32" /> : !data.entries.length ? <EmptyState icon={<BookOpen className="h-5 w-5" />} title="Nothing here yet" description="Add your services, a pricing range or two, and the questions customers always ask." action={canManage ? <Button variant="secondary" onClick={() => setEditing("new")}>Add your first entry</Button> : null} /> : grouped.filter((g) => g.items.length).map((g) => (
            <div key={g.type}>
              <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">{TYPES[g.type]}</p>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {g.items.map((e) => (
                  <li key={e.id} className="flex items-start gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-medium">{e.title}{e.type === "PRICING" && e.priceMinCents != null && e.priceMaxCents != null ? <Badge tone="signal" className="ml-2">{formatMoney(e.priceMinCents)} – {formatMoney(e.priceMaxCents)}</Badge> : null}</p>
                      <p className="line-clamp-2 text-[12.5px] text-fg-muted">{e.content}</p>
                    </div>
                    {canManage ? <><Switch checked={e.enabled} onChange={(v) => apiPatch(`/api/v1/knowledge/${e.id}`, { enabled: v }).then(refetch)} label="Enabled" /><Button size="sm" variant="ghost" onClick={() => setEditing(e)}>Edit</Button><Button size="icon" variant="ghost" onClick={() => apiDelete(`/api/v1/knowledge/${e.id}`).then(refetch)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button></> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </CardBody>
      </Card>

      {!embedded ? (
        <Card>
          <CardHeader title="Documents" description="Upload price sheets, FAQs or policies as .txt, .md or .pdf (5 MB max). Text is extracted and searched by the assistant." action={canManage ? <><input ref={fileRef} type="file" accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /><Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><FileUp className="h-4 w-4" /> Upload</Button></> : null} />
          <CardBody>
            {!data?.documents.length ? <p className="text-sm text-fg-muted">No documents yet. Plain text files give the best results.</p> : (
              <ul className="divide-y divide-border">
                {data.documents.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 py-2 text-[13px]">
                    <span className="flex-1 truncate">{d.filename} <span className="text-fg-subtle">· {(d.sizeBytes / 1024).toFixed(0)} KB</span></span>
                    <Badge tone={d.status === "READY" ? "signal" : d.status === "FAILED" ? "rose" : "amber"}>{d.status.toLowerCase()}</Badge>
                    {d.error ? <span className="text-[12px] text-rose">{d.error}</span> : null}
                    {canManage ? <button onClick={() => apiDelete(`/api/v1/knowledge/documents/${d.id}`).then(refetch)} className="text-fg-subtle hover:text-rose" aria-label="Delete document"><Trash2 className="h-3.5 w-3.5" /></button> : null}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      ) : null}

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add knowledge" : "Edit entry"} footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button form="kb-form" type="submit" loading={busy}>Save</Button></>}>
        <form id="kb-form" onSubmit={save} className="space-y-4">
          <Field label="Type" htmlFor="kb-type"><Select id="kb-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label={f.type === "FAQ" ? "Question" : "Title"} htmlFor="kb-title"><Input id="kb-title" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={f.type === "PRICING" ? "Diagnostic visit" : f.type === "FAQ" ? "Do you offer financing?" : "AC repair"} /></Field>
          {f.type === "PRICING" ? <div className="grid grid-cols-2 gap-4"><Field label="Minimum (USD)" htmlFor="kb-min"><Input id="kb-min" type="number" min={0} required value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field><Field label="Maximum (USD)" htmlFor="kb-max"><Input id="kb-max" type="number" min={0} required value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field></div> : null}
          <Field label={f.type === "FAQ" ? "Answer" : "Details"} htmlFor="kb-content"><Textarea id="kb-content" required value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} className="min-h-[96px]" placeholder={f.type === "PRICING" ? "Waived if you go ahead with the repair the same day." : ""} /></Field>
        </form>
      </Dialog>
    </>
  );
}
