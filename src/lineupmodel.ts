// A tasting's line-up: where to pull each reserved bottle from, which note goes
// with each wine, and how the wines scored. Pure (type-only imports apart from
// spot names), so it can be unit-tested.

import { shortName, type Tasting, type Wine } from "./data";
import type { Draft } from "./drafts";
import type { Opening } from "./historymodel";
import type { Location } from "./locations";
import { scoreGuess, hasGuess, isHit } from "./blindmodel";
import { sourceKey, sourcesOf, spotName, type Source } from "./spots";
import { localToday, reservations, type Occasion, type RsRow } from "./reservemodel";
import { blindOrder, isBlind } from "./reveal";

// ---- where to pull bottles from --------------------------------------------------------

const isNya = (w: Pick<Wine, "status">) => (w.status ?? "").trim().toUpperCase() === "NYA";

/**
 * Where to take `need` bottles of a wine from: the place you chose, else Home
 * before K Cellars, a box before loose bottles, a box that holds them all, then the fullest.
 */
export function pickSources(w: Wine, need: number, prefer?: string): { from: Source; n: number }[] {
  const all = sourcesOf(w).filter((s) => s.n > 0);
  const order = [...all].sort(
    (a, b) =>
      Number(sourceKey(b) === prefer) - Number(sourceKey(a) === prefer) ||
      Number(a.loc !== "Home") - Number(b.loc !== "Home") ||
      Number(a.spot === null) - Number(b.spot === null) ||
      Number(b.n >= need) - Number(a.n >= need) ||
      b.n - a.n,
  );
  const out: { from: Source; n: number }[] = [];
  let left = need;
  for (const s of order) {
    if (left <= 0) break;
    const n = Math.min(left, s.n);
    out.push({ from: s, n });
    left -= n;
  }
  return out;
}

export interface PullItem {
  wine: Wine;
  row: RsRow;
  n: number;
  from: Source;
  /** Other places with this wine (to pull from instead). */
  others: Source[];
  /** For the tick: wine and place. */
  key: string;
}

export interface PullGroup {
  /** "nya": not arrived yet. */
  loc: Location | "nya";
  spot: string | null;
  items: PullItem[];
}

export const pullKey = (wineId: string, s: { loc: Location; spot: string | null }) => `${wineId}|${sourceKey(s)}`;

const spotOrder = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b, undefined, { numeric: true });

/** The bottles still held for a tasting, by where they are: K Cellars boxes, Home racks, then not arrived yet. */
export function pullList(t: Occasion, wines: Map<string, Wine>, picks: Record<string, string> = {}): PullGroup[] {
  const groups: PullGroup[] = [];
  const group = (loc: PullGroup["loc"], spot: string | null) => {
    let g = groups.find((x) => x.loc === loc && x.spot === spot);
    if (!g) groups.push((g = { loc, spot, items: [] }));
    return g;
  };
  for (const row of t.rows) {
    const w = wines.get(row.wineId);
    if (!w || row.bottles <= 0) continue;
    if (isNya(w)) {
      const from = { loc: "K Cellars" as Location, spot: null, n: row.bottles };
      group("nya", null).items.push({ wine: w, row, n: row.bottles, from, others: [], key: `${row.wineId}|nya` });
      continue;
    }
    const parts = pickSources(w, row.bottles, picks[row.wineId]);
    for (const p of parts) {
      const others = sourcesOf(w).filter((s) => s.n > 0 && sourceKey(s) !== sourceKey(p.from));
      group(p.from.loc, p.from.spot).items.push({ wine: w, row, n: p.n, from: p.from, others, key: pullKey(row.wineId, p.from) });
    }
  }
  const locRank = (l: PullGroup["loc"]) => (l === "K Cellars" ? 0 : l === "Home" ? 1 : 2);
  return groups.sort((a, b) => locRank(a.loc) - locRank(b.loc) || spotOrder(a.spot, b.spot));
}

const title = (w: Pick<Wine, "producer" | "name" | "vintage">) => [w.producer, shortName(w), w.vintage].filter(Boolean).join(" ");

/** The pull list as text, to send to whoever fetches the bottles. */
export function pullText(t: Occasion, groups: PullGroup[], when: string): string {
  const out: string[] = [[t.name || "Tasting", when].filter(Boolean).join(" · ")];
  let loc: PullGroup["loc"] | null = null;
  for (const g of groups) {
    if (g.loc !== loc) {
      out.push("", g.loc === "nya" ? "Not arrived yet" : g.loc);
      loc = g.loc;
    }
    const head = g.loc === "nya" ? "" : `${g.spot === null ? "Not placed" : spotName(g.spot)}: `;
    out.push(`${head}${g.items.map((i) => `${title(i.wine)} ×${i.n}`).join("; ")}`);
  }
  return out.join("\n");
}

// ---- notes for the line-up ------------------------------------------------------------

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
const isIso = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);
const near = (a: string | null | undefined, days: number[]) => isIso(a) && days.some((d) => Math.abs(dayNumber(a) - d) <= 1);

/** When this wine was drunk at the tasting: its bottles' opening dates, else the tasting's date. */
export function lineDates(row: RsRow, history: Opening[], tastingDate: string | null): string[] {
  const opened = row.openIds.map((id) => history.find((o) => o.openId === id)?.date).filter(isIso);
  return opened.length ? [...new Set(opened)] : isIso(tastingDate) ? [tastingDate] : [];
}

/** The date a new note for this wine gets: when it was opened, else the tasting's date (if gone), else today. */
export function noteDate(row: RsRow, history: Opening[], tastingDate: string | null, today = localToday()): string {
  const d = lineDates(row, history, tastingDate)[0];
  return d && d <= today ? d : today;
}

