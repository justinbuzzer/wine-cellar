// Tastings: one record for a tasting, planned or done. The "Tastings" sheet has a
// row per tasting (name, date, who/where). Its bottles held back from drinking are
// on the "Reserved" sheet, one row per wine per tasting, counted per wine, not per
// box ("2 of this wine", any 2 of them); bottles opened for it stay on its row
// (Opened, and their OpenIDs), so it keeps its line-up once drunk, and Pour is the
// pouring order. Notes and drafts written at it name it in their "Tasting" column.
// Pure (type-only imports apart from date parsing), so it can be unit-tested.

import type { Cell, Tasting, Wine } from "./data";
import type { Draft } from "./drafts";
import { toIsoDate } from "./historymodel";

export const RS_COLUMNS = [
  "RowID", "TastingID", "WineID", "Producer", "Name", "Vintage", "Bottles", "Added", "Opened", "OpenIDs", "Pour",
] as const;

/** Columns the first version repeated on every row: the tasting's name, date and note, now on the Tastings sheet. */
export const RS_MOVED_COLUMNS = ["Tasting", "Date", "Note"] as const;

/** Columns added after the first version (added to an existing table the first time it's written). */
export const RS_LATER_COLUMNS = ["Opened", "OpenIDs", "Pour"] as const;

export interface RsRow {
  rowId: string;
  tastingId: string;
  /** The tasting's name, date and who/where: from the Tastings sheet (or this row, before they moved there). */
  tasting: string;
  /** "YYYY-MM-DD", or null when the tasting has no date yet. */
  date: string | null;
  note: string;
  wineId: string;
  producer: string | null;
  name: string | null;
  vintage: number | "NV" | null;
  /** Bottles still held (not opened yet). */
  bottles: number;
  /** "YYYY-MM-DD" reserved. */
  added: string | null;
  /** Bottles opened for the tasting. */
  opened: number;
  /** Their entries in the bottle history. */
  openIds: string[];
  /** Place in the pouring order (1 = first), or null if not set. */
  pour: number | null;
}

const str = (v: Cell | undefined): string | null => (v === null || v === undefined ? null : String(v).trim() || null);
const num = (v: Cell | undefined): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

export function toRsRow(r: Record<string, Cell>): RsRow {
  const v = r["Vintage"];
  return {
    rowId: str(r["RowID"] ?? null) ?? "",
    tastingId: str(r["TastingID"] ?? null) ?? "",
    tasting: str(r["Tasting"] ?? null) ?? "",
    date: toIsoDate(r["Date"] ?? null),
    note: str(r["Note"] ?? null) ?? "",
    wineId: str(r["WineID"] ?? null) ?? "",
    producer: str(r["Producer"] ?? null),
    name: str(r["Name"] ?? null),
    vintage: typeof v === "string" && v.trim().toUpperCase() === "NV" ? "NV" : num(v) === null ? null : Math.round(num(v)!),
    bottles: Math.max(0, Math.round(num(r["Bottles"] ?? null) ?? 0)),
    added: toIsoDate(r["Added"] ?? null),
    opened: Math.max(0, Math.round(num(r["Opened"] ?? null) ?? 0)),
    openIds: (str(r["OpenIDs"] ?? null) ?? "").split(/[\s,;]+/).filter(Boolean),
    pour: num(r["Pour"] ?? null),
  };
}

// ---- the Tastings sheet: one row per tasting ------------------------------------------

export const TS_COLUMNS = ["TastingID", "Tasting", "Date", "Where", "Added"] as const;

export interface TsRow {
  id: string;
  name: string;
  /** "YYYY-MM-DD", or null when it has no date yet. */
  date: string | null;
  /** Who with, or where. */
  where: string;
  /** "YYYY-MM-DD" it was made. */
  added: string | null;
}

export function toTsRow(r: Record<string, Cell>): TsRow {
  return {
    id: str(r["TastingID"] ?? null) ?? "",
    name: str(r["Tasting"] ?? null) ?? "",
    date: toIsoDate(r["Date"] ?? null),
    where: str(r["Where"] ?? null) ?? "",
    added: toIsoDate(r["Added"] ?? null),
  };
}

