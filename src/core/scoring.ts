import { parseTicketValue, parseTime, safeCount } from "./normalize";
import type { PriorityModes, ScoreComponent, TicketQueueEntry } from "./types";

/**
 * All tuning knobs in one place. Points are additive; higher total = higher priority.
 *
 * Design goals:
 *  - Waiting time is the main driver (it is the fairest signal and anyone can earn it).
 *  - Loyalty and ticket value help, but on a log scale so "whales" cannot buy the queue.
 *  - Anyone who waits long enough eventually wins (uncapped long-wait bonus → no starvation).
 *  - Recent upgrades are counted per fan group, so spreading upgrades across accounts does not help.
 */
export const SCORING = {
  wait: { maxPoints: 30, capMinutes: 180, rushMultiplier: 2 },
  longWait: { afterMinutes: 120, pointsPerMinute: 0.1, rushMultiplier: 2 },
  loyalty: { maxPoints: 20, saturatesAt: 10_000 },
  ticketValue: { maxPoints: 10, saturatesAt: 20_000 },
  vip: { points: 5, vipHourPoints: 12 },
  recentUpgrades: { penaltyEach: 10, fairQueuePenaltyEach: 25 },
  groupAlreadyUpgraded: { penaltyEach: 30, fairQueuePenaltyEach: 50 },
} as const;

/** Facts about the whole fan group that affect every entry in it equally. */
export type GroupContext = {
  /** Recent upgrades counted once per distinct fanId, summed across the group. */
  recentUpgrades: number;
  /** Entries of this group that already received an upgrade in this round. */
  upgradedThisRound: number;
};

/** Numeric score parts. Cheap to compute for hundreds of thousands of entries (no strings). */
export type ScoreParts = {
  wait: number;
  longWait: number;
  loyaltyPoints: number;
  ticketPoints: number;
  vip: number;
  recentUpgrades: number;
  groupAlreadyUpgraded: number;
  rawScore: number;
  /** rawScore rounded to 2 decimals: the score users see and the one used for ranking. */
  score: number;
  waitedMinutes: number;
  joinedAtMs: number;
  joinedInFuture: boolean;
  loyalty: number;
  ticketValue: number;
};

export type ScoreResult = ScoreParts & {
  breakdown: ScoreComponent[];
  notes: string[];
};

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** log-scaled 0..1, saturating at `cap`. */
const logShare = (value: number, cap: number) =>
  value <= 0 ? 0 : Math.min(1, Math.log10(1 + value) / Math.log10(1 + cap));

