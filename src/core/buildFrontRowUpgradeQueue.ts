import { EXCLUSION, entryExclusionReasons } from "./eligibility";
import { groupFanAccounts } from "./grouping";
import { safeCount } from "./normalize";
import { computeScoreParts, describeScore, formatPoints, type GroupContext, type ScoreParts } from "./scoring";
import type {
  BuildOptions,
  ExcludedEntry,
  FanGroup,
  ScoreComponent,
  FrontRowUpgradeResult,
  RankedEntry,
  TicketQueueEntry,
} from "./types";

type Scored = ScoreParts & {
  index: number;
  group: number;
  groupRecent: number;
};

/**
 * Total, deterministic order. Earlier = better.
 * 1. higher score (2-decimal score, the one users see)
 * 2. joined the queue earlier (waited longer)
 * 3. fewer recent upgrades in the fan group
 * 4. more loyalty points
 * 5. smaller entry id (string order)
 * 6. input position (only reached for fully duplicated entries)
 */
const TIE_BREAKERS: Array<{ name: string; cmp: (a: Scored, b: Scored, e: readonly TicketQueueEntry[]) => number }> = [
  { name: "higher score", cmp: (a, b) => b.score - a.score },
  { name: "joined the queue earlier", cmp: (a, b) => a.joinedAtMs - b.joinedAtMs },
  { name: "fewer recent upgrades in the fan group", cmp: (a, b) => a.groupRecent - b.groupRecent },
  { name: "more loyalty points", cmp: (a, b) => b.loyalty - a.loyalty },
  {
    name: "smaller entry id",
    cmp: (a, b, e) => {
      const ia = e[a.index]!.id;
      const ib = e[b.index]!.id;
      return ia < ib ? -1 : ia > ib ? 1 : 0;
    },
  },
  { name: "earlier position in the input", cmp: (a, b) => a.index - b.index },
];

/** Same order as TIE_BREAKERS, written out inline because it runs O(n log n) times. */
function compareScored(a: Scored, b: Scored, entries: readonly TicketQueueEntry[]): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.joinedAtMs !== b.joinedAtMs) return a.joinedAtMs - b.joinedAtMs;
  if (a.groupRecent !== b.groupRecent) return a.groupRecent - b.groupRecent;
  if (a.loyalty !== b.loyalty) return b.loyalty - a.loyalty;
  const ia = entries[a.index]!.id;
  const ib = entries[b.index]!.id;
  if (ia !== ib) return ia < ib ? -1 : 1;
  return a.index - b.index;
}

/** Name of the first tie-breaker (after score) that separates a and b. */
function decidingTieBreaker(a: Scored, b: Scored, entries: readonly TicketQueueEntry[]): string | null {
  for (const t of TIE_BREAKERS.slice(1)) if (t.cmp(a, b, entries) !== 0) return t.name;
  return null;
}

/**
 * RankedEntry whose `reasons` / `breakdown` are built on first access.
 * With 500k candidates, building every explanation up front costs more than the whole ranking,
 * while the UI only reads a handful. `toJSON` makes it serialise like a plain object.
 */
class LazyRankedEntry implements RankedEntry {
  #build: (() => { reasons: string[]; breakdown: ScoreComponent[] }) | null;
  #cache: { reasons: string[]; breakdown: ScoreComponent[] } | null = null;

  constructor(
    public readonly entry: TicketQueueEntry,
    public readonly score: number,
    public readonly groupId: string,
    public readonly rank: number,
    build: () => { reasons: string[]; breakdown: ScoreComponent[] },
  ) {
    this.#build = build;
  }

  #get() {
    if (!this.#cache) {
      this.#cache = this.#build!();
      this.#build = null;
    }
    return this.#cache;
  }

  get reasons(): string[] {
    return this.#get().reasons;
  }

  get breakdown(): ScoreComponent[] {
    return this.#get().breakdown;
  }

  toJSON(): RankedEntry {
    return {
      entry: this.entry,
      score: this.score,
      reasons: this.reasons,
      breakdown: this.breakdown,
      groupId: this.groupId,
      rank: this.rank,
    };
  }
}

