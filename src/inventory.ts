// Inventory writes. Every operation opens a workbook session, re-reads the Inventory
// table, finds the wine by WineID, computes new values from what's in the spreadsheet
// *now*, and writes only the cells that change (see tableops.ts).

import { config } from "./config";
import { headersOf, recordFrom, toWine, type Cell, type Wine } from "./data";
import { withSession, type TableSnapshot, type Workbook } from "./graph";
import { COL_COMING, COL_HOME, COL_KC, LOCATION_COLUMN, placeName, QTY_FORMULA, SPOT_COLUMN, type Location } from "./locations";
import { appendRow, locateById, nextId, setCells, type Located } from "./tableops";
import { findQtyIssues, type QtyIssue } from "./bottlecheck";
import { colLetter } from "./sheet";
import { changeSpots, formatSpots, onOrder, parseSpots, putIn, takeFrom, type Placement } from "./spots";

const TABLE = config.tables.inventory;

export { SPOT_COLUMN };

/** Columns the app manages itself; edits never write these directly. */
const protectedCols = () => new Set(["WineID", "Qty", COL_KC, COL_HOME, COL_COMING, SPOT_COLUMN["K Cellars"], SPOT_COLUMN.Home]);

/** Adds the K Cellars Box / Home Rack columns at the end of Inventory if missing; returns a fresh read. */
export async function withSpotColumns(wb: Workbook, snap: TableSnapshot): Promise<TableSnapshot> {
  let s = snap;
  for (const h of [SPOT_COLUMN["K Cellars"], SPOT_COLUMN.Home]) {
    if (headersOf(s.values[0]).includes(h)) continue;
    await wb.addTableColumn(TABLE, [[h], ...s.values.slice(1).map(() => [""])]);
    s = await wb.readTable(TABLE);
  }
  return s;
}

/**
 * Cells to write when a location's bottle count becomes `next`, with its spot list
 * kept in step: bottles taken come out of `from` (else not-placed ones first),
 * bottles added go into `to` (else they're not placed).
 */
export function countCells(at: Located, loc: Location, next: number, opts: { from?: string | null; to?: string | null } = {}): Record<string, Cell> {
  const col = LOCATION_COLUMN[loc];
  const before = count(at.row[at.col(col)]);
  const cells: Record<string, Cell> = { [col]: next };
  const sc = SPOT_COLUMN[loc];
  if (at.headers.includes(sc)) {
    const text = String(at.row[at.col(sc)] ?? "");
    const updated = changeSpots(text, before, next, opts);
    if (updated !== text) cells[sc] = updated;
  }
  return cells;
}

function requireLocations(headers: string[]) {
  if (!headers.includes(COL_KC) || !headers.includes(COL_HOME)) {
    throw new Error(`The Inventory table needs "${COL_KC}" and "${COL_HOME}" columns.`);
  }
}

const count = (v: Cell) => (typeof v === "number" ? v : Number(v) || 0);

/** Year the wine was bought. Added to the end of the Inventory table the first time it's needed. */
export const COL_YEAR = "Year Purchased";

/** Makes sure the Inventory table has this column (added at its end); returns a fresh read of the table. */
async function withColumn(wb: Workbook, snap: TableSnapshot, header: string): Promise<TableSnapshot> {
  if (headersOf(snap.values[0]).includes(header)) return snap;
  await wb.addTableColumn(TABLE, [[header], ...snap.values.slice(1).map(() => [""])]);
  return wb.readTable(TABLE);
}
const withYearColumn = (wb: Workbook, snap: TableSnapshot) => withColumn(wb, snap, COL_YEAR);
export const withComingColumn = (wb: Workbook, snap: TableSnapshot) => withColumn(wb, snap, COL_COMING);

/** What a wine's row says now: bottles counted at each place, on the way on top of them, and whether it's all on order. */
function stockAt(at: Located) {
  return {
    kc: count(at.row[at.col(COL_KC)]),
    home: count(at.row[at.col(COL_HOME)]),
    coming: at.headers.includes(COL_COMING) ? count(at.row[at.col(COL_COMING)]) : 0,
    nya: at.headers.includes("Status") && onOrder({ status: String(at.row[at.col("Status")] ?? "") }),
  };
}
/** An empty cell reads better than 0 in a column that's mostly empty. */
const comingCell = (n: number): Cell => (n > 0 ? n : "");