/** Fast "1,234.5" formatting (toLocaleString is ~100x slower). */
const fmt = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  const [int, dec] = String(Math.abs(r)).split(".");
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${r < 0 ? "-" : ""}${grouped}${dec ? "." + dec : ""}`;
};

/** Compute the score of one eligible entry (numbers only). */
export function computeScoreParts(
  entry: TicketQueueEntry,
  nowMs: number,
  group: GroupContext,
  modes: PriorityModes = {},
): ScoreParts {
  // 1) Waiting time (main driver).
  const joinedAtMs = parseTime(entry.joinedQueueAt) ?? nowMs;
  const rawWait = (nowMs - joinedAtMs) / 60_000;
  const waitedMinutes = rawWait > 0 ? rawWait : 0;
  const w = SCORING.wait;
  const wait =
    (Math.min(waitedMinutes, w.capMinutes) / w.capMinutes) * w.maxPoints * (modes.rushHour ? w.rushMultiplier : 1);

  // 2) Anti-starvation: uncapped bonus after a long wait.
  const lw = SCORING.longWait;
  const longWait =
    waitedMinutes > lw.afterMinutes
      ? (waitedMinutes - lw.afterMinutes) * lw.pointsPerMinute * (modes.rushHour ? lw.rushMultiplier : 1)
      : 0;

  // 3) Loyalty and 4) ticket value, both log-scaled.
  const loyalty = safeCount(entry.loyaltyPoints);
  const loyaltyPoints = logShare(loyalty, SCORING.loyalty.saturatesAt) * SCORING.loyalty.maxPoints;
  const ticketValue = parseTicketValue(entry.ticketValue) ?? 0;
  const ticketPoints = logShare(ticketValue, SCORING.ticketValue.saturatesAt) * SCORING.ticketValue.maxPoints;

  // 5) VIP.
  const vip = entry.membership === "vip" ? (modes.vipHour ? SCORING.vip.vipHourPoints : SCORING.vip.points) : 0;

  // 6) Recent upgrades (whole fan group) and 7) group already upgraded in this round.
  const recentUpgrades =
    -group.recentUpgrades *
    (modes.fairQueue ? SCORING.recentUpgrades.fairQueuePenaltyEach : SCORING.recentUpgrades.penaltyEach);
  const groupAlreadyUpgraded =
    -group.upgradedThisRound *
    (modes.fairQueue ? SCORING.groupAlreadyUpgraded.fairQueuePenaltyEach : SCORING.groupAlreadyUpgraded.penaltyEach);

  const rawScore = wait + longWait + loyaltyPoints + ticketPoints + vip + recentUpgrades + groupAlreadyUpgraded;
  return {
    wait, longWait, loyaltyPoints, ticketPoints, vip, recentUpgrades, groupAlreadyUpgraded,
    rawScore,
    score: round2(rawScore),
    waitedMinutes,
    joinedAtMs,
    joinedInFuture: rawWait < 0,
    loyalty,
    ticketValue,
  };
}

/** Turn score parts into a readable breakdown (only done for entries someone looks at). */
export function describeScore(
  p: ScoreParts,
  group: GroupContext,
  modes: PriorityModes = {},
): { breakdown: ScoreComponent[]; notes: string[] } {
  const b: ScoreComponent[] = [];
  b.push({
    key: "wait",
    label: `Waited ${fmt(Math.floor(p.waitedMinutes))} min${modes.rushHour ? " (Rush Hour ×2)" : ""}`,
    points: round2(p.wait),
  });
  if (p.longWait > 0) {
    b.push({
      key: "longWait",
      label: `Long-wait fairness bonus (over ${SCORING.longWait.afterMinutes} min)`,
      points: round2(p.longWait),
    });
  }
  if (p.loyalty > 0) b.push({ key: "loyalty", label: `${fmt(p.loyalty)} loyalty points`, points: round2(p.loyaltyPoints) });
  b.push({ key: "ticketValue", label: `Ticket value ${fmt(p.ticketValue)}`, points: round2(p.ticketPoints) });
  if (p.vip > 0) b.push({ key: "vip", label: modes.vipHour ? "VIP member (VIP Hour boost)" : "VIP member", points: p.vip });
  if (group.recentUpgrades > 0) {
    b.push({
      key: "recentUpgrades",
      label: `${fmt(group.recentUpgrades)} upgrade(s) in the last 30 days across the fan group${modes.fairQueue ? " (Fair Queue)" : ""}`,
      points: round2(p.recentUpgrades),
    });
  }
  if (group.upgradedThisRound > 0) {
    b.push({
      key: "groupAlreadyUpgraded",
      label: `Fan group already received ${group.upgradedThisRound} upgrade(s) this round${modes.fairQueue ? " (Fair Queue)" : ""}`,
      points: round2(p.groupAlreadyUpgraded),
    });
  }
  const notes = p.joinedInFuture ? ["Join time is in the future, so waiting time counts as 0 min"] : [];
  return { breakdown: b, notes };
}

/** Convenience: numbers + explanation in one call. */
export function scoreEntry(
  entry: TicketQueueEntry,
  nowMs: number,
  group: GroupContext,
  modes: PriorityModes = {},
): ScoreResult {
  const parts = computeScoreParts(entry, nowMs, group, modes);
  return { ...parts, ...describeScore(parts, group, modes) };
}

export function formatPoints(points: number): string {
  const sign = points >= 0 ? "+" : "−";
  return `${sign}${Math.abs(points).toFixed(2)}`;
}
