export type TicketQueueEntry = {
  id: string;
  fanId: string;
  fanName: string;
  ticketValue: string | number | null;
  joinedQueueAt: string;
  eventStartsAt: string;
  status: "waiting" | "upgraded" | "cancelled";
  loyaltyPoints?: number | null;
  upgradesLast30Days?: number | null;
  membership?: "regular" | "vip" | "blocked";
  phoneNumber?: string | null;
  deviceId?: string | null;
  paymentAccount?: string | null;
};

/** Optional priority modes that can be toggled from the UI. */
export type PriorityModes = {
  /** Waiting time matters more. */
  rushHour?: boolean;
  /** VIP fans get a small extra boost. */
  vipHour?: boolean;
  /** Recent upgrades are penalised harder. */
  fairQueue?: boolean;
};

export type BuildOptions = {
  modes?: PriorityModes;
};

/** One line of the score breakdown, e.g. { label: "Waited 42 min", points: 7 }. */
export type ScoreComponent = {
  key:
    | "wait"
    | "longWait"
    | "loyalty"
    | "ticketValue"
    | "vip"
    | "recentUpgrades"
    | "groupAlreadyUpgraded";
  label: string;
  points: number;
};

export type RankedEntry = {
  entry: TicketQueueEntry;
  /** Final score, rounded to 2 decimals. Higher is better. */
  score: number;
  /** Human-readable explanation. */
  reasons: string[];
  /** Machine-readable breakdown of the score (sums to `score`, ±rounding). */
  breakdown: ScoreComponent[];
  /** Id of the fan group this entry belongs to. */
  groupId: string;
  /** 1-based rank among all group representatives (0 = not ranked). */
  rank: number;
};

export type FanGroup = {
  /** Stable id derived from the smallest entry id in the group (independent of input order). */
  id: string;
  entries: TicketQueueEntry[];
  /** Best eligible entry of the group, or null when every entry is excluded. */
  representative: RankedEntry | null;
  connectionReasons: string[];
};

export type ExcludedEntry = {
  entry: TicketQueueEntry;
  /** Primary (first) reason. */
  reason: string;
  /** Every rule the entry broke. */
  reasons: string[];
  groupId: string;
};

export type FrontRowUpgradeResult = {
  winner: RankedEntry | null;
  /** All group representatives, best first. `winner === candidates[0]`. */
  candidates: RankedEntry[];
  fanGroups: FanGroup[];
  excludedEntries: ExcludedEntry[];
  stats: {
    totalEntries: number;
    eligibleEntries: number;
    excludedEntries: number;
    fanGroups: number;
    linkedGroups: number;
  };
};
