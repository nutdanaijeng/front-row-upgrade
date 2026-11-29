import { describe, expect, it } from "vitest";
import { buildFrontRowUpgradeQueue } from "../src/core/buildFrontRowUpgradeQueue";
import { normalizePhone, parseTicketValue } from "../src/core/normalize";
import type { TicketQueueEntry } from "../src/core/types";
import { generateEntries } from "../src/data/generate";
import { SAMPLE_ENTRIES, SAMPLE_NOW } from "../src/data/sampleEntries";

const NOW = new Date("2026-12-05T18:00:00+07:00");
const SHOW = "2026-12-05T20:00:00+07:00";
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

let seq = 0;
function entry(overrides: Partial<TicketQueueEntry> = {}): TicketQueueEntry {
  seq++;
  return {
    id: `T${String(seq).padStart(3, "0")}`,
    fanId: `FAN${seq}`,
    fanName: `Fan ${seq}`,
    ticketValue: 3000,
    joinedQueueAt: minutesAgo(30),
    eventStartsAt: SHOW,
    status: "waiting",
    loyaltyPoints: 0,
    upgradesLast30Days: 0,
    membership: "regular",
    phoneNumber: null,
    deviceId: null,
    paymentAccount: null,
    ...overrides,
  };
}

/** A strong entry that would win if it were eligible. */
const strong = (o: Partial<TicketQueueEntry> = {}) =>
  entry({ joinedQueueAt: minutesAgo(300), loyaltyPoints: 10_000, ticketValue: 20_000, membership: "vip", ...o });

const run = (entries: TicketQueueEntry[], now = NOW, modes = {}) =>
  buildFrontRowUpgradeQueue(entries, now, { modes });

const excludedReasonOf = (r: ReturnType<typeof run>, id: string) =>
  r.excludedEntries.find((e) => e.entry.id === id)?.reasons;

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