/** A tasting: planned (its reserved bottles) or done (its notes), or both. */
export interface Occasion {
  id: string;
  name: string;
  date: string | null;
  /** Who with, or where (each note's "Source"). */
  where: string;
  /** Its reserved wines in pouring order (none for a tasting of notes only). */
  rows: RsRow[];
  /** Notes written at it, in the order written. */
  notes: Tasting[];
  /** Drafts started for it (blind ones waiting for their wine among them). */
  drafts: Draft[];
  /** Bottles still held. */
  held: number;
  /** Bottles opened for it. */
  opened: number;
  /** Its date has gone, or nothing is held and it has been drunk (bottles opened or notes written). */
  past: boolean;
}

export const tastingTitle = (t: Pick<Occasion, "name">) => t.name || "Tasting";

/** Today as "YYYY-MM-DD" (local time). */
export function localToday(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Pouring order: by Pour, then the order reserved. */
export const byPour = (a: RsRow, b: RsRow) => (a.pour ?? 9999) - (b.pour ?? 9999) || a.rowId.localeCompare(b.rowId);

/** Reserved rows with their tasting's name, date and who/where from the Tastings sheet. */
export function withHeaders(rows: RsRow[], events: TsRow[] | null): RsRow[] {
  if (!events?.length) return rows;
  const by = new Map(events.map((e) => [e.id, e] as const));
  return rows.map((r) => {
    const e = by.get(r.tastingId);
    return e && (r.tasting !== e.name || r.date !== e.date || r.note !== e.where) ? { ...r, tasting: e.name, date: e.date, note: e.where } : r;
  });
}

export interface OccasionData {
  /** The Tastings sheet (null until it's made). */
  events: TsRow[] | null;
  reserved: RsRow[];
  tastings: Tasting[];
  drafts: Draft[];
}

/**
 * Every tasting, from the Tastings sheet and the reserved bottles (a tasting known
 * only from its reserved rows, before the sheet has it, counts too), with its notes
 * and drafts. Planned ones first (the next one first, then those with no date),
 * then past ones (latest first).
 */
export function occasionsOf(d: OccasionData, today = localToday()): Occasion[] {
  const m = new Map<string, Occasion>();
  const blank = (id: string): Occasion => ({ id, name: "", date: null, where: "", rows: [], notes: [], drafts: [], held: 0, opened: 0, past: false });
  for (const e of d.events ?? []) {
    if (e.id && !m.has(e.id)) m.set(e.id, { ...blank(e.id), name: e.name, date: e.date, where: e.where });
  }
  const listed = new Set(m.keys());
  for (const r of d.reserved) {
    if (!r.tastingId) continue;
    const t = m.get(r.tastingId) ?? blank(r.tastingId);
    t.rows.push(r);
    if (!listed.has(t.id)) {
      if (r.tasting && !t.name) t.name = r.tasting;
      if (r.date && !t.date) t.date = r.date;
      if (r.note && !t.where) t.where = r.note;
    }
    m.set(r.tastingId, t);
  }
  for (const n of d.tastings) if (n.occasionId) m.get(n.occasionId)?.notes.push(n);
  for (const x of d.drafts) if (x.note.occasionId) m.get(x.note.occasionId)?.drafts.push(x);
  for (const t of m.values()) {
    t.rows.sort(byPour);
    t.notes.sort((a, b) => (a.tastingId ?? "").localeCompare(b.tastingId ?? ""));
    t.held = t.rows.reduce((s, r) => s + r.bottles, 0);
    t.opened = t.rows.reduce((s, r) => s + r.opened, 0);
    t.past = (t.date !== null && t.date < today) || (t.held === 0 && (t.opened > 0 || t.notes.length > 0 || t.drafts.length > 0));
  }
  const rank = (t: Occasion) => (t.past ? 2 : t.date === null ? 1 : 0);
  return [...m.values()].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) return a.date!.localeCompare(b.date!);
    if (ra === 2 && a.date !== b.date) return a.date === null ? 1 : b.date === null ? -1 : b.date.localeCompare(a.date);
    return b.id.localeCompare(a.id);
  });
}