export function result(at: Located): Wine {
  if (at.headers.includes(COL_KC) && at.headers.includes(COL_HOME)) {
    at.row[at.col("Qty")] = count(at.row[at.col(COL_KC)]) + count(at.row[at.col(COL_HOME)]);
  }
  return toWine(recordFrom(at.headers, at.row));
}

/**
 * Add/remove bottles per location, e.g. { Home: -1 }. `spots` says which box or
 * rack added bottles go into / removed ones come out of (default: not placed).
 */
export function adjustBottles(
  itemId: string,
  wineId: string,
  delta: Partial<Record<Location, number>>,
  spots: Partial<Record<Location, { from?: string | null; to?: string | null }>> = {},
): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    let snap = await wb.readTable(TABLE);
    if (Object.values(spots).some((s) => s?.to)) snap = await withSpotColumns(wb, snap);
    const at = locateById(snap, "WineID", wineId, "Wine");
    requireLocations(at.headers);
    const changes: Record<string, Cell> = {};
    for (const [loc, d] of Object.entries(delta) as [Location, number][]) {
      const colName = LOCATION_COLUMN[loc];
      const current = count(at.row[at.col(colName)]);
      const next = current + d;
      if (next < 0) {
        throw new Error(`There ${current === 1 ? "is" : "are"} only ${current} bottle${current === 1 ? "" : "s"} at ${placeName(loc)}.`);
      }
      Object.assign(changes, countCells(at, loc, next, spots[loc]));
    }
    await setCells(wb, at, changes);
    return result(at);
  });
}

export interface Move {
  wineId: string;
  from: { loc: Location; spot: string | null };
  to: { loc: Location; spot: string | null };
  n: number;
}

/** Bottles going from one place to another. No `from`: into the cellar. No `to`: out of it. */
export interface Shift {
  wineId: string;
  from: Move["from"] | null;
  to: Move["to"] | null;
  n: number;
}

/**
 * Moves bottles between spots and/or locations, several wines at once, in one
 * workbook session. Between Home and K Cellars the bottle counts change too.
 */
export function moveBottles(itemId: string, moves: Move[]): Promise<Wine[]> {
  return withSession(itemId, (wb) => shiftBottles(wb, moves));
}

/** Makes these changes, one write per wine. Nothing is written unless every bottle is where it's said to be. */
export async function shiftBottles(wb: Workbook, shifts: Shift[]): Promise<Wine[]> {
  let snap = await wb.readTable(TABLE);
  if (shifts.some((m) => m.from?.spot || m.to?.spot)) snap = await withSpotColumns(wb, snap);
  const todo = [...new Set(shifts.map((m) => m.wineId))].map((wineId) => {
    const at = locateById(snap, "WineID", wineId, "Wine");
    requireLocations(at.headers);
    const totals: Record<Location, number> = { "K Cellars": count(at.row[at.col(COL_KC)]), Home: count(at.row[at.col(COL_HOME)]) };
    const spotCol = (loc: Location) => (at.headers.includes(SPOT_COLUMN[loc]) ? at.col(SPOT_COLUMN[loc]) : -1);
    const places: Record<Location, Placement> = {
      "K Cellars": parseSpots(spotCol("K Cellars") >= 0 ? at.row[spotCol("K Cellars")] : "", totals["K Cellars"]),
      Home: parseSpots(spotCol("Home") >= 0 ? at.row[spotCol("Home")] : "", totals.Home),
    };
    const mine = shifts.filter((x) => x.wineId === wineId);
    for (const { from, to, n } of mine) {
      if (from) {
        const p = places[from.loc];
        const have = from.spot === null ? p.unplaced : p.spots.find((s) => s.spot === from.spot)?.n ?? 0;
        if (have < n) {
          throw new Error(`Only ${have} bottle${have === 1 ? "" : "s"} of ${wineId} in ${placeName(from.loc)} · ${from.spot ?? "not placed"}. Reload and try again.`);
        }
        places[from.loc] = takeFrom(p, n, from.spot);
        totals[from.loc] -= n;
      }
      if (to) {
        places[to.loc] = putIn(places[to.loc], n, to.spot);
        totals[to.loc] += n;
      }
    }
    const changes: Record<string, Cell> = {};
    for (const loc of ["K Cellars", "Home"] as Location[]) {
      if (!mine.some((m) => m.from?.loc === loc || m.to?.loc === loc)) continue;
      changes[LOCATION_COLUMN[loc]] = totals[loc];
      if (spotCol(loc) >= 0) changes[SPOT_COLUMN[loc]] = formatSpots(places[loc].spots, totals[loc]);
    }
    return { at, changes };
  });
  const out: Wine[] = [];
  for (const { at, changes } of todo) {
    await setCells(wb, at, changes);
    out.push(result(at));
  }
  return out;
}

