// Tasting writes: the "Tastings" sheet (a row per tasting) and the "Reserved" sheet
// (bottles held for one), each made the first time it's needed, and the notes and
// drafts written at a tasting. Every change re-reads the table and finds rows by
// their ID, like the app's other tables.

import { headersOf, toTable, type Cell, type Tasting } from "./data";
import { withSession, type TableSnapshot, type Workbook } from "./graph";
import { appendLog, appendLogs, readLog, removeLog, removeLogs, type LogSpec } from "./logtable";
import {
  localToday, markChanges, reservations, RS_COLUMNS, RS_LATER_COLUMNS, RS_MOVED_COLUMNS, toRsRow, toTsRow, trimChanges, TS_COLUMNS,
  type Cut, type OpenMark, type RsRow, type TsRow,
} from "./reservemodel";
import { excelSerial } from "./notesmodel";
import { ensureColumns, locateById, setCells } from "./tableops";
import { linkNotesIn, pourNotesIn, type PourSet } from "./notes";
import { linkDraftsIn, pourDraftsIn, type Draft } from "./drafts";

export const RS_SPEC: LogSpec = {
  table: "Reserved",
  columns: RS_COLUMNS,
  idHeader: "RowID",
  idPrefix: "R",
  idWidth: 5,
  formats: { Date: "d mmm yyyy", Added: "d mmm yyyy" },
  numeric: ["Bottles", "Opened", "Pour"],
  what: "reserved bottles",
};

export function readReserves(wb: Workbook) {
  return readLog(wb, RS_SPEC.table);
}

export const TS_SPEC: LogSpec = {
  table: "Tastings",
  columns: TS_COLUMNS,
  idHeader: "TastingID",
  idPrefix: "RT-",
  idWidth: 4,
  keepIds: true,
  formats: { Date: "d mmm yyyy", Added: "d mmm yyyy" },
  what: "tastings",
};

/** The Tastings sheet's table, or null until it's made. */
export function readTastingList(wb: Workbook) {
  return readLog(wb, TS_SPEC.table);
}

/** The Reserved table still has the tasting's name, date and note on every row (from before the Tastings sheet). */
export const hasMovedColumns = (snap: TableSnapshot | null): boolean =>
  !!snap && RS_MOVED_COLUMNS.some((c) => headersOf(snap.values[0]).includes(c));

async function eventRows(wb: Workbook): Promise<TsRow[]> {
  const snap = await readTastingList(wb);
  return snap ? toTable(snap.values).rows.map(toTsRow).filter((e) => e.id) : [];
}

/**
 * Puts on the Tastings sheet every tasting known only from its reserved rows (the
 * name, date and note the first version kept on each row). Makes the sheet if
 * need be. Returns the table afterwards (null if there's still none).
 */
async function moveHeadersIn(wb: Workbook): Promise<TableSnapshot | null> {
  const snap = await readTastingList(wb);
  const held = await readReserves(wb);
  if (!hasMovedColumns(held)) return snap;
  const have = new Set(snap ? toTable(snap.values).rows.map(toTsRow).map((e) => e.id) : []);
  const rows = toTable(held!.values).rows.map(toRsRow).filter((r) => r.rowId && r.tastingId);
  const legacy = reservations(rows).filter((t) => !have.has(t.id));
  if (!legacy.length) return snap;
  const today = localToday();
  await appendLogs(wb, TS_SPEC, legacy.map((t) => {
    const added = t.rows.map((r) => r.added).filter((a): a is string => !!a).sort()[0] ?? today;
    return { TastingID: t.id, Tasting: t.name, Date: t.date ? excelSerial(t.date) : "", Where: t.where, Added: excelSerial(added) };
  }));
  return readTastingList(wb);
}

/** A tasting's row on the Tastings sheet. */
export interface Header {
  id: string;
  name: string;
  date: string | null;
  where: string;
}

/** Adds the tasting to the Tastings sheet, or changes its name, date or who/where. */
async function putHeaderIn(wb: Workbook, h: Header): Promise<void> {
  const snap = await moveHeadersIn(wb);
  const cells: Record<string, Cell> = { Tasting: h.name.trim(), Date: h.date ? excelSerial(h.date) : "", Where: h.where.trim() };
  if (snap) {
    const idCol = headersOf(snap.values[0]).indexOf(TS_SPEC.idHeader);
    if (snap.values.some((r, k) => k > 0 && String(r[idCol] ?? "") === h.id)) {
      await setCells(wb, locateById(snap, TS_SPEC.idHeader, h.id, "Tasting"), cells);
      return;
    }
  }
  await appendLog(wb, TS_SPEC, { TastingID: h.id, ...cells, Added: excelSerial(localToday()) });
}