/** Tastings known from reserved rows alone (their names and dates on the rows). */
export const reservations = (rows: RsRow[], today = localToday()): Occasion[] =>
  occasionsOf({ events: null, reserved: rows, tastings: [], drafts: [] }, today);

/** The tasting a note written on `date` goes with: one dated that day (the latest made, if several). */
export function defaultOccasion(list: Occasion[], date: string): Occasion | undefined {
  if (!date) return undefined;
  return list.filter((t) => t.date === date).sort((a, b) => b.id.localeCompare(a.id))[0];
}

/** Notes (and drafts) on no tasting that share a day, wherever they were: each group could be a tasting. */
export interface NoteGroup {
  /** The day. */
  key: string;
  date: string;
  /** Who/where, when every note has the same ("" otherwise). */
  source: string;
  notes: Tasting[];
  drafts: Draft[];
}

const sourceKey = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/\p{Mn}/gu, "").trim().toLowerCase();
const sourcesIn = (g: NoteGroup) => [...g.notes, ...g.drafts.map((d) => d.note)].map((n) => n.source);

/** The who/where all these share, or "": one wine's own source isn't the whole tasting's. */
export const sharedSource = (sources: (string | null)[]): string =>
  new Set(sources.map(sourceKey)).size === 1 ? (sources[0] ?? "").trim() : "";

/** "Not a tasting" was tapped for this day. (It was once kept per day and who/where: "2026-12-24|home".) */
export const isDismissed = (g: NoteGroup, gone: string[]): boolean =>
  gone.includes(g.key) || sourcesIn(g).every((s) => gone.includes(`${g.date}|${sourceKey(s)}`));

export function noteGroups(tastings: Tasting[], drafts: Draft[], min = 2): NoteGroup[] {
  const m = new Map<string, NoteGroup>();
  const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
  const add = (date: string | null, f: (g: NoteGroup) => void) => {
    if (!date) return;
    const g = m.get(date) ?? { key: date, date, source: "", notes: [], drafts: [] };
    f(g);
    m.set(date, g);
  };
  for (const n of tastings) if (!n.occasionId) add(day(n.dateTasted), (g) => g.notes.push(n));
  for (const x of drafts) if (!x.note.occasionId) add(day(x.note.dateTasted), (g) => g.drafts.push(x));
  const groups = [...m.values()].filter((g) => g.notes.length + g.drafts.length >= min).sort((a, b) => b.date.localeCompare(a.date));
  return groups.map((g) => ({ ...g, source: sharedSource(sourcesIn(g)) }));
}

/** A wine's reserved bottles: the total, and how many each tasting holds. */
export interface Held {
  total: number;
  by: { id: string; name: string; date: string | null; bottles: number }[];
}

export function reservedByWine(rows: RsRow[]): Map<string, Held> {
  const m = new Map<string, Held>();
  for (const t of reservations(rows)) {
    for (const r of t.rows) {
      if (!r.wineId || r.bottles <= 0) continue;
      const h = m.get(r.wineId) ?? { total: 0, by: [] };
      h.total += r.bottles;
      const at = h.by.find((b) => b.id === t.id);
      if (at) at.bottles += r.bottles;
      else h.by.push({ id: t.id, name: tastingTitle(t), date: t.date, bottles: r.bottles });
      m.set(r.wineId, h);
    }
  }
  return m;
}

/** Bottles of a wine reserved (never more than you have). */
export const reservedOf = (wine: Pick<Wine, "qty">, held: Held | undefined): number => Math.min(wine.qty, held?.total ?? 0);

/** Bottles of a wine you can drink, sell or offer: what you have less what's reserved. */
export const freeOf = (wine: Pick<Wine, "qty">, held: Held | undefined): number => Math.max(0, wine.qty - (held?.total ?? 0));