function explain(
  s: Scored,
  idx: number,
  reps: readonly Scored[],
  entries: readonly TicketQueueEntry[],
  groupSize: number,
  groupIds: readonly string[],
  described: ReturnType<typeof describeScore>,
): string[] {
  const reasons: string[] = [];
  if (idx === 0) {
    const runnerUp = reps[1];
    if (!runnerUp) {
      reasons.push(`Only eligible fan group, score ${s.score.toFixed(2)}`);
    } else {
      const ru = entries[runnerUp.index]!;
      if (runnerUp.score === s.score) {
        const tb = decidingTieBreaker(s, runnerUp, entries);
        reasons.push(`Tied with ${ru.fanName} [${ru.id}] at ${s.score.toFixed(2)}; won the tie-break: ${tb ?? "identical"}`);
      } else {
        reasons.push(
          `Highest score ${s.score.toFixed(2)} among ${reps.length} fan groups; next best is ${ru.fanName} [${ru.id}] at ${runnerUp.score.toFixed(2)} (gap ${(s.score - runnerUp.score).toFixed(2)})`,
        );
      }
    }
  } else {
    reasons.push(`Rank ${idx + 1} of ${reps.length} with score ${s.score.toFixed(2)}`);
  }
  for (const c of described.breakdown) reasons.push(`${c.label}: ${formatPoints(c.points)}`);
  if (groupSize > 1) {
    reasons.push(
      `Best entry of fan group ${groupIds[s.group]} (${groupSize} linked accounts); the group competes once, so extra accounts add no extra chances`,
    );
  }
  reasons.push(...described.notes);
  return reasons;
}

/**
 * Chooses the next fan for a front-row upgrade.
 *
 * Steps: (1) find excluded entries, (2) group linked accounts, (3) pick one representative
 * per fan group, (4) pick the winner among representatives, (5) explain the choice.
 *
 * Pure and deterministic: never mutates `entries`, no randomness, no reading the clock.
 */
