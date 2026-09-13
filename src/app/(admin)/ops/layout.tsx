export const metadata = { title: "Platform Ops", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Bare wrapper for the public admin pages (sign-in, accept invitation). The console shell lives in (console)/layout.tsx. */
export default function OpsRootLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