/**
 * A purchase of a wine you already have, at one location; optionally updates its price.
 * Not yet arrived: with none here the wine itself is Not yet arrived; with some here the
 * new ones are counted apart, in On the Way. The other way round too: bottles in hand of a
 * wine still on order leave that order on the way.
 */
export function receiveBottles(
  itemId: string,
  wineId: string,
  where: Location,
  bottles: number,
  opts: { price?: number | null; notYetArrived?: boolean; yearPurchased?: number | null; spot?: string | null },
): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    let snap = await wb.readTable(TABLE);
    if (opts.yearPurchased) snap = await withYearColumn(wb, snap);
    if (opts.spot && !opts.notYetArrived) snap = await withSpotColumns(wb, snap);
    let at = locateById(snap, "WineID", wineId, "Wine");
    requireLocations(at.headers);
    const { kc, home, coming, nya } = stockAt(at);
    const apart = opts.notYetArrived ? !nya && kc + home + coming > 0 : nya && kc + home > 0;
    if (apart) at = locateById(await withComingColumn(wb, snap), "WineID", wineId, "Wine");
    let changes: Record<string, Cell>;
    if (!apart) {
      changes = countCells(at, where, (where === "Home" ? home : kc) + bottles, { to: opts.notYetArrived ? null : opts.spot ?? null });
      if (opts.notYetArrived) changes["Status"] = "NYA";
    } else if (opts.notYetArrived) {
      changes = { [COL_COMING]: coming + bottles };
    } else {
      changes = { Status: "", [COL_COMING]: coming + kc + home, ...hereCells(at, where, bottles, opts.spot ?? null) };
    }
    if (opts.price !== undefined && opts.price !== null) changes["Price"] = opts.price;
    // Keeps the year of the first purchase; fills it in only if it's blank.
    if (opts.yearPurchased && String(at.row[at.col(COL_YEAR)] ?? "").trim() === "") changes[COL_YEAR] = opts.yearPurchased;
    await setCells(wb, at, changes);
    return result(at);
  });
}

/** Counts for a wine whose only bottles here are `n` at `where`, in `spot` (null: not placed). */
function hereCells(at: Located, where: Location, n: number, spot: string | null): Record<string, Cell> {
  const cells: Record<string, Cell> = { [COL_KC]: 0, [COL_HOME]: 0, [LOCATION_COLUMN[where]]: n };
  for (const loc of ["K Cellars", "Home"] as Location[]) {
    if (!at.headers.includes(SPOT_COLUMN[loc])) continue;
    // No box chosen: one already noted for exactly these bottles stays.
    if (loc === where && !spot && count(at.row[at.col(LOCATION_COLUMN[loc])]) === n) continue;
    cells[SPOT_COLUMN[loc]] = loc === where && spot ? formatSpots([{ spot, n }], n) : "";
  }
  return cells;
}

/**
 * Bottles on their way have come: `n` of them (all, unless said), to `where` and into `spot`.
 * The rest stay on the way.
 */
