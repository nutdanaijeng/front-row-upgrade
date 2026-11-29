/**
 * Performance check: `npm run bench` (or `npm run bench -- 500000`).
 * Generates a synthetic queue with linked accounts and invalid entries, then times the full pipeline.
 */
import { buildFrontRowUpgradeQueue } from "../src/core";
import { groupFanAccounts } from "../src/core/grouping";
import { generateEntries } from "../src/data/generate";

const sizes = process.argv.slice(2).map(Number).filter((n) => n > 0);
const now = new Date("2026-12-05T18:00:00+07:00");

for (const size of sizes.length ? sizes : [10_000, 100_000, 500_000]) {
  const entries = generateEntries(size, now);
  buildFrontRowUpgradeQueue(entries.slice(0, 5_000), now); // warm-up JIT

  let t = performance.now();
  groupFanAccounts(entries);
  const groupMs = performance.now() - t;

  t = performance.now();
  const result = buildFrontRowUpgradeQueue(entries, now);
  const totalMs = performance.now() - t;

  const mem = process.memoryUsage().heapUsed / 1024 / 1024;
  console.log(
    `${size.toLocaleString().padStart(9)} entries | grouping ${groupMs.toFixed(0).padStart(5)} ms | full pipeline ${totalMs
      .toFixed(0)
      .padStart(5)} ms | groups ${result.stats.fanGroups.toLocaleString()} (linked ${result.stats.linkedGroups.toLocaleString()}) | excluded ${result.stats.excludedEntries.toLocaleString()} | heap ${mem.toFixed(0)} MB | winner ${result.winner?.entry.id}`,
  );
}