/** Before notes named their tasting: this wine's note from it, the same wine tasted within a day of when it was opened. */
export function noteForLine(row: RsRow, tastings: Tasting[], history: Opening[], tastingDate: string | null): Tasting | null {
  const days = lineDates(row, history, tastingDate).map(dayNumber);
  if (!days.length) return null;
  const hits = tastings.filter((t) => t.wineId === row.wineId && near(t.dateTasted, days));
  return hits.sort((a, b) => (b.tastingId ?? "").localeCompare(a.tastingId ?? ""))[0] ?? null;
}

/** A draft started for this wine at the tasting. */
export function draftForLine(row: RsRow, drafts: Draft[], history: Opening[], tastingDate: string | null): Draft | null {
  const days = lineDates(row, history, tastingDate).map(dayNumber);
  return drafts.find((d) => d.note.wineId === row.wineId && (!days.length || !d.note.dateTasted || near(d.note.dateTasted, days))) ?? null;
}

/** One glass of a tasting: a reserved wine, a note written at it, or both. */
export interface LineResult {
  key: string;
  /** The reserved wine (none for a note of a wine that wasn't reserved, like a friend's bottle). */
  row: RsRow | null;
  /** Place in the pouring order (1 = first). */
  glass: number;
  note: Tasting | null;
  draft: Draft | null;
  score: number | null;
}

/**
 * Each glass of a tasting with its note (or draft) and score, in pouring order. Those
 * with no place set come last: its reserved wines, each with its note, then the
 * other notes written at it, then the drafts (blind ones in their order).
 */
export function lineResults(t: Occasion): LineResult[] {
  const notes = [...t.notes];
  const drafts = [...blindOrder(t.drafts), ...t.drafts.filter((d) => !isBlind(d)).sort((a, b) => a.draftId.localeCompare(b.draftId))];
  const take = <T,>(xs: T[], hit: (x: T) => boolean): T | null => {
    const i = xs.findIndex(hit);
    return i < 0 ? null : xs.splice(i, 1)[0];
  };
  const out: LineResult[] = t.rows.map((row) => {
    const note = take(notes, (n) => !!row.wineId && n.wineId === row.wineId);
    const draft = note ? null : take(drafts, (d) => !!row.wineId && d.note.wineId === row.wineId);
    return { key: row.rowId, row, glass: 0, note, draft, score: note?.score ?? draft?.note.score ?? null };
  });
  for (const n of notes) out.push({ key: `n-${n.tastingId}`, row: null, glass: 0, note: n, draft: null, score: n.score });
  for (const d of drafts) out.push({ key: `d-${d.draftId}`, row: null, glass: 0, note: null, draft: d, score: d.note.score });
  return out.sort((a, b) => (pourOf(a) ?? 9999) - (pourOf(b) ?? 9999)).map((r, i) => ({ ...r, glass: i + 1 }));
}

/** A glass's place in the pouring order as saved: its reserved row's, else its note's or draft's. */
export const pourOf = (r: Pick<LineResult, "row" | "note" | "draft">): number | null =>
  (r.row ? r.row.pour : (r.note ?? r.draft?.note)?.pour) ?? null;

/** A glass that was drunk: a wine opened for it, or one with a note or draft. */
export const wasPoured = (r: LineResult) => (r.row?.opened ?? 0) > 0 || !!r.note || !!r.draft;

/**
 * For moving tastings to the Tastings sheet: each reserved tasting's notes and
 * drafts as found before notes named their tasting (same wine, within a day of
 * when it was drunk), to put on it.
 */
export function legacyLinks(
  rows: RsRow[],
  data: { tastings: Tasting[]; drafts: Draft[]; history: Opening[] },
): { notes: { id: string; to: string }[]; drafts: { id: string; to: string }[] } {
  const notes: { id: string; to: string }[] = [];
  const drafts: { id: string; to: string }[] = [];
  const taken = new Set<string>();
  for (const t of reservations(rows)) {
    for (const row of t.rows) {
      const n = noteForLine(row, data.tastings.filter((x) => !x.occasionId && !taken.has(`n${x.tastingId}`)), data.history, t.date);
      if (n?.tastingId) {
        taken.add(`n${n.tastingId}`);
        notes.push({ id: n.tastingId, to: t.id });
        continue;
      }
      const d = draftForLine(row, data.drafts.filter((x) => !x.note.occasionId && !taken.has(`d${x.draftId}`)), data.history, t.date);
      if (d) {
        taken.add(`d${d.draftId}`);
        drafts.push({ id: d.draftId, to: t.id });
      }
    }
  }
  return { notes, drafts };
}

export interface TastingSummary {
  /** Wines opened. */
  wines: number;
  /** Average score of the opened wines with notes (rounded), or null. */
  avg: number | null;
  /** Highest score, or null. */
  best: number | null;
  /** Blind guesses that were right (a vintage one year off too), and guesses that could be marked. */
  right: number;
  guessed: number;
}

export function summarise(results: LineResult[]): TastingSummary {
  const opened = results.filter(wasPoured);
  const scores = opened.map((r) => r.note?.score).filter((s): s is number => typeof s === "number");
  let right = 0;
  let guessed = 0;
  for (const r of opened) {
    const n = r.note;
    if (!n?.blind || !hasGuess(n.guess)) continue;
    for (const g of scoreGuess(n.guess!, n)) {
      if (g.mark === "none") continue;
      guessed++;
      if (isHit(g.mark)) right++;
    }
  }
  return {
    wines: opened.length,
    avg: scores.length ? Math.round(scores.reduce((s, x) => s + x, 0) / scores.length) : null,
    best: scores.length ? Math.max(...scores) : null,
    right,
    guessed,
  };
}
