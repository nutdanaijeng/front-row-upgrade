/**
 * Normalisation helpers. Each returns `null` when the value is not "meaningful",
 * so empty or placeholder values never connect two accounts.
 */

const PLACEHOLDERS = new Set([
  "", "-", "--", "n/a", "na", "none", "null", "undefined", "unknown", "nil", "0",
]);

/**
 * "081-234-5678", "081 234 5678", "0812345678", "+66 81 234 5678" → "0812345678".
 * Returns null for empty values, too-short numbers and fillers like 0000000000.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let digits = String(raw).replace(/\D/g, "");
  // Thai country code: +66 81... → 081...
  if (digits.startsWith("66") && digits.length === 11) digits = "0" + digits.slice(2);
  if (digits.length < 9 || digits.length > 15) return null;
  if (/^(\d)\1+$/.test(digits)) return null; // 0000000000, 1111111111 ...
  return digits;
}

/** Device id: trimmed, case-insensitive. */
export function normalizeDeviceId(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const v = String(raw).trim().toLowerCase();
  return PLACEHOLDERS.has(v) ? null : v;
}

/** Payment account: ignore spaces/dashes and case ("1234-5678" == "1234 5678"). */
export function normalizePaymentAccount(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const v = String(raw).trim().toLowerCase();
  if (PLACEHOLDERS.has(v)) return null;
  const compact = v.replace(/[\s-]/g, "");
  return compact.length === 0 || PLACEHOLDERS.has(compact) ? null : compact;
}

/**
 * Ticket value: accepts finite numbers and numeric strings ("1500", " 1,500.50 ").
 * Returns null when the value is missing, not a number, zero or negative.
 */
export function parseTicketValue(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  let n: number;
  if (typeof raw === "number") {
    n = raw;
  } else {
    const s = String(raw).trim().replace(/,/g, "");
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    n = Number(s);
  }
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Parse an ISO date string to epoch ms, or null if invalid. */
export function parseTime(raw: string | null | undefined): number | null {
  if (raw == null || raw === "") return null;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : t;
}

/** Non-negative finite number, otherwise 0. */
export function safeCount(raw: number | null | undefined): number {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/** 0812345678 → 081-***-5678 (do not leak full phone numbers in the UI). */
export function maskPhone(phone: string): string {
  if (phone.length < 7) return phone;
  return `${phone.slice(0, 3)}-***-${phone.slice(-4)}`;
}

/** Show only the last 4 characters of a payment account. */
export function maskPayment(account: string): string {
  return account.length <= 4 ? account : `••••${account.slice(-4)}`;
}