/** One change to a tasting, made in one workbook session. */
export interface OccasionChange {
  /** Make the tasting, or change its name, date or who/where. */
  header?: Header;
  /** Bottles held for it: rows to change, add or take off. */
  rows?: RsWrite;
  /** Notes and drafts to put on a tasting (or, with to: "", take off theirs). */
  link?: { notes: string[]; drafts: string[]; to: string };
  /** Places in the pouring order for its notes and drafts of wines that weren't reserved (a reserved wine's is on its row). */
  order?: { notes: PourSet[]; drafts: PourSet[] };
  /** Take the tasting off the Tastings sheet. */
  drop?: string;
}

export interface OccasionResult {
  events: TsRow[];
  rows: RsRow[];
  /** Notes and drafts changed. */
  notes: Tasting[];
  drafts: Draft[];
}

/**
 * The one way a tasting is written: made or changed, its bottles reserved or freed,
 * notes and drafts put on it or taken off, or deleted. Returns the Tastings sheet
 * and the reserved rows afterwards, and the notes and drafts changed.
 */
export function saveOccasion(itemId: string, c: OccasionChange): Promise<OccasionResult> {
  return withSession(itemId, async (wb) => {
    if (c.header) await putHeaderIn(wb, c.header);
    const notes = c.link ? await linkNotesIn(wb, c.link.notes, c.link.to) : [];
    const drafts = c.link ? await linkDraftsIn(wb, c.link.drafts, c.link.to) : [];
    if (c.order) {
      notes.push(...(await pourNotesIn(wb, c.order.notes)));
      drafts.push(...(await pourDraftsIn(wb, c.order.drafts)));
    }
    // Last, so trying again after a failure doesn't add the same wines twice.
    if (c.rows) await apply(wb, c.rows);
    if (c.drop) await removeLog(wb, TS_SPEC, c.drop);
    return { events: await eventRows(wb), rows: await allRows(wb), notes, drafts };
  });
}

/**
 * Once: moves the tastings the first version kept on the Reserved sheet to the
 * Tastings sheet, puts each one's notes and drafts on it (`links`), then takes the
 * name, date and note columns off the Reserved sheet. Running it again changes nothing.
 */
export function moveTastings(itemId: string, links: { notes: { id: string; to: string }[]; drafts: { id: string; to: string }[] }): Promise<OccasionResult> {
  return withSession(itemId, async (wb) => {
    await moveHeadersIn(wb);
    const have = new Set((await eventRows(wb)).map((e) => e.id));
    const held = await readReserves(wb);
    const ids = new Set(held ? toTable(held.values).rows.map(toRsRow).map((r) => r.tastingId).filter(Boolean) : []);
    const missing = [...ids].filter((id) => !have.has(id));
    if (missing.length) throw new Error(`${missing.length} tasting${missing.length === 1 ? "" : "s"} couldn't be put on the Tastings sheet. Nothing was taken off the Reserved sheet.`);
    const notes: Tasting[] = [];
    const drafts: Draft[] = [];
    for (const to of new Set(links.notes.map((l) => l.to))) notes.push(...(await linkNotesIn(wb, links.notes.filter((l) => l.to === to).map((l) => l.id), to)));
    for (const to of new Set(links.drafts.map((l) => l.to))) drafts.push(...(await linkDraftsIn(wb, links.drafts.filter((l) => l.to === to).map((l) => l.id), to)));
    if (held) for (const c of RS_MOVED_COLUMNS) if (headersOf(held.values[0]).includes(c)) await wb.deleteTableColumn(RS_SPEC.table, c);
    return { events: await eventRows(wb), rows: await allRows(wb), notes, drafts };
  });
}

/** The table with every column the app writes (columns added since it was made are added now). */
async function current(wb: Workbook): Promise<TableSnapshot | null> {
  const snap = await readReserves(wb);
  return snap ? ensureColumns(wb, RS_SPEC.table, snap, RS_LATER_COLUMNS) : null;
}

/** Every reserved row, read fresh. */
export async function readReserveRows(wb: Workbook): Promise<RsRow[]> {
  return allRows(wb);
}

async function allRows(wb: Workbook): Promise<RsRow[]> {
  const snap = await readReserves(wb);
  return snap ? toTable(snap.values).rows.map(toRsRow).filter((r) => r.rowId && r.tastingId) : [];
}

