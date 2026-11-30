// Reserved bottle writes. The "Reserved" table (on its own sheet) is created the
// first time you reserve a bottle. Every change re-reads the table and finds rows
// by their RowID, like the app's other tables.

import { toTable, type Cell } from "./data";
import { withSession, type Workbook } from "./graph";
import { appendLogs, readLog, removeLogs, type LogSpec } from "./logtable";
import { RS_COLUMNS, toRsRow, trimChanges, type Cut, type RsRow } from "./reservemodel";
import { excelSerial } from "./notesmodel";
import { locateById, setCells } from "./tableops";

export const RS_SPEC: LogSpec = {
  table: "Reserved",
  columns: RS_COLUMNS,
  idHeader: "RowID",
  idPrefix: "R",
  idWidth: 5,
  formats: { Date: "d mmm yyyy", Added: "d mmm yyyy" },
  numeric: ["Bottles"],
  what: "reserved bottles",
};

export function readReserves(wb: Workbook) {
  return readLog(wb, RS_SPEC.table);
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
  if (change.set?.length) {
    const snap = await readReserves(wb);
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

/** A new row's cells (dates as Excel dates). */
export function rowCells(r: Omit<RsRow, "rowId" | "added">, added: string): Record<string, Cell> {
  return {
    TastingID: r.tastingId, Tasting: r.tasting, Date: r.date ? excelSerial(r.date) : "", Note: r.note,
    WineID: r.wineId, Producer: r.producer ?? "", Name: r.name ?? "", Vintage: r.vintage ?? "",
    Bottles: r.bottles, Added: excelSerial(added),
  };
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