function shuffled<T>(arr: readonly T[], seed: number): T[] {
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

describe("required rules", () => {
  it("1. cancelled entries cannot win and are listed with a reason", () => {
    const best = strong({ status: "cancelled" });
    const normal = entry();
    const r = run([best, normal]);
    expect(r.winner?.entry.id).toBe(normal.id);
    expect(excludedReasonOf(r, best.id)).toContain("Cancelled entry");
  });

  it("2. entries whose concert has already started cannot win (boundary: start time == now)", () => {
    const started = strong({ eventStartsAt: minutesAgo(1) });
    const startsNow = strong({ eventStartsAt: NOW.toISOString() });
    const normal = entry();
    const r = run([started, startsNow, normal]);
    expect(r.winner?.entry.id).toBe(normal.id);
    expect(excludedReasonOf(r, started.id)).toContain("Concert has already started");
    expect(excludedReasonOf(r, startsNow.id)).toContain("Concert has already started");
  });

  it("3. blocked fans cannot win", () => {
    const blocked = strong({ membership: "blocked" });
    const normal = entry();
    const r = run([blocked, normal]);
    expect(r.winner?.entry.id).toBe(normal.id);
    expect(excludedReasonOf(r, blocked.id)).toContain("Blocked fan");
  });

  it("4. invalid, zero, negative or missing ticket values cannot win", () => {
    const bad = [
      strong({ ticketValue: 0 }),
      strong({ ticketValue: "0" }),
      strong({ ticketValue: -100 }),
      strong({ ticketValue: "abc" }),
      strong({ ticketValue: null }),
      strong({ ticketValue: "" }),
      strong({ ticketValue: Number.NaN }),
      strong({ ticketValue: Number.POSITIVE_INFINITY }),
    ];
    const normal = entry({ ticketValue: "1500" });
    const r = run([...bad, normal]);
    expect(r.winner?.entry.id).toBe(normal.id);
    expect(r.excludedEntries).toHaveLength(bad.length);
    expect(excludedReasonOf(r, bad[0]!.id)).toContain("Ticket value is zero");
    expect(excludedReasonOf(r, bad[2]!.id)).toContain("Ticket value is negative");
    expect(excludedReasonOf(r, bad[3]!.id)).toContain("Invalid ticket value");
  });

  it("5. different phone formatting connects entries", () => {
    const a = entry({ phoneNumber: "081-234-5678" });
    const b = entry({ phoneNumber: "081 234 5678" });
    const c = entry({ phoneNumber: " 0812345678" });
    const d = entry({ phoneNumber: "+66 81 234 5678" });
    const r = run([a, b, c, d]);
    expect(r.fanGroups).toHaveLength(1);
    expect(r.fanGroups[0]!.entries.map((e) => e.id)).toEqual([a.id, b.id, c.id, d.id]);
    expect(r.fanGroups[0]!.connectionReasons[0]).toMatch(/Same phone number \(081-\*\*\*-5678\)/);
  });

  it("6. indirect connections create one fan group (A–phone–B–device–C)", () => {
    const a = entry({ phoneNumber: "0811111111" });
    const b = entry({ phoneNumber: "081-111-1111", deviceId: "device-x" });
    const c = entry({ deviceId: "DEVICE-X" });
    const unrelated = entry({ phoneNumber: "0899999990" });
    const r = run([c, unrelated, a, b]);
    const group = r.fanGroups.find((g) => g.entries.some((e) => e.id === a.id))!;
    expect(group.entries.map((e) => e.id).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(group.connectionReasons).toHaveLength(2);
    expect(r.fanGroups).toHaveLength(2);
  });

  it("7. the same input always gives the same result, regardless of input order", () => {
    const first = run(SAMPLE_ENTRIES, new Date(SAMPLE_NOW));
    const firstJson = JSON.stringify(first); // includes every reason and score breakdown
    for (let i = 0; i < 5; i++) {
      expect(JSON.stringify(run(SAMPLE_ENTRIES, new Date(SAMPLE_NOW)))).toBe(firstJson);
      const shuffledResult = run(shuffled(SAMPLE_ENTRIES, i + 1), new Date(SAMPLE_NOW));
      expect(shuffledResult.winner?.entry.id).toBe(first.winner?.entry.id);
      expect(shuffledResult.candidates.map((c) => c.entry.id)).toEqual(first.candidates.map((c) => c.entry.id));
      expect(shuffledResult.fanGroups.map((g) => g.id)).toEqual(first.fanGroups.map((g) => g.id));
      expect(shuffledResult.winner?.reasons).toEqual(first.winner?.reasons);
    }
  });
});

describe("fairness", () => {
  it("a fan group with many linked accounts gets exactly one candidate", () => {
    const multi = Array.from({ length: 20 }, (_, i) =>
      entry({ deviceId: "farm-device", joinedQueueAt: minutesAgo(40 + i), loyaltyPoints: 500 }),
    );
    const single = entry({ joinedQueueAt: minutesAgo(45), loyaltyPoints: 500 });
    const r = run([...multi, single]);
    expect(r.candidates).toHaveLength(2);
    const groupOfMulti = r.fanGroups.find((g) => g.entries.length === 20)!;
    // representative = the account that waited longest (59 min)
    expect(groupOfMulti.representative?.entry.id).toBe(multi[19]!.id);
  });

  it("recent upgrades are summed across the group so spreading them over accounts does not help", () => {
    const a = entry({ phoneNumber: "0822222222", upgradesLast30Days: 2, joinedQueueAt: minutesAgo(60) });
    const b = entry({ phoneNumber: "082-222-2222", upgradesLast30Days: 0, joinedQueueAt: minutesAgo(90) });
    const r = run([a, b]);
    const rep = r.fanGroups[0]!.representative!;
    expect(rep.entry.id).toBe(b.id);
    expect(rep.breakdown.find((c) => c.key === "recentUpgrades")?.points).toBe(-20);
  });

  it("anyone who waits long enough eventually beats a loyal VIP (no starvation)", () => {
    const vip = strong({ joinedQueueAt: minutesAgo(5), upgradesLast30Days: 0 });
    const patient = entry({ joinedQueueAt: minutesAgo(60), loyaltyPoints: 0, ticketValue: 500 });
    expect(run([vip, patient]).winner?.entry.id).toBe(vip.id);
    const later = new Date(NOW.getTime() + 10 * 3600_000);
    const vip2 = { ...vip, joinedQueueAt: new Date(later.getTime() - 5 * 60_000).toISOString(), eventStartsAt: "2026-12-06T23:00:00+07:00" };
    const patient2 = { ...patient, eventStartsAt: "2026-12-06T23:00:00+07:00" };
    expect(run([vip2, patient2], later).winner?.entry.id).toBe(patient.id);
  });

  it("modes change priority in the documented direction", () => {
    const vip = entry({ membership: "vip", joinedQueueAt: minutesAgo(60) });
    const waiter = entry({ joinedQueueAt: minutesAgo(100) });
    expect(run([vip, waiter]).winner?.entry.id).toBe(waiter.id);
    expect(run([vip, waiter], NOW, { vipHour: true }).winner?.entry.id).toBe(vip.id);

    const loyalNoWait = entry({ loyaltyPoints: 8000, joinedQueueAt: minutesAgo(10) });
    const longWait = entry({ loyaltyPoints: 0, joinedQueueAt: minutesAgo(90) });
    const normal = run([loyalNoWait, longWait]);
    const rush = run([loyalNoWait, longWait], NOW, { rushHour: true });
    expect(normal.winner?.entry.id).toBe(loyalNoWait.id);
    expect(rush.winner?.entry.id).toBe(longWait.id);

    const frequent = entry({ upgradesLast30Days: 1, joinedQueueAt: minutesAgo(150) });
    const fresh = entry({ upgradesLast30Days: 0, joinedQueueAt: minutesAgo(60) });
    expect(run([frequent, fresh]).winner?.entry.id).toBe(frequent.id);
    expect(run([frequent, fresh], NOW, { fairQueue: true }).winner?.entry.id).toBe(fresh.id);
  });
});

describe("edge cases found while building", () => {
  it("edge 1: empty and placeholder values never connect accounts", () => {
    const entries = [
      entry({ deviceId: "", phoneNumber: "-", paymentAccount: "N/A" }),
      entry({ deviceId: "   ", phoneNumber: "", paymentAccount: "none" }),
      entry({ deviceId: null, phoneNumber: "000-000-0000", paymentAccount: null }),
      entry({ deviceId: "null", phoneNumber: undefined, paymentAccount: "  " }),
    ];
    const r = run(entries);
    expect(r.fanGroups).toHaveLength(4);
    expect(r.fanGroups.every((g) => g.connectionReasons.length === 0)).toBe(true);
  });

  it("edge 2: an excluded account still links its fan group (blocked fan's second account is excluded)", () => {
    const blocked = entry({ membership: "blocked", deviceId: "dev-1" });
    const alt = strong({ deviceId: "dev-1" });
    const normal = entry();
    const r = run([blocked, alt, normal]);
    expect(r.winner?.entry.id).toBe(normal.id);
    expect(excludedReasonOf(r, alt.id)?.[0]).toMatch(/Linked to a blocked account/);
  });

  it("edge 3: an excluded entry can bridge two eligible accounts into one group", () => {
    const a = entry({ phoneNumber: "0833333333" });
    const bridge = entry({ status: "cancelled", phoneNumber: "083-333-3333", deviceId: "bridge-dev" });
    const c = entry({ deviceId: "bridge-dev" });
    const r = run([a, bridge, c]);
    expect(r.fanGroups).toHaveLength(1);
    expect(r.candidates).toHaveLength(1);
  });

  it("edge 4: the group already upgraded this round is penalised", () => {
    const upgraded = entry({ status: "upgraded", phoneNumber: "0844444444" });
    const sibling = entry({ phoneNumber: "084 444 4444", joinedQueueAt: minutesAgo(60) });
    const other = entry({ joinedQueueAt: minutesAgo(30) });
    const r = run([upgraded, sibling, other]);
    expect(r.winner?.entry.id).toBe(other.id);
    const sib = r.candidates.find((c) => c.entry.id === sibling.id)!;
    expect(sib.breakdown.some((c) => c.key === "groupAlreadyUpgraded")).toBe(true);
  });

  it("edge 5: a join time in the future counts as 0 minutes, not negative", () => {
    const future = entry({ joinedQueueAt: new Date(NOW.getTime() + 3600_000).toISOString() });
    const r = run([future]);
    expect(r.winner?.breakdown.find((c) => c.key === "wait")?.points).toBe(0);
    expect(r.winner?.reasons.some((x) => x.includes("in the future"))).toBe(true);
  });

  it("edge 6: exact score ties are broken by join time, then id", () => {
    const join = minutesAgo(45);
    const b = entry({ id: "B", joinedQueueAt: join });
    const a = entry({ id: "A", joinedQueueAt: join });
    const earlier = entry({ id: "Z", joinedQueueAt: minutesAgo(45.001) });
    const r1 = run([b, a]);
    expect(r1.winner?.entry.id).toBe("A");
    expect(r1.winner?.reasons[0]).toMatch(/won the tie-break: smaller entry id/);
    // Z scores the same at 2 decimals but joined slightly earlier
    const r2 = run([b, a, earlier]);
    expect(r2.winner?.entry.id).toBe("Z");
    expect(r2.winner?.reasons[0]).toMatch(/joined the queue earlier/);
  });

  it("edge 7: numeric strings with commas/whitespace are valid ticket values", () => {
    expect(parseTicketValue(" 1,500.50 ")).toBe(1500.5);
    expect(parseTicketValue("1e3")).toBeNull();
    expect(normalizePhone("081.234.5678")).toBe("0812345678");
  });

  it("does not mutate the input (frozen input works, and result is equal across calls)", () => {
    const input = deepFreeze(SAMPLE_ENTRIES.map((e) => ({ ...e })));
    const snapshot = JSON.stringify(input);
    expect(() => run(input as TicketQueueEntry[], new Date(SAMPLE_NOW))).not.toThrow();
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it("returns winner null (not a crash) for empty input or when everyone is excluded", () => {
    expect(run([]).winner).toBeNull();
    const r = run([entry({ status: "cancelled" })]);
    expect(r.winner).toBeNull();
    expect(r.fanGroups[0]!.representative).toBeNull();
  });
});

describe("performance", () => {
  it("handles 200,000 entries in well under a few seconds", () => {
    const entries = generateEntries(200_000, NOW);
    const t0 = performance.now();
    const r = run(entries);
    const ms = performance.now() - t0;
    expect(r.winner).not.toBeNull();
    expect(r.stats.linkedGroups).toBeGreaterThan(1000);
    expect(ms).toBeLessThan(8000);
  });
});
