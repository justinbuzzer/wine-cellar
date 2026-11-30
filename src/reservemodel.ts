// Reserved bottles: wines held back from drinking for a tasting (a themed dinner,
// a vertical…). One row per wine per tasting in the "Reserved" table; the
// tasting's name, date and note are repeated on each of its rows. Bottles are
// counted per wine, not per box: "2 of this wine", any 2 of them. Pure
// (type-only imports apart from date parsing), so it can be unit-tested.

import type { Cell, Wine } from "./data";
import { toIsoDate } from "./historymodel";

export const RS_COLUMNS = [
  "RowID", "TastingID", "Tasting", "Date", "Note", "WineID", "Producer", "Name", "Vintage", "Bottles", "Added",
] as const;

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
  bottles: number;
  /** "YYYY-MM-DD" reserved. */
  added: string | null;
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
  };
}

export interface Reservation {
  id: string;
  name: string;
  date: string | null;
  note: string;
  rows: RsRow[];
}

export const tastingTitle = (t: Pick<Reservation, "name">) => t.name || "Tasting";

/** Today as "YYYY-MM-DD" (local time). */
export function localToday(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Rows grouped into tastings: the next one first, then those with no date, then past ones (latest first). */
export function reservations(rows: RsRow[], today = localToday()): Reservation[] {
  const m = new Map<string, Reservation>();
  for (const r of rows) {
    if (!r.tastingId) continue;
    const t = m.get(r.tastingId) ?? { id: r.tastingId, name: r.tasting, date: r.date, note: r.note, rows: [] };
    t.rows.push(r);
    if (r.tasting && !t.name) t.name = r.tasting;
    if (r.date && !t.date) t.date = r.date;
    if (r.note && !t.note) t.note = r.note;
    m.set(r.tastingId, t);
  }
  const rank = (t: Reservation) => (t.date === null ? 1 : t.date >= today ? 0 : 2);
  return [...m.values()].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) return a.date!.localeCompare(b.date!);
    if (ra === 2) return b.date!.localeCompare(a.date!);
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
    if (take === r.bottles) out.remove.push(r.rowId);
    else out.set.push({ rowId: r.rowId, cells: { Bottles: r.bottles - take } });
  }
  return out;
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