export function buildFrontRowUpgradeQueue(
  entries: readonly TicketQueueEntry[],
  now: Date,
  options: BuildOptions = {},
): FrontRowUpgradeResult {
  const nowMs = now.getTime();
  if (Number.isNaN(nowMs)) throw new RangeError("`now` must be a valid Date");
  const modes = options.modes ?? {};
  const n = entries.length;

  // Step 1: entry-level rules.
  // null = eligible (avoids allocating 500k empty arrays).
  const exclusion: (string[] | null)[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = entryExclusionReasons(entries[i]!, nowMs);
    exclusion[i] = r.length > 0 ? r : null;
  }

  // Step 2: fan groups (over ALL entries; identity does not depend on eligibility,
  // and an excluded account can still be the bridge that links two others).
  const { groups, groupIndexOf, groupIds, connectionReasons } = groupFanAccounts(entries);

  // Group-level facts.
  const groupCtx: GroupContext[] = new Array(groups.length);
  for (let g = 0; g < groups.length; g++) {
    const members = groups[g]!;
    if (members.length === 1) {
      // Fast path: most groups are a single account.
      const e = entries[members[0]!]!;
      groupCtx[g] = { recentUpgrades: safeCount(e.upgradesLast30Days), upgradedThisRound: e.status === "upgraded" ? 1 : 0 };
      continue;
    }
    const recentByFan = new Map<string, number>();
    let upgradedThisRound = 0;
    let blockedMember: TicketQueueEntry | null = null;
    for (const i of members) {
      const e = entries[i]!;
      const fanKey = typeof e.fanId === "string" && e.fanId.trim() ? e.fanId.trim() : `#${e.id}`;
      // Same person, several entries: count their history once (max), not once per entry.
      recentByFan.set(fanKey, Math.max(recentByFan.get(fanKey) ?? 0, safeCount(e.upgradesLast30Days)));
      if (e.status === "upgraded") upgradedThisRound++;
      if (e.membership === "blocked" && !blockedMember) blockedMember = e;
    }
    let recentUpgrades = 0;
    for (const v of recentByFan.values()) recentUpgrades += v;
    groupCtx[g] = { recentUpgrades, upgradedThisRound };

    // A blocked person stays blocked on their other accounts.
    if (blockedMember) {
      for (const i of members) {
        if (entries[i]!.membership !== "blocked") {
          const reason = `${EXCLUSION.linkedToBlocked}: ${blockedMember.fanName} [${blockedMember.id}]`;
          const list = exclusion[i];
          if (list) list.push(reason);
          else exclusion[i] = [reason];
        }
      }
    }
  }

  // Step 3: score eligible entries and keep the best one per group.
  const best: (Scored | null)[] = new Array(groups.length).fill(null);
  let eligibleCount = 0;
  for (let i = 0; i < n; i++) {
    if (exclusion[i] !== null) continue;
    eligibleCount++;
    const g = groupIndexOf[i]!;
    const ctx = groupCtx[g]!;
    const s = computeScoreParts(entries[i]!, nowMs, ctx, modes) as Scored;
    s.index = i;
    s.group = g;
    s.groupRecent = ctx.recentUpgrades;
    const current = best[g];
    if (!current || compareScored(s, current, entries) < 0) best[g] = s;
  }

  // Step 4: rank representatives (one per group, so linked accounts never multiply a fan's chances).
  const reps = best.filter((s): s is Scored => s !== null);
  reps.sort((a, b) => compareScored(a, b, entries));

  // Step 5: explanations. Built lazily (on first read) so 500k candidates stay cheap,
  // but exposed as normal enumerable properties (works with JSON.stringify / deep equality).
  const rankedByGroup = new Map<number, RankedEntry>();
  const candidates: RankedEntry[] = new Array(reps.length);
  for (let idx = 0; idx < reps.length; idx++) {
    const s = reps[idx]!;
    const ranked = new LazyRankedEntry(entries[s.index]!, s.score, groupIds[s.group]!, idx + 1, () => {
      const described = describeScore(s, groupCtx[s.group]!, modes);
      return {
        breakdown: described.breakdown,
        reasons: explain(s, idx, reps, entries, groups[s.group]!.length, groupIds, described),
      };
    });
    candidates[idx] = ranked;
    rankedByGroup.set(s.group, ranked);
  }

  // Fan groups: ranked groups first (already in rank order), then groups with no eligible entry (by id).
  const makeGroup = (g: number): FanGroup => ({
    id: groupIds[g]!,
    entries: groups[g]!.map((i) => entries[i]!),
    representative: rankedByGroup.get(g) ?? null,
    connectionReasons: connectionReasons[g]!,
  });
  const fanGroups: FanGroup[] = new Array(groups.length);
  let k = 0;
  for (const s of reps) fanGroups[k++] = makeGroup(s.group);
  const unranked: number[] = [];
  for (let g = 0; g < groups.length; g++) if (!best[g]) unranked.push(g);
  unranked.sort((a, b) => (groupIds[a]! < groupIds[b]! ? -1 : groupIds[a]! > groupIds[b]! ? 1 : 0));
  for (const g of unranked) fanGroups[k++] = makeGroup(g);

  const excludedEntries: ExcludedEntry[] = [];
  for (let i = 0; i < n; i++) {
    const reasons = exclusion[i];
    if (!reasons) continue;
    excludedEntries.push({
      entry: entries[i]!,
      reason: reasons[0]!,
      reasons,
      groupId: groupIds[groupIndexOf[i]!]!,
    });
  }
  excludedEntries.sort((a, b) => (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0));

  return {
    winner: candidates[0] ?? null,
    candidates,
    fanGroups,
    excludedEntries,
    stats: {
      totalEntries: n,
      eligibleEntries: eligibleCount,
      excludedEntries: excludedEntries.length,
      fanGroups: groups.length,
      linkedGroups: groups.reduce((c, m) => c + (m.length > 1 ? 1 : 0), 0),
    },
  };
}
