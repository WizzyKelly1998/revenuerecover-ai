"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, MailCheck, ShieldCheck } from "lucide-react";
import { apiPost, ApiError } from "@/lib/client/api";
import { Field, Input } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Logo } from "@/components/marketing/logo";

export function AuthFrame({ title, subtitle, children, footer }: { title: string; subtitle?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <div className="hidden w-[46%] flex-col justify-between border-r border-border bg-ink p-10 text-ink-fg lg:flex">
        <Link href="/" className="flex items-center gap-2"><Logo /><span className="font-semibold">RevenueRecover</span></Link>
        <div className="max-w-md">
          <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-ink-fg-muted">Serious revenue infrastructure</p>
          <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.02em]">Every missed call becomes a text within seconds. Every quiet lead gets followed up. Every estimate gets chased.</h2>
          <ul className="mt-6 space-y-2 text-[14px] text-ink-fg-muted">
            {["Your phone rings first — always", "Two-way assistant that never makes promises you did not approve", "Take over any conversation with one tap"].map((t) => <li key={t} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-signal" />{t}</li>)}
          </ul>
        </div>
        <p className="text-[12px] text-ink-fg-muted">Built for HVAC, plumbing, roofing, electrical and home-service companies across the U.S.</p>
      </div>
      <div className="flex flex-1 flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <Link href="/" className="mb-8 flex items-center gap-2 lg:hidden"><Logo /><span className="font-semibold">RevenueRecover</span></Link>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-fg-muted">{subtitle}</p> : null}
          <div className="mt-6">{children}</div>
          {footer ? <div className="mt-6 text-center text-sm text-fg-muted">{footer}</div> : null}
        </div>
      </div>
    </div>
  );
}

const OAUTH_ERRORS: Record<string, string> = {
  google_unavailable: "Google sign-in isn't set up on this server yet. Use your email and password, or ask the administrator to add Google credentials (docs/GOOGLE_AUTH.md).",
  google_denied: "Google sign-in was cancelled.",
  google_state: "That Google sign-in link expired or was already used. Please try again.",
  google_refused: "We couldn't sign you in with that Google account. Make sure its email address is verified, or sign in with a password.",
  google_failed: "Google sign-in failed. Please try again in a moment.",
  rate_limited: "Too many sign-in attempts. Please wait 15 minutes and try again.",
};

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.62H1.29A11.97 11.97 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}

