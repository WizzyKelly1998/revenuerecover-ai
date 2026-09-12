import * as OTPAuth from "otpauth";
import { decrypt, encrypt, randomToken, sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";

export function generateTotpSecret(): { encrypted: string; base32: string } {
  const secret = new OTPAuth.Secret({ size: 20 });
  return { encrypted: encrypt(secret.base32), base32: secret.base32 };
}

export function otpauthUri(base32: string, accountLabel: string): string {
  const totp = new OTPAuth.TOTP({
    issuer: env().APP_NAME,
    label: accountLabel,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32),
  });
  return totp.toString();
}

/** Accepts the current window ±1 step (30 s) to tolerate clock drift. */
export function verifyTotp(encryptedSecret: string, code: string): boolean {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const totp = new OTPAuth.TOTP({
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(decrypt(encryptedSecret)),
  });
  return totp.validate({ token: clean, window: 1 }) !== null;
}

/** Test helper / CLI: produce the current code for a secret. */
export function currentTotp(base32: string): string {
  return new OTPAuth.TOTP({ algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(base32) }).generate();
}

export function generateRecoveryCodes(count = 10): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: count }, () => {
    const raw = randomToken(12).replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toLowerCase();
    return `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
  });
  return { plain, hashes: plain.map((c) => sha256(c)) };
}

/** Returns remaining hashes if the code matched, or null. */
export function consumeRecoveryCode(hashes: string[], code: string): string[] | null {
  const h = sha256(code.trim().toLowerCase());
  const idx = hashes.indexOf(h);
  if (idx === -1) return null;
  return hashes.filter((_, i) => i !== idx);
}
