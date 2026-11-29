import {
  maskPayment,
  maskPhone,
  normalizeDeviceId,
  normalizePaymentAccount,
  normalizePhone,
} from "./normalize";
import type { TicketQueueEntry } from "./types";

/**
 * Disjoint-set union with path halving + union by size.
 * find/union are amortised O(α(n)) ≈ O(1).
 */
export class UnionFind {
  private readonly parent: Int32Array;
  private readonly size: Int32Array;

  constructor(n: number) {
    this.parent = new Int32Array(n);
    this.size = new Int32Array(n).fill(1);
    for (let i = 0; i < n; i++) this.parent[i] = i;
  }

  find(x: number): number {
    const p = this.parent;
    while (p[x]! !== x) {
      p[x] = p[p[x]!]!; // path halving
      x = p[x]!;
    }
    return x;
  }

  union(a: number, b: number): void {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return;
    if (this.size[ra]! < this.size[rb]!) [ra, rb] = [rb, ra];
    this.parent[rb] = ra;
    this.size[ra]! += this.size[rb]!;
  }
}

type KeyKind = "fan" | "phone" | "device" | "payment";

/** Same fanId = same account (e.g. one account holding several queue entries). */
export function normalizeFanId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return v === "" ? null : v;
}

/** The meaningful identity keys of one entry, namespaced so values of different kinds never collide. */
export function identityKeys(entry: TicketQueueEntry): string[] {
  const keys: string[] = [];
  const fan = normalizeFanId(entry.fanId);
  if (fan) keys.push(`fan:${fan}`);
  const phone = normalizePhone(entry.phoneNumber);
  if (phone) keys.push(`phone:${phone}`);
  const device = normalizeDeviceId(entry.deviceId);
  if (device) keys.push(`device:${device}`);
  const payment = normalizePaymentAccount(entry.paymentAccount);
  if (payment) keys.push(`payment:${payment}`);
  return keys;
}

function describeKey(key: string): string {
  const sep = key.indexOf(":");
  const kind = key.slice(0, sep) as KeyKind;
  const value = key.slice(sep + 1);
  switch (kind) {
    case "fan":
      return `Same fan account (${value})`;
    case "phone":
      return `Same phone number (${maskPhone(value)})`;
    case "device":
      return `Same device ID (${value})`;
    case "payment":
      return `Same payment account (${maskPayment(value)})`;
  }
}

const byId = (entries: readonly TicketQueueEntry[]) => (a: number, b: number) => {
  const ia = entries[a]!.id;
  const ib = entries[b]!.id;
  return ia < ib ? -1 : ia > ib ? 1 : a - b;
};

export type GroupingResult = {
  /** Groups as lists of entry indexes, each list sorted by entry id. */
  groups: number[][];
  /** groupIndexOf[entryIndex] → index into `groups`. */
  groupIndexOf: Int32Array;
  /** Group id per group (smallest entry id, so it does not depend on input order). */
  groupIds: string[];
  /** Why accounts in each group are connected (sorted, deterministic). */
  connectionReasons: string[][];
};

const MAX_NAMES_IN_REASON = 4;
const NO_REASONS: string[] = Object.freeze([]) as unknown as string[];

/**
 * Groups entries that share any meaningful phone / device / payment account / fanId,
 * including indirect (transitive) connections.
 *
 * Instead of comparing every pair (O(n²)), each identity value is hashed once:
 * the first entry seen with a value becomes its "anchor" and later entries are unioned with it.
 * Time: O(n · k · α(n)) where k ≤ 4 keys per entry → effectively O(n). Memory: O(n · k).
 */
export function groupFanAccounts(entries: readonly TicketQueueEntry[]): GroupingResult {
  const n = entries.length;
  const uf = new UnionFind(n);
  // One map per identity kind: value → first entry index seen with that value ("anchor").
  const anchors: Record<KeyKind, Map<string, number>> = {
    fan: new Map(),
    phone: new Map(),
    device: new Map(),
    payment: new Map(),
  };
  // Only values seen 2+ times are kept here; used to explain connections afterwards.
  const shared = new Map<string, number[]>();

  const link = (kind: KeyKind, value: string | null, i: number) => {
    if (value === null) return;
    const map = anchors[kind];
    const first = map.get(value);
    if (first === undefined) {
      map.set(value, i);
      return;
    }
    uf.union(first, i);
    const key = `${kind}:${value}`;
    const list = shared.get(key);
    if (list) list.push(i);
    else shared.set(key, [first, i]);
  };

  for (let i = 0; i < n; i++) {
    const e = entries[i]!;
    link("fan", normalizeFanId(e.fanId), i);
    link("phone", normalizePhone(e.phoneNumber), i);
    link("device", normalizeDeviceId(e.deviceId), i);
    link("payment", normalizePaymentAccount(e.paymentAccount), i);
  }

  // Collect groups (root → group index via a typed array, no extra Map).
  const rootToGroup = new Int32Array(n).fill(-1);
  const groupIndexOf = new Int32Array(n);
  const groups: number[][] = [];
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    let g = rootToGroup[root]!;
    if (g === -1) {
      g = groups.length;
      rootToGroup[root] = g;
      groups.push([i]);
    } else {
      groups[g]!.push(i);
    }
    groupIndexOf[i] = g;
  }

  const cmp = byId(entries);
  const groupIds = groups.map((members) => {
    if (members.length > 1) members.sort(cmp);
    return `G-${entries[members[0]!]!.id}`;
  });

  // Explain connections. Each shared key belongs to exactly one group.
  // Most groups are single accounts: they share one frozen empty array instead of 500k new ones.
  const connectionReasons: string[][] = new Array(groups.length).fill(NO_REASONS);
  for (const [key, members] of shared) {
    const g = groupIndexOf[members[0]!]!;
    if (connectionReasons[g] === NO_REASONS) connectionReasons[g] = [];
    const sorted = [...members].sort(cmp);
    const names = sorted
      .slice(0, MAX_NAMES_IN_REASON)
      .map((i) => `${entries[i]!.fanName} [${entries[i]!.id}]`);
    const more = sorted.length > MAX_NAMES_IN_REASON ? ` +${sorted.length - MAX_NAMES_IN_REASON} more` : "";
    connectionReasons[g]!.push(`${describeKey(key)}: ${names.join(", ")}${more}`);
  }
  for (const reasons of connectionReasons) if (reasons.length > 1) reasons.sort();

  return { groups, groupIndexOf, groupIds, connectionReasons };
}
