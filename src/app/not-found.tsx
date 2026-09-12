import Link from "next/link";
import { Logo } from "@/components/marketing/logo";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink px-6 text-center text-ink-fg">
      <Logo className="h-10 w-10" />
      <p className="mt-6 text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-fg-muted">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.02em]">That page is not here.</h1>
      <p className="mt-3 max-w-sm text-[15px] text-ink-fg-muted">The link may be old, or the page moved. Nothing was lost on our side.</p>
      <div className="mt-6 flex gap-3">
        <Link href="/" className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-ink">Go home</Link>
        <Link href="/app" className="rounded-xl border border-ink-border px-4 py-2.5 text-sm font-medium">Open dashboard</Link>
      </div>
    </div>
  );
}
