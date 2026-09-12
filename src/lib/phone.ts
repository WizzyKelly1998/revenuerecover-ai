/**
 * Phone helpers. We only serve U.S. businesses, so normalisation targets NANP numbers, but any
 * already-valid E.164 string is accepted as-is.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (/^\+[1-9]\d{7,14}$/.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  if (m) return `(${m[1]}) ${m[2]}-${m[3]}`;
  return e164;
}

export function maskPhone(e164: string): string {
  return e164.replace(/\d(?=\d{4})/g, "•");
}