export function markArrived(itemId: string, wineId: string, where: Location, spot: string | null = null, n?: number): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    let snap = await wb.readTable(TABLE);
    if (spot) snap = await withSpotColumns(wb, snap);
    let at = locateById(snap, "WineID", wineId, "Wine");
    if (!at.headers.includes(COL_KC) || !at.headers.includes(COL_HOME)) {
      await setCells(wb, at, { Status: "" });
      return result(at);
    }
    const { kc, home, coming, nya } = stockAt(at);
    const waiting = coming + (nya ? kc + home : 0);
    const come = n ?? waiting;
    if (come > waiting) {
      throw new Error(`Only ${waiting} bottle${waiting === 1 ? " is" : "s are"} on the way. Reload and try again.`);
    }
    const left = waiting - come;
    if (left > 0 && !at.headers.includes(COL_COMING)) at = locateById(await withComingColumn(wb, snap), "WineID", wineId, "Wine");
    const changes: Record<string, Cell> = nya
      ? { Status: "", ...hereCells(at, where, come, spot) }
      : countCells(at, where, (where === "Home" ? home : kc) + come, { to: spot });
    if (at.headers.includes(COL_COMING)) changes[COL_COMING] = comingCell(left);
    await setCells(wb, at, changes);
    return result(at);
  });
}

/** Sets how many bottles are on the way on top of the ones here (an order that came up short, or was cancelled). */
export function setComing(itemId: string, wineId: string, n: number): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    const at = locateById(await withComingColumn(wb, await wb.readTable(TABLE)), "WineID", wineId, "Wine");
    await setCells(wb, at, { [COL_COMING]: comingCell(Math.max(0, n)) });
    return result(at);
  });
}

/**
 * An order that hasn't arrived was changed: `delta` more or fewer bottles on the way.
 * Fewer come off the bottles on the way, then off `where` (orders from before On the Way was kept).
 */
export async function changeOrdered(itemId: string, wineId: string, where: Location, delta: number): Promise<Wine> {
  if (delta > 0) return receiveBottles(itemId, wineId, where, delta, { notYetArrived: true });
  return withSession(itemId, async (wb) => {
    const at = locateById(await wb.readTable(TABLE), "WineID", wineId, "Wine");
    requireLocations(at.headers);
    const { kc, home, coming } = stockAt(at);
    const off = Math.min(coming, -delta);
    const changes: Record<string, Cell> = off > 0 ? { [COL_COMING]: comingCell(coming - off) } : {};
    const rest = -delta - off;
    const now = where === "Home" ? home : kc;
    if (rest > now) throw new Error(`There ${now === 1 ? "is" : "are"} only ${now} bottle${now === 1 ? "" : "s"} at ${placeName(where)}.`);
    if (rest > 0) Object.assign(changes, countCells(at, where, now - rest));
    await setCells(wb, at, changes);
    return result(at);
  });
}

/** Undo of markArrived: the wine is back to how it was (on its way, its bottles and boxes as before). */
export function undoArrived(itemId: string, before: Wine): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    const at = locateById(await wb.readTable(TABLE), "WineID", before.wineId!, "Wine");
    const cells: Record<string, Cell> = { Status: before.status ?? "" };
    if (at.headers.includes(COL_KC)) cells[COL_KC] = before.kc ?? 0;
    if (at.headers.includes(COL_HOME)) cells[COL_HOME] = before.home ?? 0;
    if (at.headers.includes(COL_COMING)) cells[COL_COMING] = comingCell(before.coming);
    for (const loc of ["K Cellars", "Home"] as Location[]) {
      if (at.headers.includes(SPOT_COLUMN[loc])) cells[SPOT_COLUMN[loc]] = (loc === "Home" ? before.homeSpots : before.kcSpots) ?? "";
    }
    await setCells(wb, at, cells);
    return result(at);
  });
}