/** "Continue with Google" + divider. A plain link: the OAuth start is a top-level navigation. */
export function GoogleSignIn({ label, next }: { label: string; next?: string }) {
  const href = `/api/auth/google${next && next !== "/app" ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div className="space-y-4">
      <a
        href={href}
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-[10px] border border-border bg-bg-elevated text-sm font-medium text-fg shadow-sm transition-colors hover:border-border-strong hover:bg-bg-subtle focus:outline-none focus:ring-2 focus:ring-signal/25"
      >
        <GoogleMark /> {label}
      </a>
      <div className="flex items-center gap-3 text-[12px] uppercase tracking-[0.12em] text-fg-subtle" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const [f, setF] = React.useState({ email: "", password: "" });
  const [mfa, setMfa] = React.useState<{ token: string; code: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(() => {
    const code = params.get("error");
    return code ? (OAUTH_ERRORS[code] ?? "Sign-in failed. Please try again.") : null;
  });
  const next = params.get("next") && params.get("next")!.startsWith("/") ? params.get("next")! : "/app";

  // Google sign-in for an MFA-enabled account lands here with the pending token in the URL
  // fragment (never sent to the server). Pick it up and drop straight into the code prompt.
  React.useEffect(() => {
    const m = window.location.hash.match(/^#mfa=([^&]+)/);
    if (!m) return;
    setMfa({ token: decodeURIComponent(m[1]), code: "" });
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mfa) {
        await apiPost("/api/auth/mfa", { mfaToken: mfa.token, code: mfa.code });
      } else {
        const r = await apiPost<{ mfaRequired?: boolean; mfaToken?: string }>("/api/auth/login", f);
        if (r.mfaRequired && r.mfaToken) {
          setMfa({ token: r.mfaToken, code: "" });
          setBusy(false);
          return;
        }
      }
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed");
      if (err instanceof ApiError && err.status === 401 && mfa) setMfa({ ...mfa, code: "" });
      setBusy(false);
    }
  }

  return (
    <AuthFrame title={mfa ? "Enter your code" : "Welcome back"} subtitle={mfa ? "Open your authenticator app, or use a recovery code." : "Sign in to your dashboard."} footer={<>New here? <Link href="/signup" className="font-medium text-fg hover:underline">Create an account</Link></>}>
      {!mfa ? <div className="mb-4"><GoogleSignIn label="Continue with Google" next={next} /></div> : null}
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <p role="alert" className="rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{error}</p> : null}
        {mfa ? (
          <Field label="6-digit code" htmlFor="li-code"><Input id="li-code" inputMode="numeric" autoComplete="one-time-code" autoFocus value={mfa.code} onChange={(e) => setMfa({ ...mfa, code: e.target.value })} placeholder="123456" /></Field>
        ) : (
          <>
            <Field label="Email" htmlFor="li-email"><Input id="li-email" type="email" autoComplete="email" required autoFocus value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Password" htmlFor="li-pw"><Input id="li-pw" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
            <div className="text-right"><Link href="/forgot-password" className="text-[13px] text-fg-muted hover:text-fg">Forgot password?</Link></div>
          </>
        )}
        <Button type="submit" size="lg" className="w-full" loading={busy}>{mfa ? <><ShieldCheck className="h-4 w-4" /> Verify</> : <>Sign in <ArrowRight className="h-4 w-4" /></>}</Button>
      </form>
      <span className="hidden">{toast ? "" : ""}</span>
    </AuthFrame>
  );
}

export function SignupForm() {
  const router = useRouter();
  const [f, setF] = React.useState({ firstName: "", lastName: "", email: "", password: "", acceptTerms: false });
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string[]>>({});
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      await apiPost("/api/auth/signup", f);
      router.push("/verify-email");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        setError(err.message);
      }
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Start recovering revenue" subtitle="14-day free trial of the Business plan. No card required." footer={<>Already have an account? <Link href="/login" className="font-medium text-fg hover:underline">Sign in</Link></>}>
      <div className="mb-4"><GoogleSignIn label="Sign up with Google" /></div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && !Object.keys(errors).length ? <p role="alert" className="rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{error}</p> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" htmlFor="su-first" error={errors.firstName?.[0]}><Input id="su-first" autoComplete="given-name" required autoFocus value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} /></Field>
          <Field label="Last name" htmlFor="su-last" error={errors.lastName?.[0]}><Input id="su-last" autoComplete="family-name" required value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} /></Field>
        </div>
        <Field label="Work email" htmlFor="su-email" error={errors.email?.[0]}><Input id="su-email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-invalid={Boolean(errors.email)} /></Field>
        <Field label="Password" hint="10+ characters with a number" htmlFor="su-pw" error={errors.password?.[0]}><Input id="su-pw" type="password" autoComplete="new-password" required minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} aria-invalid={Boolean(errors.password)} /></Field>
        <label className="flex items-start gap-2 text-[13px] text-fg-muted"><input type="checkbox" required checked={f.acceptTerms} onChange={(e) => setF({ ...f, acceptTerms: e.target.checked })} className="mt-0.5 accent-[var(--signal)]" /><span>I agree to the <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.</span></label>
        {errors.acceptTerms ? <p className="text-[13px] text-rose">{errors.acceptTerms[0]}</p> : null}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create account <ArrowRight className="h-4 w-4" /></Button>
      </form>
    </AuthFrame>
  );
}

export function VerifyEmail({ token, alreadyVerified }: { token: string | null; alreadyVerified: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = React.useState<"idle" | "verifying" | "done" | "error">(token ? "verifying" : "idle");
  const [message, setMessage] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!token) return;
    apiPost("/api/auth/verify-email", { token })
      .then(() => {
        setState("done");
        setTimeout(() => {
          router.push("/app");
          router.refresh();
        }, 1200);
      })
      .catch((e) => {
        setState("error");
        setMessage(e instanceof ApiError ? e.message : "Verification failed");
      });
  }, [token, router]);
  async function resend() {
    try {
      await apiPost("/api/auth/resend-verification");
      toast.success("Email sent", "A fresh code and link are on the way.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not resend");
    }
  }
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await apiPost("/api/auth/verify-email-code", { code });
      setState("done");
      setTimeout(() => {
        router.push("/app");
        router.refresh();
      }, 900);
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : "Verification failed");
      setBusy(false);
    }
  }
  if (alreadyVerified && !token) {
    return <AuthFrame title="You are verified" subtitle="Your email is confirmed."><Button href="/app" size="lg" className="w-full">Go to dashboard <ArrowRight className="h-4 w-4" /></Button></AuthFrame>;
  }
  if (state === "done" || state === "verifying") {
    return (
      <AuthFrame title={state === "done" ? "Email confirmed" : "Check your email"} subtitle={state === "done" ? "Taking you to your dashboard…" : undefined}>
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-bg-elevated p-8 text-center">
          {state === "done" ? <CheckCircle2 className="h-10 w-10 text-signal" /> : <><MailCheck className="h-10 w-10 text-fg-subtle" /><p className="text-sm text-fg-muted">Verifying…</p></>}
        </div>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Check your email" subtitle="We sent you a 6-digit code. Enter it below, or tap the link in the email.">
      <form onSubmit={submitCode} className="space-y-4" noValidate>
        {message ? <p role="alert" className="rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{state === "error" ? `${message} Enter the code from the email instead.` : message}</p> : null}
        <Field label="Verification code" htmlFor="ve-code">
          <Input id="ve-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={7} autoFocus placeholder="123 456" value={code} onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} className="text-center text-[22px] font-semibold tracking-[0.35em] tnum" />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>Verify <ArrowRight className="h-4 w-4" /></Button>
      </form>
      <div className="mt-6 flex flex-col items-center gap-2 text-center text-[13px] text-fg-muted">
        <p>The code expires in 15 minutes. Didn&apos;t get it? Check spam, or</p>
        <Button variant="ghost" size="sm" onClick={resend}>Send a new code</Button>
      </div>
    </AuthFrame>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/auth/forgot-password", { email });
    } finally {
      setSent(true);
      setBusy(false);
    }
  }
  return (
    <AuthFrame title="Reset your password" subtitle={sent ? "If that email has an account, a reset link is on its way. It works for one hour." : "Enter your email and we will send a reset link."} footer={<Link href="/login" className="font-medium text-fg hover:underline">Back to sign in</Link>}>
      {!sent ? (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" htmlFor="fp-email"><Input id="fp-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>Send reset link</Button>
        </form>
      ) : <div className="rounded-2xl border border-border bg-bg-elevated p-8 text-center"><MailCheck className="mx-auto h-10 w-10 text-fg-subtle" /></div>}
    </AuthFrame>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiPost("/api/auth/reset-password", { token, password });
      router.push("/login?reset=1");
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors.password?.[0] ?? err.message) : "Could not reset password");
      setBusy(false);
    }
  }
  return (
    <AuthFrame title="Choose a new password" subtitle="All other sessions will be signed out.">
      <form onSubmit={submit} className="space-y-4">
        {error ? <p role="alert" className="rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{error}</p> : null}
        <Field label="New password" hint="10+ characters with a number" htmlFor="rp-pw"><Input id="rp-pw" type="password" autoComplete="new-password" required minLength={10} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
      </form>
    </AuthFrame>
  );
}

export function AcceptInvite({ token, signedIn, preview }: { token: string; signedIn: boolean; preview: { email: string; role: string; organizationName: string } | null }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  async function accept() {
    setBusy(true);
    try {
      await apiPost("/api/v1/invitations", { token });
      router.push("/app");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not accept");
      setBusy(false);
    }
  }
  if (!preview) return <AuthFrame title="Invitation not valid" subtitle="It may have expired or already been used. Ask your teammate to send a new one." footer={<Link href="/login" className="font-medium text-fg hover:underline">Sign in</Link>} />;
  return (
    <AuthFrame title={`Join ${preview.organizationName}`} subtitle={`You were invited as ${preview.role.toLowerCase()} using ${preview.email}.`}>
      {error ? <p role="alert" className="mb-3 rounded-lg border border-rose/30 bg-rose-soft px-3 py-2 text-[13px] text-rose">{error}</p> : null}
      {signedIn ? <Button size="lg" className="w-full" onClick={accept} loading={busy}>Accept invitation</Button> : (
        <div className="space-y-2">
          <Button size="lg" className="w-full" href={`/signup?invite=${encodeURIComponent(token)}&email=${encodeURIComponent(preview.email)}`}>Create an account</Button>
          <Button size="lg" variant="secondary" className="w-full" href={`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`}>I already have an account</Button>
        </div>
      )}
    </AuthFrame>
  );
}
