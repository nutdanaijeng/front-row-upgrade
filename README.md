# Front Row Ticket Upgrade Challenge

A fair, deterministic system that picks the next fan for a front-row upgrade, groups linked accounts into one fan, and explains every decision. TypeScript, no runtime dependencies in the core; React + Vite for the small UI; Vitest for tests.

## Run it

Requires Node.js 18+ (tested on Node 22).

```bash
npm install
npm run dev        # UI at http://localhost:5173 ("Front Row Upgrade Queue" page)
npm test           # 21 automated tests (Vitest)
npm run typecheck  # strict TypeScript
npm run bench      # performance check: 10k / 100k / 500k entries
npm run bench -- 300000   # or any size
npm run build      # production build of the UI into dist/
```

## Project layout

```
src/core/
  buildFrontRowUpgradeQueue.ts  main function: exclude → group → representative → winner → reasons
  eligibility.ts                basic rules (cancelled, upgraded, started, blocked, bad ticket value)
  grouping.ts                   union-find fan grouping + connection reasons
  scoring.ts                    priority score (all weights in one SCORING object)
  normalize.ts                  phone / device / payment / ticket value parsing
  types.ts
src/data/
  sampleEntries.ts              20 hand-made entries covering every rule
  generate.ts                   seeded generator for large datasets (100k–500k)
src/ui/                         React page
tests/                          Vitest suite
scripts/bench.ts                performance script
```

## API

```ts
buildFrontRowUpgradeQueue(entries, now, { modes?: { rushHour?, vipHour?, fairQueue? } }): FrontRowUpgradeResult
```

The result follows the suggested shape and adds a few fields that made it clearer:

| Field | Notes |
|---|---|
| `winner` | `RankedEntry \| null` (null when nobody is eligible) |
| `candidates` | every group representative, best first; `winner === candidates[0]`, UI shows the top 3 |
| `fanGroups` | every group, including groups where all entries are excluded (`representative: null`) |
| `excludedEntries` | `reason` (first rule broken) plus `reasons` (all rules broken) and `groupId` |
| `RankedEntry.breakdown` | score parts as `{ key, label, points }`, used for the bar chart in the UI |
| `stats` | counts for the header |

`reasons` and `breakdown` are computed on first access (see performance). They serialise normally with `JSON.stringify`.

## Pipeline

1. **Exclude.** Each entry is checked against the basic rules. All broken rules are kept, the first one is the headline `reason`. Extra data checks: unknown status, invalid concert time, invalid join time.
2. **Group.** Union-find over *all* entries (excluded ones too) using four normalised identity keys: phone, device ID, payment account and `fanId`. Excluded entries take part because identity does not depend on eligibility: a cancelled account can still be the bridge between two of the same person's accounts, and a blocked person stays blocked on their other accounts (“Linked to a blocked account”).
3. **Representative.** Each group's eligible entries are scored and the best one represents the group.
4. **Winner.** Representatives are sorted with a total, deterministic order. The first is the winner.
5. **Explain.** The winner's reasons say why it beat the runner-up (or which tie-break decided it), list each score part, and note when the entry represents several linked accounts.

Normalisation: phones keep digits only and `+66 81…` becomes `081…`, so `081-234-5678`, `081 234 5678`, `0812345678` and `+66 81 234 5678` match. Device IDs are trimmed and case-insensitive. Payment accounts ignore spaces, dashes and case. Empty strings, whitespace and placeholders (`-`, `N/A`, `none`, `null`, `unknown`, `0`, `000-000-0000`…) never connect accounts.

## README questions

### 1. How does your priority score work?

The score is a sum of points. All weights live in `SCORING` in `src/core/scoring.ts`.

| Part | Points | Why |
|---|---|---|
| Waiting time | 0 → 30, linear up to 180 min | the main driver: the signal every fan can earn |
| Long-wait bonus | +0.1 per minute after 120 min, uncapped | anti-starvation: anyone who waits long enough eventually wins |
| Loyalty points | 0 → 20, log scale, full at 10,000 | rewards loyalty with diminishing returns |
| Ticket value | 0 → 10, log scale, full at 20,000 | counts, but money alone cannot buy the queue |
| VIP | +5 | a small edge, not a pass |
| Recent upgrades (fan group) | −10 each | spreads upgrades around |
| Group already upgraded this round | −30 per upgraded entry in the group | stops one person collecting several upgrades in one round |

Example from the sample data at 18:00: Arthit waited 150 min (+25.00), long-wait bonus (+3.00), 150 loyalty points (+10.89), ticket 2,500 (+7.90) = **46.80**, beating Beam (VIP, 3,000 points, 90 min) at 45.95.

The score users see (2 decimals) is the score used for ranking, so the explanation never disagrees with the order.

### 2. How do you stop one fan group from dominating?