export interface RsWrite {
  set?: { rowId: string; cells: Record<string, Cell> }[];
  add?: Record<string, Cell>[];
  remove?: string[];
}

async function apply(wb: Workbook, change: RsWrite): Promise<void> {
  const snap = change.set?.length || change.add?.length ? await current(wb) : null;
  if (change.set?.length) {
    if (!snap) throw new Error("The Reserved table is missing. Reload and try again.");
    for (const s of change.set) await setCells(wb, locateById(snap, "RowID", s.rowId, "reserved row"), s.cells);
  }
  if (change.add?.length) await appendLogs(wb, RS_SPEC, change.add);
  await removeLogs(wb, RS_SPEC, change.remove ?? []);
}

/** Changes rows: cells to set, rows to add and rows to remove. Returns every reserved row afterwards. */
export function changeReserves(itemId: string, change: RsWrite): Promise<RsRow[]> {
  return withSession(itemId, async (wb) => {
    await apply(wb, change);
    return allRows(wb);
  });
}

/** A new row's cells (dates as Excel dates). The tasting's name and date are on the Tastings sheet. */
export function rowCells(
  r: Pick<RsRow, "tastingId" | "wineId" | "producer" | "name" | "vintage" | "bottles"> & Partial<Pick<RsRow, "opened" | "openIds" | "pour">>,
  added: string,
): Record<string, Cell> {
  return {
    TastingID: r.tastingId,
    WineID: r.wineId, Producer: r.producer ?? "", Name: r.name ?? "", Vintage: r.vintage ?? "",
    Bottles: r.bottles, Added: excelSerial(added),
    Opened: r.opened || "", OpenIDs: (r.openIds ?? []).join(", "), Pour: r.pour ?? "",
  };
}

/** Within a session: notes bottles opened for their tastings (or, with `undo`, puts them back). Returns the marks made. */
export async function markOpenedIn(wb: Workbook, marks: OpenMark[], undo = false): Promise<OpenMark[]> {
  if (!marks.length) return [];
  const c = markChanges(await allRows(wb), marks, undo);
  if (c.set.length) await apply(wb, { set: c.set });
  return c.marked;
}

/** Bottles opened for their tastings: one fewer held and one more opened on each. Returns every row and the marks (for Undo). */
export function markOpened(itemId: string, marks: OpenMark[]): Promise<{ rows: RsRow[]; marked: OpenMark[] }> {
  return withSession(itemId, async (wb) => {
    const marked = await markOpenedIn(wb, marks);
    return { rows: await allRows(wb), marked };
  });
}

/** Undo of markOpened. */
export function unmarkOpened(itemId: string, marked: OpenMark[]): Promise<RsRow[]> {
  return withSession(itemId, async (wb) => {
    await markOpenedIn(wb, marked, true);
    return allRows(wb);
  });
}

/**
 * Brings wines' reserved bottles down to `keep` (see trimChanges), working from the
 * table as it is now, so running it twice changes nothing more. Returns every row
 * afterwards and what was taken off.
 */
export function trimReserved(itemId: string, targets: { wineId: string; keep: number; first?: string }[]): Promise<{ rows: RsRow[]; cuts: Cut[] }> {
  return withSession(itemId, async (wb) => {
    const now = await allRows(wb);
    const set: RsWrite["set"] = [];
    const remove: string[] = [];
    const cuts: Cut[] = [];
    for (const t of targets) {
      const c = trimChanges(now, t.wineId, t.keep, t.first);
      set.push(...c.set);
      remove.push(...c.remove);
      cuts.push(...c.cuts);
    }
    if (!cuts.length) return { rows: now, cuts };
    await apply(wb, { set, remove });
    return { rows: await allRows(wb), cuts };
  });
}

/** Puts bottles taken off by trimReserved back (Undo). */
export function restoreReserved(itemId: string, cuts: Cut[]): Promise<RsRow[]> {
  return withSession(itemId, async (wb) => {
    const now = await allRows(wb);
    const set: RsWrite["set"] = [];
    const add: Record<string, Cell>[] = [];
    for (const c of cuts) {
      const at = now.find((r) => r.rowId === c.row.rowId);
      if (at) set.push({ rowId: at.rowId, cells: { Bottles: at.bottles + c.bottles } });
      else add.push(rowCells({ ...c.row, bottles: c.bottles }, c.row.added ?? new Date().toISOString().slice(0, 10)));
    }
    await apply(wb, { set, add });
    return allRows(wb);
  });
}
