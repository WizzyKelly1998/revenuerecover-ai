"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Client-side visibility only; server logs carry the stack via the request id.
    console.error("page error", error.digest ?? error.message);
  }, [error]);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">Something went wrong</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">We hit an error loading this page.</h1>
      <p className="mt-2 max-w-sm text-[14.5px] text-fg-muted">It has been logged{error.digest ? ` (reference ${error.digest})` : ""}. Try again, or head back to the dashboard.</p>
      <div className="mt-6 flex gap-3">
        <button onClick={reset} className="rounded-xl bg-fg px-4 py-2.5 text-sm font-medium text-bg-elevated">Try again</button>
        <Link href="/app" className="rounded-xl border border-border px-4 py-2.5 text-sm font-medium">Dashboard</Link>
      </div>
    </div>
  );
}
