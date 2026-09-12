"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiDelete, apiPatch, apiPost, ApiError } from "@/lib/client/api";
import { formatDateTime } from "@/lib/utils";
import { Badge, Card, CardBody, CardHeader, Dialog, Field, Input, Switch } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

interface Me { user: { firstName: string; lastName: string; email: string; phone: string | null; mfaEnabled: boolean; notificationPreferences: { email: boolean; sms: boolean; inApp: boolean } }; auth?: { hasPassword: boolean; providers: Array<{ provider: string; email: string | null }> }; role: string | null; organization: { isDemo: boolean } | null }

/* ---------------------------------------------------------------- Profile */
export function ProfileSettings() {
  const toast = useToast();
  const { data, refetch } = useApi<Me>("/api/auth/me");
  const [f, setF] = React.useState({ firstName: "", lastName: "", phone: "" });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (data) setF({ firstName: data.user.firstName, lastName: data.user.lastName, phone: data.user.phone ?? "" });
  }, [data]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPatch("/api/auth/me", { firstName: f.firstName, lastName: f.lastName, phone: f.phone || null });
      toast.success("Profile saved");
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader title="Your profile" description="Your mobile number is where SMS alerts for new leads go." />
      <CardBody>
        <form onSubmit={save} className="grid max-w-xl gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="p-first"><Input id="p-first" value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} required /></Field>
          <Field label="Last name" htmlFor="p-last"><Input id="p-last" value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} required /></Field>
          <Field label="Email" htmlFor="p-email" className="sm:col-span-2"><Input id="p-email" value={data?.user.email ?? ""} disabled /></Field>
          <Field label="Mobile phone" hint="for SMS alerts" htmlFor="p-phone" className="sm:col-span-2"><Input id="p-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="(512) 555-0100" /></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={busy}>Save profile</Button></div>
        </form>
      </CardBody>
    </Card>
  );
}

