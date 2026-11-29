import { useMemo, useState } from "react";
import { buildFrontRowUpgradeQueue } from "../core/buildFrontRowUpgradeQueue";
import type { PriorityModes, RankedEntry, ScoreComponent, TicketQueueEntry } from "../core/types";
import { generateEntries } from "../data/generate";
import { SAMPLE_ENTRIES, SAMPLE_NOW } from "../data/sampleEntries";

const BASE_NOW = Date.parse(SAMPLE_NOW);
const PAGE = 25;

const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
  day: "numeric",
  month: "short",
});
const shortTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
const safeTime = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "invalid" : shortTime.format(t);
};

const MODE_INFO: Array<{ key: keyof PriorityModes; name: string; hint: string }> = [
  { key: "rushHour", name: "Rush Hour", hint: "Waiting time counts double" },
  { key: "vipHour", name: "VIP Hour", hint: "VIP bonus goes from +5 to +12" },
  { key: "fairQueue", name: "Fair Queue", hint: "Recent upgrades cost 25 instead of 10 each" },
];

export function App() {
  const [entries, setEntries] = useState<TicketQueueEntry[]>(SAMPLE_ENTRIES);
  const [offsetMin, setOffsetMin] = useState(0);
  const [modes, setModes] = useState<PriorityModes>({});
  const [editId, setEditId] = useState(SAMPLE_ENTRIES[0]!.id);
  const [editPoints, setEditPoints] = useState(String(SAMPLE_ENTRIES[0]!.loyaltyPoints ?? 0));
  const [linkedOnly, setLinkedOnly] = useState(false);
  const [groupLimit, setGroupLimit] = useState(PAGE);
  const [excludedLimit, setExcludedLimit] = useState(PAGE);
  const [notice, setNotice] = useState<string | null>(null);

  const now = useMemo(() => new Date(BASE_NOW + offsetMin * 60_000), [offsetMin]);

  const { result, ms } = useMemo(() => {
    const t = performance.now();
    const r = buildFrontRowUpgradeQueue(entries, now, { modes });
    return { result: r, ms: performance.now() - t };
  }, [entries, now, modes]);

  const isLarge = entries.length > 500;
  const shownGroups = useMemo(
    () => (linkedOnly ? result.fanGroups.filter((g) => g.entries.length > 1) : result.fanGroups),
    [result, linkedOnly],
  );

  const selectEntry = (id: string) => {
    setEditId(id);
    const e = entries.find((x) => x.id === id);
    setEditPoints(String(e?.loyaltyPoints ?? 0));
    setNotice(null);
  };

  const saveLoyalty = () => {
    const points = Number(editPoints);
    if (!Number.isFinite(points) || points < 0) {
      setNotice("Enter loyalty points as 0 or a positive number.");
      return;
    }
    const idx = entries.findIndex((e) => e.id === editId.trim());
    if (idx === -1) {
      setNotice(`No entry with id “${editId}”. Check the id and try again.`);
      return;
    }
    // Immutable update: the engine never sees a mutated array.
    const next = entries.slice();
    next[idx] = { ...entries[idx]!, loyaltyPoints: points };
    setEntries(next);
    setNotice(`Saved ${points.toLocaleString()} points for ${entries[idx]!.fanName} [${entries[idx]!.id}].`);
  };

  const loadDataset = (kind: "sample" | "large") => {
    setEntries(kind === "sample" ? SAMPLE_ENTRIES : generateEntries(100_000, new Date(BASE_NOW)));
    setOffsetMin(0);
    setGroupLimit(PAGE);
    setExcludedLimit(PAGE);
    setNotice(null);
    if (kind === "sample") selectEntry(SAMPLE_ENTRIES[0]!.id);
  };

  return (
    <div className="page">
      <header className="masthead">
        <div>
          <h1>Front Row Upgrade Queue</h1>
          <p className="sub">
            {result.stats.totalEntries.toLocaleString()} queue entries, {result.stats.fanGroups.toLocaleString()} fan
            groups, {result.stats.excludedEntries.toLocaleString()} excluded. Ranked in {ms.toFixed(0)} ms.
          </p>
        </div>
        <div className="dataset">
          <button className={!isLarge ? "chip on" : "chip"} onClick={() => loadDataset("sample")}>
            Sample data
          </button>
          <button className={isLarge ? "chip on" : "chip"} onClick={() => loadDataset("large")}>
            100,000 generated
          </button>
        </div>
      </header>

      <section className="controls" aria-label="Simulation controls">
        <div className="clock">
          <span className="clock-label">Simulated time</span>
          <time className="clock-time">{timeFmt.format(now)}</time>
          <span className="clock-offset">{offsetMin === 0 ? "start" : `+${formatOffset(offsetMin)}`}</span>
        </div>
        <div className="btn-row">
          <button onClick={() => setOffsetMin((m) => m + 5)}>+5 min</button>
          <button onClick={() => setOffsetMin((m) => m + 15)}>+15 min</button>
          <button onClick={() => setOffsetMin((m) => m + 60)}>+1 hour</button>
          <button className="ghost" onClick={() => setOffsetMin(0)} disabled={offsetMin === 0}>
            Reset time
          </button>
        </div>
        <div className="modes" role="group" aria-label="Priority modes">
          {MODE_INFO.map((m) => (
            <label key={m.key} className={modes[m.key] ? "mode on" : "mode"} title={m.hint}>
              <input
                type="checkbox"
                checked={!!modes[m.key]}
                onChange={(e) => setModes((prev) => ({ ...prev, [m.key]: e.target.checked }))}
              />
              <span className="mode-name">{m.name}</span>
              <span className="mode-hint">{m.hint}</span>
            </label>
          ))}
        </div>
      </section>

      <WinnerTicket winner={result.winner} />

      <div className="grid">
        <section className="panel">
          <h2>Top 3 candidates</h2>
          {result.candidates.length === 0 && <p className="empty">Nobody is eligible right now.</p>}
          <ol className="podium">
            {result.candidates.slice(0, 3).map((c) => (
              <li key={c.entry.id}>
                <span className="place">{c.rank}</span>
                <div className="who">
                  <strong>{c.entry.fanName}</strong>
                  <span className="meta">
                    {c.entry.id} in {c.groupId}
                    {c.entry.membership === "vip" ? ", VIP" : ""}
                  </span>
                </div>
                <span className="pts">{c.score.toFixed(2)}</span>
                <button className="link" onClick={() => selectEntry(c.entry.id)}>
                  Edit points
                </button>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel">
          <h2>Change loyalty points</h2>
          <div className="form">
            <label>
              <span>Entry</span>
              {isLarge ? (
                <input value={editId} onChange={(e) => setEditId(e.target.value)} placeholder="e.g. E0000123" />
              ) : (
                <select value={editId} onChange={(e) => selectEntry(e.target.value)}>
                  {entries.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.id} {e.fanName} ({e.loyaltyPoints ?? 0} pts)
                    </option>
                  ))}
                </select>
              )}
            </label>
            <label>
              <span>Loyalty points</span>
              <input
                type="number"
                min={0}
                step={100}
                value={editPoints}
                onChange={(e) => setEditPoints(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && saveLoyalty()}
              />
            </label>
            <button className="primary" onClick={saveLoyalty}>
              Save points
            </button>
          </div>
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Fan groups</h2>
          <label className="toggle">
            <input type="checkbox" checked={linkedOnly} onChange={(e) => setLinkedOnly(e.target.checked)} />
            Only groups with linked accounts ({result.stats.linkedGroups.toLocaleString()})
          </label>
        </div>
        <p className="help">
          Accounts that share a phone number, device ID or payment account belong to one fan group, even through a
          chain of accounts. Each group sends only its best entry into the ranking.
        </p>
        <div className="groups">
          {shownGroups.slice(0, groupLimit).map((g) => (
            <article key={g.id} className={g.representative ? "group" : "group out"}>
              <header>
                <strong>{g.id}</strong>
                <span className="meta">
                  {g.entries.length} account{g.entries.length > 1 ? "s" : ""}
                  {g.representative ? `, rank ${g.representative.rank}` : ", no eligible entry"}
                </span>
              </header>
              <ul className="members">
                {g.entries.map((e) => (
                  <li key={e.id} className={g.representative?.entry === e ? "rep" : undefined}>
                    {e.fanName} <span className="meta">[{e.id}]</span>
                    {g.representative?.entry === e && <span className="tag">representative</span>}
                  </li>
                ))}
              </ul>
              {g.connectionReasons.length > 0 ? (
                <ul className="links">
                  {g.connectionReasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="meta">Not linked to any other account.</p>
              )}
            </article>
          ))}
        </div>
        {shownGroups.length > groupLimit && (
          <button className="more" onClick={() => setGroupLimit((l) => l + PAGE * 2)}>
            Show more groups ({(shownGroups.length - groupLimit).toLocaleString()} left)
          </button>
        )}
      </section>

      <section className="panel">
        <h2>Excluded entries</h2>
        {result.excludedEntries.length === 0 ? (
          <p className="empty">Every entry is eligible.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Entry</th>
                  <th>Fan</th>
                  <th>Reason</th>
                  <th>Show starts</th>
                </tr>
              </thead>
              <tbody>
                {result.excludedEntries.slice(0, excludedLimit).map((x) => (
                  <tr key={x.entry.id}>
                    <td>{x.entry.id}</td>
                    <td>{x.entry.fanName}</td>
                    <td>
                      {x.reason}
                      {x.reasons.length > 1 && <span className="meta"> (+{x.reasons.slice(1).join("; ")})</span>}
                    </td>
                    <td>{safeTime(x.entry.eventStartsAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result.excludedEntries.length > excludedLimit && (
          <button className="more" onClick={() => setExcludedLimit((l) => l + PAGE * 2)}>
            Show more ({(result.excludedEntries.length - excludedLimit).toLocaleString()} left)
          </button>
        )}
      </section>
    </div>
  );
}

function WinnerTicket({ winner }: { winner: RankedEntry | null }) {
  if (!winner) {
    return (
      <section className="ticket empty-ticket" aria-live="polite">
        <div className="ticket-main">
          <h2 className="ticket-kicker">Current winner</h2>
          <p className="ticket-name">No eligible fan</p>
          <p className="help">Everyone is excluded at this time. Reset the time or load the sample data.</p>
        </div>
      </section>
    );
  }
  const e = winner.entry;
  const headline = winner.reasons[0];
  const rest = winner.reasons.filter((r, i) => i > 0 && !winner.breakdown.some((b) => r.startsWith(b.label)));
  return (
    <section className="ticket" aria-live="polite" key={e.id}>
      <div className="ticket-main">
        <h2 className="ticket-kicker">Current winner</h2>
        <p className="ticket-name">{e.fanName}</p>
        <p className="ticket-meta">
          {e.id}, fan group {winner.groupId}
          {e.membership === "vip" ? ", VIP member" : ""}, joined {safeTime(e.joinedQueueAt)}
        </p>
        <p className="ticket-why">{headline}</p>
        {rest.map((r) => (
          <p key={r} className="ticket-note">
            {r}
          </p>
        ))}
      </div>
      <div className="ticket-stub">
        <div className="stub-score">
          <span className="stub-label">Score</span>
          <span className="stub-value">{winner.score.toFixed(2)}</span>
        </div>
        <Breakdown parts={winner.breakdown} />
      </div>
    </section>
  );
}

function Breakdown({ parts }: { parts: ScoreComponent[] }) {
  const max = Math.max(30, ...parts.map((p) => Math.abs(p.points)));
  return (
    <ul className="breakdown">
      {parts.map((p) => (
        <li key={p.key}>
          <div className="bd-row">
            <span>{p.label}</span>
            <span className={p.points < 0 ? "neg" : "pos"}>
              {p.points >= 0 ? "+" : "−"}
              {Math.abs(p.points).toFixed(2)}
            </span>
          </div>
          <div className="bar">
            <span
              className={p.points < 0 ? "fill neg" : "fill"}
              style={{ width: `${(Math.abs(p.points) / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function formatOffset(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}
