// When a box doesn't hold what the app says: what became of each missing bottle, and
// where each extra one came from. The one-box count, "Not here" on a wine's page and
// Adjust count all save through here, so an answer means the same thing everywhere.
// One save for the whole box, and one Undo.

import { correctionRow, reasonLabel, type RemoveReason } from "./corrections";
import type { Wine } from "./data";
import { withSession } from "./graph";
import { OPENED_SPEC, openingValues } from "./history";
import { toOpening, type Opening } from "./historymodel";
import { shiftBottles, type Shift } from "./inventory";
import { placeName, type Location } from "./locations";
import { appendLogs, removeLogs } from "./logtable";
import { todayIso } from "./notesmodel";
import { comingOf, countAt, onOrder, sourcesOf, spotName } from "./spots";
import { STOCKTAKE_SPEC } from "./stocktake";

export interface Place {
  loc: Location;
  /** null: not in any box or rack. */
  spot: string | null;
}
const samePlace = (a: Place, b: Place) => a.loc === b.loc && a.spot === b.spot;

/** What happened to `n` bottles of a wine that the box has fewer (or more) of than listed. */
export type Fix = { wineId: string; n: number } & (
  /** Can't be found: still counted at the place, in no box. */
  | { what: "lost" }
  | { what: "moved"; to: Place }
  | { what: "opened"; occasion?: string }
  | { what: "removed"; reason: RemoveReason; note?: string }
  /** Found in the box: it came from here. */
  | { what: "from"; from: Place }
  /** Found in the box: it was on the way (saved by markArrived, not here). */
  | { what: "arrived" }
  /** Found in the box, and in no count. */
  | { what: "extra" }
);

const shiftOf = (at: Place, f: Fix): Shift => ({
  wineId: f.wineId,
  n: f.n,
  from: f.what === "from" ? f.from : f.what === "extra" ? null : at,
  to: f.what === "lost" ? { loc: at.loc, spot: null } : f.what === "moved" ? f.to : f.what === "opened" || f.what === "removed" ? null : at,
});

export interface FixResult {
  wines: Wine[];
  openings: Opening[];
  adjustIds: string[];
  /** The bottles were changed, but not everything could be recorded. */
  logError: unknown;
}

export function fixBox(itemId: string, at: Place, fixes: Fix[]): Promise<FixResult> {
  return withSession(itemId, async (wb) => {
    const wines = await shiftBottles(wb, fixes.map((f) => shiftOf(at, f)));
    const wineOf = (id: string) => wines.find((w) => w.wineId === id)!;
    const res: FixResult = { wines, openings: [], adjustIds: [], logError: null };
    try {
      const opened = fixes.flatMap((f) =>
        f.what === "opened" ? Array.from({ length: f.n }, () => openingValues(wineOf(f.wineId), at.loc, todayIso(), f.occasion ?? "")) : [],
      );
      res.openings = (await appendLogs(wb, OPENED_SPEC, opened)).map(toOpening);
      const gone = fixes.flatMap((f) => {
        if (f.what !== "removed") return [];
        const w = wineOf(f.wineId);
        return [correctionRow(w, at.loc, countAt(w, at.loc) + f.n, f.n, f.reason, f.note ?? "")];
      });
      res.adjustIds = (await appendLogs(wb, STOCKTAKE_SPEC, gone)).map((r) => String(r["AdjustID"] ?? "")).filter(Boolean);
    } catch (e) {
      res.logError = e;
    }
    return res;
  });
}

/** Undo: every bottle back where it was, and what was recorded taken out again. */
export function undoFixBox(itemId: string, at: Place, fixes: Fix[], res: Pick<FixResult, "openings" | "adjustIds">): Promise<Wine[]> {
  return withSession(itemId, async (wb) => {
    const wines = await shiftBottles(wb, fixes.map((f) => shiftOf(at, f)).reverse().map((s) => ({ ...s, from: s.to, to: s.from })));
    if (res.openings.length) await removeLogs(wb, OPENED_SPEC, res.openings.map((o) => o.openId));
    if (res.adjustIds.length) await removeLogs(wb, STOCKTAKE_SPEC, res.adjustIds);
    return wines;
  });
}

// ---- The choices ------------------------------------------------------------------

export interface Answer {
  key: string;
  label: string;
}

/** For a missing bottle. The first is taken unless you say otherwise: no bottle leaves your count by accident. */
export const missingChoices = (loc: Location): Answer[] => [
  { key: "lost", label: "Can't find it" },
  { key: "opened", label: "Opened" },
  { key: "moved", label: `In another ${loc === "Home" ? "rack" : "box"}` },
  { key: "broken", label: reasonLabel("broken") },
  { key: "gift", label: reasonLabel("gift") },
];

/**
 * For `n` bottles more than listed: bottles you couldn't place first, then ones on the way,
 * then the wine's other boxes. "Extra bottle", which adds to your count, is last.
 */
export function foundChoices(w: Wine, at: Place, n: number): (Answer & { from?: Place })[] {
  const arrived = { key: "arrived", label: "Arrived" };
  if (onOrder(w)) return [arrived];
  const from = sourcesOf(w)
    .filter((s) => !samePlace(s, at) && s.n >= n)
    .map((s) => ({ key: `${s.loc}|${s.spot ?? ""}`, from: { loc: s.loc, spot: s.spot }, label: fromLabel(s, at) }))
    .sort((a, b) => Number(b.from.loc === at.loc) - Number(a.from.loc === at.loc));
  return [
    ...from.filter((x) => x.from.spot === null),
    ...(comingOf(w) >= n ? [arrived] : []),
    ...from.filter((x) => x.from.spot !== null),
    { key: "extra", label: "Extra bottle" },
  ];
}
const fromLabel = (s: Place, at: Place) =>
  s.spot === null ? (s.loc === at.loc ? "Was not placed" : `From ${placeName(s.loc)}`) : `From ${s.loc === at.loc ? "" : `${placeName(s.loc)} · `}${spotName(s.spot)}`;

/** "E1" for a box at the same place, "Home · Rack 2" for one at the other. */
const placeText = (p: Place, at: Place) => (p.loc === at.loc ? spotName(p.spot) : p.spot === null ? placeName(p.loc) : `${placeName(p.loc)} · ${spotName(p.spot)}`);

/** "1 not placed now, still in your count, 2 moved to E1": what was saved, the same things added up. */
export function fixText(at: Place, fixes: Fix[]): string {
  const said = new Map<string, number>();
  for (const f of fixes) {
    const t =
      f.what === "lost" ? "not placed now, but still in your count"
      : f.what === "moved" ? `moved to ${placeText(f.to, at)}`
      : f.what === "opened" ? "opened today"
      : f.what === "removed" ? `taken off (${reasonLabel(f.reason).toLowerCase()})`
      : f.what === "from" ? (f.from.spot === null && f.from.loc === at.loc ? "placed here" : `moved here from ${placeText(f.from, at)}`)
      : f.what === "arrived" ? "arrived"
      : "added to your count";
    said.set(t, (said.get(t) ?? 0) + f.n);
  }
  return [...said].map(([t, n]) => `${n} ${t}`).join("; ");
}