/** "Burgundy 2015 night" or "Burgundy 2015 night and Riesling vertical". */
export function heldText(held: Held): string {
  const names = held.by.map((b) => b.name);
  return names.length <= 1 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Bottles taken off a tasting, with the row as it was (to put them back on Undo). */
export interface Cut {
  row: RsRow;
  bottles: number;
}

export interface RsChange {
  set: { rowId: string; cells: Record<string, Cell> }[];
  remove: string[];
  cuts: Cut[];
}

/**
 * Brings a wine's reserved bottles down to `keep`: first from the tasting `first`
 * (the one a bottle was opened for), then from past tastings, then ones with no
 * date, then the furthest away.
 */
export function trimChanges(rows: RsRow[], wineId: string, keep: number, first?: string, today = localToday()): RsChange {
  const out: RsChange = { set: [], remove: [], cuts: [] };
  const mine = rows.filter((r) => r.wineId === wineId && r.bottles > 0);
  let over = mine.reduce((n, r) => n + r.bottles, 0) - Math.max(0, keep);
  if (over <= 0) return out;
  const rank = (r: RsRow) => (r.tastingId === first ? 0 : r.date !== null && r.date < today ? 1 : r.date === null ? 2 : 3);
  const order = [...mine].sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? b.date!.localeCompare(a.date!) : 0) || b.rowId.localeCompare(a.rowId));
  for (const r of order) {
    if (over <= 0) break;
    const take = Math.min(over, r.bottles);
    over -= take;
    out.cuts.push({ row: r, bottles: take });
    // A wine already opened for the tasting stays on it (its line-up), with none left held.
    if (take === r.bottles && !r.opened) out.remove.push(r.rowId);
    else out.set.push({ rowId: r.rowId, cells: { Bottles: r.bottles - take } });
  }
  return out;
}

/** A bottle opened for a tasting: which row it came off (filled in once marked), for Undo. */
export interface OpenMark {
  tastingId: string;
  wineId: string;
  openId: string | null;
  rowId?: string;
}

/**
 * Cells for rows after bottles were opened for their tasting (one fewer held, one
 * more opened, its history entry noted), or, with `undo`, put back. Several marks
 * on one row add up. Marks with no row to go on are left out.
 */
export function markChanges(rows: RsRow[], marks: OpenMark[], undo = false): { set: { rowId: string; cells: Record<string, Cell> }[]; marked: OpenMark[] } {
  const now = new Map<string, RsRow>(rows.map((r) => [r.rowId, { ...r, openIds: [...r.openIds] }]));
  const touched = new Set<string>();
  const marked: OpenMark[] = [];
  for (const k of marks) {
    const mine = [...now.values()].filter((r) => r.tastingId === k.tastingId && r.wineId === k.wineId).sort(byPour);
    const r =
      (k.rowId ? now.get(k.rowId) : undefined) ??
      (undo ? mine.find((x) => k.openId && x.openIds.includes(k.openId)) ?? mine.find((x) => x.opened > 0) : mine.find((x) => x.bottles > 0) ?? mine[0]);
    if (!r) continue;
    if (undo) {
      r.bottles += 1;
      r.opened = Math.max(0, r.opened - 1);
      if (k.openId) r.openIds = r.openIds.filter((x) => x !== k.openId);
    } else {
      r.bottles = Math.max(0, r.bottles - 1);
      r.opened += 1;
      if (k.openId) r.openIds.push(k.openId);
    }
    touched.add(r.rowId);
    marked.push({ ...k, rowId: r.rowId });
  }
  const set = [...touched].map((id) => {
    const r = now.get(id)!;
    return { rowId: id, cells: { Bottles: r.bottles, Opened: r.opened || "", OpenIDs: r.openIds.join(", ") } as Record<string, Cell> };
  });
  return { set, marked };
}

/** "RT-20261130-1405" */
export function newTastingId(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `RT-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** "Sat 13 Dec" (this year) or "13 Dec 2027". */
export function tastingDay(iso: string | null, today = localToday()): string {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  return iso.slice(0, 4) === today.slice(0, 4)
    ? d.toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short" })
    : d.toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" });
}