- **One ticket per group in the draw.** Only the group's best entry enters the ranking. Twenty linked accounts give exactly the same chance as one (tested).
- **No stacking.** Loyalty and ticket value come from the representative entry only, never summed across accounts.
- **History follows the person.** Recent upgrades are summed across the group, counted once per distinct `fanId` (max across that account's entries). Spreading upgrades over several accounts does not hide them.
- **Same-round protection.** If any entry in the group already has status `upgraded`, the group gets a −30 penalty per upgrade.
- **Blocked spreads.** A blocked account excludes the rest of its group.
- **Indirect links count**, so chains like A–phone–B–device–C are one fan.

### 3. How do you break ties?

A fixed total order (`compareScored`), applied when 2-decimal scores are equal:

1. joined the queue earlier
2. fewer recent upgrades in the fan group
3. more loyalty points
4. smaller entry id (plain string comparison, not locale dependent)
5. input position (only reachable if two entries are complete duplicates)

The winner's first reason names the tie-break that decided it, e.g. “Tied with B at 15.58; won the tie-break: joined the queue earlier”. Because groups, group ids (`G-<smallest entry id>`), representatives and the ranking do not depend on input order, shuffling the input gives the same result (tested). No randomness, no `Date.now()`, and the input array and its objects are never mutated (tested with frozen input).

### 4. What is the time complexity of your grouping logic?

**O(n · k · α(n)) ≈ O(n)** time and O(n · k) memory, where k ≤ 4 identity keys per entry and α is the inverse Ackermann function. Each normalised value goes into a hash map; the first entry with a value is the anchor and later entries are unioned with it (union by size, path halving). No pairwise comparison. The whole pipeline is O(n log n) because of the final sort of representatives.

Measured with `npm run bench` (in a shared cloud container; a laptop is usually similar or faster):

| Entries | Grouping | Full pipeline |
|---|---|---|
| 10,000 | ~45 ms | ~100 ms |
| 100,000 | ~300 ms | ~0.9 s |
| 500,000 | ~1.7 s | ~4.5 s |

Optimisations that mattered: lazy explanations (strings only built for entries someone reads), no per-entry empty arrays, inline comparator, typed arrays in union-find, no `toLocaleString` in hot paths (it was 10× slower than everything else combined).

### 5. One case where the system may still feel unfair

**Shared identifiers between different real people.** A family sharing one iPad, or a couple paying with one card, become one fan group and only one of them can win. The reverse also holds: someone with two phones, two devices and two cards is not detected. Identity signals are a proxy, so there are false positives and false negatives. Another one: a fan with `upgradesLast30Days` that already includes this round's upgrade is penalised twice (recent upgrades and same-round penalty).

### 6. How do Rush Hour, VIP Hour, and Fair Queue Mode work?

They are options of the same scoring, toggled in the UI and passed as `options.modes`. They can be combined.

| Mode | Effect |
|---|---|
| Rush Hour | waiting time points ×2 (max 60) and long-wait bonus ×2 |
| VIP Hour | VIP bonus +12 instead of +5 |
| Fair Queue | recent upgrades −25 each instead of −10, same-round group penalty −50 instead of −30 |

In the sample data, turning on VIP Hour flips the winner from Arthit to Beam (VIP). Tests check the direction of each mode.

### 7. What would I improve with more time?

- Run the ranking in a Web Worker and a heap/top-k instead of sorting all representatives when only the winner and top 3 are needed.
- Weighted identity links (a shared payment account is stronger evidence than a shared device) and a manual “not the same fan” override for support staff.
- Persist round history so “already upgraded this round” comes from real data, plus an audit log of each decision.
- Property-based tests (random inputs: shuffle invariance, no group with two candidates).
- Make weights configurable per event and A/B-test them with real fairness metrics (time-to-upgrade per fan, Gini of upgrades).

## Tests

`npm test` runs 21 tests in `tests/buildFrontRowUpgradeQueue.test.ts`.

Required: cancelled cannot win; concert started (including start time exactly equal to now); blocked; invalid / zero / negative / null / NaN / Infinity ticket values; phone formatting connects entries; indirect connections form one group; same input gives the same result (also with shuffled input, compared as JSON including reasons).

Edge cases found while building: empty and placeholder values never connect accounts; a blocked fan's other account is excluded; an excluded entry can still bridge two eligible accounts into one group; same-round penalty for a group that already got an upgrade; join time in the future counts as 0 min; exact score ties are broken by join time then id; numeric strings like `" 1,500.50 "` are valid ticket values; input is not mutated; empty input returns `winner: null`.

Also: many linked accounts produce one candidate; recent upgrades are summed across the group; long waits beat a loyal VIP eventually; each mode changes priority in the documented direction; 200,000 entries finish under a time limit.

## Assumptions

- `now >= eventStartsAt` counts as started.
- Same `fanId` links entries (one account with several queue entries is obviously one fan), in addition to the three keys in the brief.
- Ticket values may be numbers or numeric strings with commas/whitespace. Anything else is invalid.
- Missing loyalty points / recent upgrades are treated as 0.
- Phone and payment values are masked in connection reasons (`081-***-5678`, `••••0000`).
