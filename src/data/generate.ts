import type { TicketQueueEntry } from "../core/types";

/** Small seeded PRNG so generated datasets are reproducible (randomness is only used for test data). */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates `count` entries. Roughly 8% reuse a phone, device or payment account of an
 * earlier entry (creating multi-account fan groups and chains) and ~10% are invalid in some way.
 */
export function generateEntries(count: number, now: Date, seed = 42): TicketQueueEntry[] {
  const rnd = mulberry32(seed);
  const nowMs = now.getTime();
  const show = new Date(nowMs + 2 * 3600_000).toISOString();
  const out: TicketQueueEntry[] = new Array(count);
  const pad = (n: number, w: number) => String(n).padStart(w, "0");

  for (let i = 0; i < count; i++) {
    let phone: string | null = `08${pad(Math.floor(rnd() * 1e8), 8)}`;
    let device: string | null = rnd() < 0.15 ? "" : `dev-${i}`;
    let payment: string | null = rnd() < 0.5 ? null : `acct-${i}`;

    if (i > 0 && rnd() < 0.08) {
      const j = Math.floor(rnd() * i);
      const other = out[j]!;
      const pick = rnd();
      if (pick < 0.34 && other.phoneNumber) {
        const d = other.phoneNumber.replace(/\D/g, "");
        phone = `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`; // same phone, different format
      } else if (pick < 0.67 && other.deviceId) device = other.deviceId;
      else if (other.paymentAccount) payment = other.paymentAccount;
    }

    const r = rnd();
    out[i] = {
      id: `E${pad(i, 7)}`,
      fanId: `F${pad(i, 7)}`,
      fanName: `Fan ${i}`,
      ticketValue: r < 0.02 ? 0 : r < 0.03 ? "n/a" : r < 0.5 ? String(500 + Math.floor(rnd() * 9500)) : 500 + Math.floor(rnd() * 9500),
      joinedQueueAt: new Date(nowMs - Math.floor(rnd() * 6 * 3600_000)).toISOString(),
      eventStartsAt: rnd() < 0.02 ? new Date(nowMs - 60_000).toISOString() : show,
      status: r > 0.97 ? "cancelled" : r > 0.95 ? "upgraded" : "waiting",
      loyaltyPoints: rnd() < 0.1 ? null : Math.floor(rnd() * 12_000),
      upgradesLast30Days: rnd() < 0.8 ? 0 : Math.floor(rnd() * 4),
      membership: r > 0.94 && r <= 0.95 ? "blocked" : rnd() < 0.1 ? "vip" : "regular",
      phoneNumber: phone,
      deviceId: device,
      paymentAccount: payment,
    };
  }
  return out;
}
