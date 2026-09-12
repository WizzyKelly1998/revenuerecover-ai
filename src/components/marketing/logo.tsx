import { useId } from "react";

export function Logo({ className = "h-7 w-7", dark = false }: { className?: string; dark?: boolean }) {
  // Unique gradient id per instance: a shared id resolves to the first copy in the document, which
  // may be display:none (e.g. the hidden auth side panel), and then the visible logo paints nothing.
  const id = `rr-g-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden fill="none">
      <defs>
        <linearGradient id={id} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#34d399" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="28" height="28" rx="8" fill={dark ? "#0d1220" : `url(#${id})`} />
      {/* A call arc that turns into an upward revenue line. */}
      <path d="M9 21c0-5 2-9 5-9 2 0 2.5 3 4.5 3 2.5 0 3.5-4 5.5-6" stroke={dark ? `url(#${id})` : "white"} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20.5 9H24v3.5" stroke={dark ? `url(#${id})` : "white"} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