/** Edit descriptive fields. Only cells whose value actually changed are written. */
export function updateWine(itemId: string, wineId: string, changes: Record<string, Cell>): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    let snap = await wb.readTable(TABLE);
    if (String(changes[COL_YEAR] ?? "") !== "") snap = await withYearColumn(wb, snap);
    const headers = headersOf(snap.values[0]);
    const at = locateById(snap, "WineID", wineId, "Wine");
    // Clearing a column that doesn't exist yet is a no-op.
    const allowed = Object.fromEntries(Object.entries(changes).filter(([h]) => !protectedCols().has(h) && headers.includes(h)));
    await setCells(wb, at, allowed);
    return result(at);
  });
}

/**
 * Fixes bottle counts the app can't rely on:
 *  1. sets the Qty, Qty K Cellars and Qty Home columns to "General" number format
 *     (so new rows stop inheriting a Text format),
 *  2. for each affected row, rewrites text counts as numbers and the Qty formula,
 *  3. re-reads the table and reports anything still wrong.
 * Rows whose counts can't be read are left untouched and reported.
 */
export function repairBottleCounts(itemId: string): Promise<{ repaired: number; remaining: QtyIssue[] }> {
  return withSession(itemId, async (wb) => {
    const snap = await wb.readTable(TABLE);
    const headers = headersOf(snap.values[0]);
    requireLocations(headers);
    const body = snap.values.slice(1);
    const issues = findQtyIssues(headers, body);
    const { sheet, firstCol, firstRow, lastRow } = snap.address;
    const col = (h: string) => colLetter(firstCol + headers.indexOf(h));

    if (body.length) {
      for (const h of ["Qty", COL_KC, COL_HOME]) {
        await wb.writeNumberFormat(sheet, `${col(h)}${firstRow + 1}:${col(h)}${lastRow}`, body.map(() => ["General"]));
      }
    }

    let repaired = 0;
    for (const issue of issues) {
      if (issue.kc === null || issue.home === null) continue;
      const row = firstRow + 1 + issue.index;
      if (issue.kcIsText) await wb.writeCell(sheet, `${col(COL_KC)}${row}`, issue.kc);
      if (issue.homeIsText) await wb.writeCell(sheet, `${col(COL_HOME)}${row}`, issue.home);
      await wb.writeFormulas(sheet, `${col("Qty")}${row}`, [[QTY_FORMULA]]);
      repaired++;
    }

    const after = await wb.readTable(TABLE);
    return { repaired, remaining: findQtyIssues(headersOf(after.values[0]), after.values.slice(1)) };
  });
}

/** Append a new wine with the next free WineID. */
export function addWine(
  itemId: string,
  fields: Record<string, Cell>,
  bottles: { kc: number; home: number },
  spots: { kc?: string | null; home?: string | null } = {},
): Promise<Wine> {
  return withSession(itemId, async (wb) => {
    let snap = await wb.readTable(TABLE);
    if (String(fields[COL_YEAR] ?? "") !== "") snap = await withYearColumn(wb, snap);
    if ((spots.kc && bottles.kc > 0) || (spots.home && bottles.home > 0)) snap = await withSpotColumns(wb, snap);
    const headers = headersOf(snap.values[0]);
    const wineId = nextId(snap, "WineID", "W", 4);
    const hasLocations = headers.includes(COL_KC) && headers.includes(COL_HOME);
    const values: Record<string, Cell> = { ...fields, WineID: wineId };
    if (hasLocations) {
      values[COL_KC] = bottles.kc;
      values[COL_HOME] = bottles.home;
      if (spots.kc && bottles.kc > 0) values[SPOT_COLUMN["K Cellars"]] = spots.kc;
      if (spots.home && bottles.home > 0) values[SPOT_COLUMN.Home] = spots.home;
    } else {
      values["Qty"] = bottles.kc + bottles.home;
    }
    const row = await appendRow(
      wb,
      TABLE,
      snap,
      values,
      hasLocations ? { Qty: QTY_FORMULA } : {},
      hasLocations ? [COL_KC, COL_HOME, ...(values[COL_YEAR] ? [COL_YEAR] : [])] : ["Qty"],
    );
    const rec = recordFrom(headers, row);
    rec["Qty"] = bottles.kc + bottles.home;
    return toWine(rec);
  });
}
