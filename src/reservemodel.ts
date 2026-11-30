// Reserved bottles: wines held back from drinking for a tasting (a themed dinner,
// a vertical…). One row per wine per tasting in the "Reserved" table; the
// tasting's name, date and note are repeated on each of its rows. Bottles are
// counted per wine, not per box: "2 of this wine", any 2 of them. Bottles opened
// for the tasting stay on its row (Opened, and their OpenIDs), so a tasting keeps
// its line-up once it's been drunk; Pour is the line-up's pouring order. Pure
// (type-only imports apart from date parsing), so it can be unit-tested.

import type { Cell, Wine } from "./data";
import { toIsoDate } from "./historymodel";

export const RS_COLUMNS = [
  "RowID", "TastingID", "Tasting", "Date", "Note", "WineID", "Producer", "Name", "Vintage", "Bottles", "Added",
  "Opened", "OpenIDs", "Pour",
] as const;

/** Columns added after the first version (added to an existing table the first time it's written). */
export const RS_LATER_COLUMNS = ["Opened", "OpenIDs", "Pour"] as const;

export interface RsRow {
  rowId: string;
  tastingId: string;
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

export interface Reservation {
  id: string;
  name: string;
  date: string | null;
  note: string;
  /** Its wines in pouring order. */
  rows: RsRow[];
  /** Bottles still held. */
  held: number;
  /** Bottles opened for it. */
  opened: number;
  /** Its date has gone, or every bottle has been opened. */
  past: boolean;
}

export const tastingTitle = (t: Pick<Reservation, "name">) => t.name || "Tasting";

/** Today as "YYYY-MM-DD" (local time). */
export function localToday(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Pouring order: by Pour, then the order reserved. */
export const byPour = (a: RsRow, b: RsRow) => (a.pour ?? 9999) - (b.pour ?? 9999) || a.rowId.localeCompare(b.rowId);

/** Rows grouped into tastings: the next one first, then those with no date, then past ones (latest first). */
export function reservations(rows: RsRow[], today = localToday()): Reservation[] {
  const m = new Map<string, Reservation>();
  for (const r of rows) {
    if (!r.tastingId) continue;
    const t = m.get(r.tastingId) ?? { id: r.tastingId, name: r.tasting, date: r.date, note: r.note, rows: [], held: 0, opened: 0, past: false };
    t.rows.push(r);
    if (r.tasting && !t.name) t.name = r.tasting;
    if (r.date && !t.date) t.date = r.date;
    if (r.note && !t.note) t.note = r.note;
    m.set(r.tastingId, t);
  }
  for (const t of m.values()) {
    t.rows.sort(byPour);
    t.held = t.rows.reduce((s, r) => s + r.bottles, 0);
    t.opened = t.rows.reduce((s, r) => s + r.opened, 0);
    t.past = (t.date !== null && t.date < today) || (t.held === 0 && t.opened > 0);
  }
  const rank = (t: Reservation) => (t.past ? 2 : t.date === null ? 1 : 0);
  return [...m.values()].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) return a.date!.localeCompare(b.date!);
    if (ra === 2 && a.date !== b.date) return a.date === null ? 1 : b.date === null ? -1 : b.date.localeCompare(a.date);
    return b.id.localeCompare(a.id);
  });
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
