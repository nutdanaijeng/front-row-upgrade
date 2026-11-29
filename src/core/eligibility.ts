import { parseTicketValue, parseTime } from "./normalize";
import type { TicketQueueEntry } from "./types";

export const EXCLUSION = {
  cancelled: "Cancelled entry",
  upgraded: "Already upgraded",
  concertStarted: "Concert has already started",
  invalidEventTime: "Invalid concert start time",
  blocked: "Blocked fan",
  invalidTicket: "Invalid ticket value",
  zeroTicket: "Ticket value is zero",
  negativeTicket: "Ticket value is negative",
  invalidJoinTime: "Invalid queue join time",
  unknownStatus: "Unknown entry status",
  linkedToBlocked: "Linked to a blocked account",
} as const;

function ticketReason(raw: TicketQueueEntry["ticketValue"]): string | null {
  if (parseTicketValue(raw) !== null) return null;
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim().replace(/,/g, ""));
  if (raw !== null && raw !== undefined && String(raw).trim() !== "" && Number.isFinite(n)) {
    if (n === 0) return EXCLUSION.zeroTicket;
    if (n < 0) return EXCLUSION.negativeTicket;
  }
  return EXCLUSION.invalidTicket;
}

/**
 * Returns every entry-level rule this entry breaks (empty array = eligible).
 * Group-level rules (e.g. linked to a blocked account) are applied later.
 */
export function entryExclusionReasons(entry: TicketQueueEntry, nowMs: number): string[] {
  const reasons: string[] = [];

  if (entry.status === "cancelled") reasons.push(EXCLUSION.cancelled);
  else if (entry.status === "upgraded") reasons.push(EXCLUSION.upgraded);
  else if (entry.status !== "waiting") reasons.push(EXCLUSION.unknownStatus);

  const startsAt = parseTime(entry.eventStartsAt);
  if (startsAt === null) reasons.push(EXCLUSION.invalidEventTime);
  else if (nowMs >= startsAt) reasons.push(EXCLUSION.concertStarted);

  if (entry.membership === "blocked") reasons.push(EXCLUSION.blocked);

  const ticket = ticketReason(entry.ticketValue);
  if (ticket) reasons.push(ticket);

  if (parseTime(entry.joinedQueueAt) === null) reasons.push(EXCLUSION.invalidJoinTime);

  return reasons;
}