/* ---------------------------------------------------------------- Security */
export function SecuritySettings() {
  const toast = useToast();
  const router = useRouter();
  const me = useApi<Me>("/api/auth/me");
  const sessions = useApi<Array<{ id: string; ipAddress: string | null; createdAt: string; lastSeenAt: string; revokedAt: string | null; current: boolean; mfaVerifiedAt: string | null }>>("/api/auth/sessions");
  const [pw, setPw] = React.useState({ currentPassword: "", newPassword: "" });
  const [busy, setBusy] = React.useState(false);
  const [enroll, setEnroll] = React.useState<{ otpauthUrl: string; secret: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [recovery, setRecovery] = React.useState<string[] | null>(null);
  const [disable, setDisable] = React.useState(false);
  const [disablePw, setDisablePw] = React.useState("");

  const hasPassword = me.data?.auth?.hasPassword ?? true;
  const google = me.data?.auth?.providers.find((p) => p.provider === "google");

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/auth/change-password", hasPassword ? pw : { ...pw, currentPassword: "-" });
      toast.success(hasPassword ? "Password changed" : "Password set", "Other sessions have been signed out.");
      setPw({ currentPassword: "", newPassword: "" });
      sessions.refetch();
      me.refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not change password");
    } finally {
      setBusy(false);
    }
  }
  async function startEnroll() {
    try {
      setEnroll(await apiPost("/api/auth/mfa-enroll"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not start setup");
    }
  }
  async function confirmEnroll(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await apiPost<{ recoveryCodes: string[] }>("/api/auth/mfa-confirm", { code });
      setRecovery(r.recoveryCodes);
      setEnroll(null);
      setCode("");
      me.refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Invalid code");
    }
  }
  async function doDisable(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost("/api/auth/mfa-disable", { password: disablePw });
      toast.success("Two-factor authentication disabled");
      setDisable(false);
      setDisablePw("");
      me.refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not disable");
    }
  }
  async function signOutAll() {
    await apiPost("/api/auth/logout-all");
    toast.success("Signed out everywhere else");
    sessions.refetch();
  }

  return (
    <>
      <Card>
        <CardHeader title="Two-factor authentication" description="Adds a 6-digit code from an authenticator app at sign-in." action={me.data?.user.mfaEnabled ? <Badge tone="signal" dot>Enabled</Badge> : <Badge tone="neutral">Off</Badge>} />
        <CardBody>
          {me.data?.user.mfaEnabled ? (
            <Button variant="secondary" onClick={() => setDisable(true)}>Disable two-factor</Button>
          ) : enroll ? (
            <form onSubmit={confirmEnroll} className="max-w-md space-y-3">
              <p className="text-sm text-fg-muted">Scan this in Google Authenticator, 1Password or Authy, then enter the 6-digit code.</p>
              <div className="rounded-xl border border-border bg-bg-subtle p-3">
                <QrCode value={enroll.otpauthUrl} />
                <p className="mt-2 break-all text-center font-mono text-[12px] text-fg-muted">{enroll.secret}</p>
              </div>
              <Field label="Code" htmlFor="mfa-code"><Input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></Field>
              <div className="flex gap-2"><Button type="submit"><ShieldCheck className="h-4 w-4" /> Turn on</Button><Button type="button" variant="ghost" onClick={() => setEnroll(null)}>Cancel</Button></div>
            </form>
          ) : (
            <Button onClick={startEnroll}><Smartphone className="h-4 w-4" /> Set up two-factor</Button>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={hasPassword ? "Change password" : "Set a password"} description={google ? `Google sign-in is connected (${google.email ?? me.data?.user.email}).${hasPassword ? "" : " Add a password to also sign in with email, or to turn off two-factor later."}` : undefined} />
        <CardBody>
          <form onSubmit={changePassword} className="grid max-w-xl gap-4 sm:grid-cols-2">
            {hasPassword ? <Field label="Current password" htmlFor="cp-cur"><Input id="cp-cur" type="password" autoComplete="current-password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field> : null}
            <Field label="New password" hint="10+ chars, letters and numbers" htmlFor="cp-new"><Input id="cp-new" type="password" autoComplete="new-password" required minLength={10} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Button type="submit" variant="secondary" loading={busy}><KeyRound className="h-4 w-4" /> {hasPassword ? "Update password" : "Set password"}</Button></div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Active sessions" description="Devices currently signed in to your account." action={<Button size="sm" variant="secondary" onClick={signOutAll}>Sign out everywhere else</Button>} />
        <CardBody>
          <ul className="divide-y divide-border">
            {sessions.data?.filter((s) => !s.revokedAt).map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2 text-[13px]">
                <span>{s.ipAddress ?? "unknown IP"}{s.current ? <Badge tone="signal" className="ml-2">This device</Badge> : null}</span>
                <span className="text-fg-subtle">Last active {formatDateTime(s.lastSeenAt)} · since {formatDateTime(s.createdAt)}</span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <Dialog open={Boolean(recovery)} onClose={() => setRecovery(null)} title="Save your recovery codes" description="Each code works once if you lose your phone. Store them somewhere safe — they will not be shown again." size="sm" footer={<Button onClick={() => setRecovery(null)}>I saved them</Button>}>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-bg-subtle p-3 font-mono text-[13px]">{recovery?.map((c) => <span key={c}>{c}</span>)}</div>
      </Dialog>
      <Dialog open={disable} onClose={() => setDisable(false)} title="Disable two-factor?" size="sm" footer={<><Button variant="ghost" onClick={() => setDisable(false)}>Cancel</Button><Button form="mfa-off" type="submit" variant="danger">Disable</Button></>}>
        <form id="mfa-off" onSubmit={doDisable}><Field label="Confirm your password" htmlFor="mfa-off-pw"><Input id="mfa-off-pw" type="password" autoComplete="current-password" required value={disablePw} onChange={(e) => setDisablePw(e.target.value)} /></Field></form>
      </Dialog>
      <span className="hidden">{router ? "" : ""}</span>
    </>
  );
}

/** Dependency-free QR renderer for otpauth URIs (byte mode, error level L). */
export function QrCode({ value, size = 168 }: { value: string; size?: number }) {
  const [svg, setSvg] = React.useState<string | null>(null);
  React.useEffect(() => {
    let alive = true;
    import("@/lib/client/qr").then(({ renderQrSvg }) => alive && setSvg(renderQrSvg(value, size))).catch(() => setSvg(null));
    return () => {
      alive = false;
    };
  }, [value, size]);
  if (!svg) return <div className="mx-auto skeleton" style={{ width: size, height: size }} />;
  return <div className="mx-auto bg-white p-2" style={{ width: size + 16 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/* ---------------------------------------------------------------- Notifications */
export function NotificationSettings() {
  const toast = useToast();
  const { data, refetch } = useApi<Me>("/api/auth/me");
  const prefs = data?.user.notificationPreferences ?? { email: true, sms: true, inApp: true };
  async function set(patch: Partial<typeof prefs>) {
    try {
      await apiPatch("/api/v1/notifications", { ...prefs, ...patch });
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save");
    }
  }
  const rows: Array<{ key: keyof typeof prefs; label: string; hint: string }> = [
    { key: "inApp", label: "In-app", hint: "Bell icon and dashboard alerts." },
    { key: "email", label: "Email", hint: "New leads, handoffs, billing and security alerts." },
    { key: "sms", label: "Text message", hint: "Sent from your business number to the mobile on your profile. Real SMS only once a number is connected." },
  ];
  return (
    <Card>
      <CardHeader title="How you want to be notified" description="Team-wide rules live in Automations; these are your personal channels." />
      <CardBody className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center justify-between py-3">
            <div><p className="text-[14px] font-medium">{r.label}</p><p className="text-[12.5px] text-fg-muted">{r.hint}</p></div>
            <Switch checked={prefs[r.key]} onChange={(v) => set({ [r.key]: v })} label={r.label} />
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

export { apiDelete };
