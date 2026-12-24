// Tasting-note writes to the "Tasted" table, using the same safety rules as inventory
// (fresh read, locate by TastingID, write only changed cells).

import { config } from "./config";
import { headersOf, LINK_COLUMNS, ORDER_COLUMNS, recordFrom, toTasting, type Cell, type Tasting } from "./data";
import { withSession, type Workbook } from "./graph";
import { AGE_FORMULA } from "./notesmodel";
import { appendRow, ensureColumns, fillsAny, locateById, nextId, setCells, type Located } from "./tableops";
import type { TableSnapshot } from "./graph";
import { BLIND_COLUMNS, SURE_COLUMNS } from "./blindmodel";

const TABLE = config.tables.tastings;

/** Age Tasted is a formula in Excel; compute it locally so the app shows it straight away. */
function withAge(rec: Record<string, Cell>): Record<string, Cell> {
  const year = Number(rec["Year Tasted"]);
  const vintage = Number(rec["Vintage"]);
  rec["Age Tasted"] = Number.isFinite(year) && Number.isFinite(vintage) && year > 0 && vintage > 0 ? year - vintage : null;
  return rec;
}

/** Blind, tasting-link and pour-order columns these cells fill (added to the table the first time). */
export function extraColumns(cells: Record<string, Cell>): string[] {
  return [BLIND_COLUMNS, SURE_COLUMNS, LINK_COLUMNS, ORDER_COLUMNS].flatMap((cs) => (fillsAny(cells, cs) ? [...cs] : []));
}

async function withExtras(wb: Workbook, snap: TableSnapshot, cells: Record<string, Cell>): Promise<TableSnapshot> {
  const need = extraColumns(cells);
  return need.length ? ensureColumns(wb, TABLE, snap, need) : snap;
}

/** Columns the app manages itself. */
const PROTECTED = new Set(["TastingID", "Age Tasted"]);

export function addTasting(itemId: string, fields: Record<string, Cell>): Promise<Tasting> {
  return withSession(itemId, (wb) => addTastingIn(wb, fields));
}

/** Adds a note within a session that's already open. */
export function addTastingIn(wb: Workbook, fields: Record<string, Cell>): Promise<Tasting> {
  return (async () => {
    // A blind tasting's flag and guesses, and the tasting link, need their columns (added the first time).
    const snap = await withExtras(wb, await wb.readTable(TABLE), fields);
    const tastingId = nextId(snap, "TastingID", "T", 5);
    const values = Object.fromEntries(Object.entries(fields).filter(([h]) => !PROTECTED.has(h)));
    values["TastingID"] = tastingId;
    const headers = (snap.values[0] ?? []).map((h) => String(h ?? "").trim());
    const row = await appendRow(wb, TABLE, snap, values, { "Age Tasted": AGE_FORMULA }, ["Score", "Year Tasted"]);
    return toTasting(withAge(recordFrom(headers, row)));
  })();
}

export function updateTasting(itemId: string, tastingId: string, changes: Record<string, Cell>): Promise<Tasting> {
  return withSession(itemId, async (wb) => {
    const snap = await withExtras(wb, await wb.readTable(TABLE), changes);
    const at = locateById(snap, "TastingID", tastingId, "Tasting note");
    // Only columns the table has (blank blind columns on a table without them are left out).
    const allowed = Object.fromEntries(Object.entries(changes).filter(([h]) => !PROTECTED.has(h) && at.headers.includes(h)));
    await setCells(wb, at, allowed);
    return toTasting(withAge(recordFrom(at.headers, at.row)));
  });
}

/**
 * Within a session: puts notes on a tasting (`occasionId`), or takes them off it
 * (""). Notes no longer in the spreadsheet are skipped. Returns the notes changed.
 * A pour order belongs to the tasting it was set at, so it goes when that changes.
 */
export async function linkNotesIn(wb: Workbook, noteIds: string[], occasionId: string): Promise<Tasting[]> {
  if (!noteIds.length) return [];
  let snap = await wb.readTable(TABLE);
  if (occasionId) snap = await ensureColumns(wb, TABLE, snap, LINK_COLUMNS);
  else if (!headersOf(snap.values[0]).includes(LINK_COLUMNS[0])) return [];
  const out: Tasting[] = [];
  const idCol = headersOf(snap.values[0]).indexOf("TastingID");
  for (const id of noteIds) {
    if (!snap.values.some((r, k) => k > 0 && String(r[idCol] ?? "") === id)) continue;
    const at = locateById(snap, "TastingID", id, "Tasting note");
    await setCells(wb, at, linkCells(at, occasionId));
    out.push(toTasting(withAge(recordFrom(at.headers, at.row))));
  }
  return out;
}

/** The cells that put a note or draft on a tasting (or take it off). */
export function linkCells(at: Located, occasionId: string): Record<string, Cell> {
  const moved = String(at.row[at.col(LINK_COLUMNS[0])] ?? "") !== occasionId;
  return { [LINK_COLUMNS[0]]: occasionId, ...(moved && at.headers.includes(ORDER_COLUMNS[0]) ? { [ORDER_COLUMNS[0]]: "" } : {}) };
}

/** A note's (or draft's) place in its tasting's pouring order. */
export interface PourSet {
  id: string;
  pour: number;
}

/** Within a session: sets notes' places in the pouring order. Notes no longer in the spreadsheet are skipped. Returns the notes changed. */
export async function pourNotesIn(wb: Workbook, list: PourSet[]): Promise<Tasting[]> {
  if (!list.length) return [];
  const snap = await ensureColumns(wb, TABLE, await wb.readTable(TABLE), ORDER_COLUMNS);
  const idCol = headersOf(snap.values[0]).indexOf("TastingID");
  const out: Tasting[] = [];
  for (const { id, pour } of list) {
    if (!snap.values.some((r, k) => k > 0 && String(r[idCol] ?? "") === id)) continue;
    const at = locateById(snap, "TastingID", id, "Tasting note");
    await setCells(wb, at, { [ORDER_COLUMNS[0]]: pour });
    out.push(toTasting(withAge(recordFrom(at.headers, at.row))));
  }
  return out;
}
