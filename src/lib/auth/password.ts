import { hash, verify } from "@node-rs/argon2";

const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "123456789",
  "1234567890",
  "qwertyuiop",
  "letmein123",
  "welcome123",
  "iloveyou1",
  "admin12345",
  "changeme123",
]);

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;

export function validatePasswordStrength(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return "That password is too common.";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return "Mix letters and numbers.";
  return null;
}

// argon2id, 64 MiB memory, 3 iterations, parallelism 1 (OWASP 2024 guidance).
const OPTIONS = { memoryCost: 65536, timeCost: 3, parallelism: 1 };

export async function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password, OPTIONS);
  } catch {
    return false;
  }
}
