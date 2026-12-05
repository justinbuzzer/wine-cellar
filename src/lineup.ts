// A tasting's line-up, written in one workbook session each: open every bottle at
// once (and Undo it), and save the notes of a blind tasting revealed from the
// line-up.

import { config } from "./config";
import { type Cell, type Tasting, type Wine } from "./data";
import { withSession } from "./graph";
import { toOpening, type Opening } from "./historymodel";
import { OPENED_SPEC, openingValues } from "./history";
import { countCells, result } from "./inventory";
import { COL_HOME, COL_KC, LOCATION_COLUMN, LOCATIONS, placeName, type Location } from "./locations";
import { appendLogs, removeLog, removeLogs } from "./logtable";
import { addTastingIn } from "./notes";
import { DRAFT_SPEC, updateDraftIn, type Draft } from "./drafts";
import { markOpenedIn, readReserveRows } from "./reserves";
import { type OpenMark, type RsRow } from "./reservemodel";
import { locateById, setCells, type Located } from "./tableops";

const count = (v: Cell) => (typeof v === "number" ? v : Number(v) || 0);

/** Bottles of one wine to open for a tasting, from one place. */
export interface Pour {
  wineId: string;
  tastingId: string;
  from: Location;
  spot: string | null;
  n: number;
}

export interface LineUpResult {
  pours: Pour[];
  wines: Wine[];
  openings: Opening[];
  /** Every reserved row afterwards (null if they couldn't be updated). */
  rows: RsRow[] | null;
  marked: OpenMark[];
  /** The bottles were taken off, but the history or the tasting couldn't be updated. */
  logError: unknown;
}

function byWine(pours: Pour[]): Map<string, Pour[]> {
  const m = new Map<string, Pour[]>();
  for (const p of pours) m.set(p.wineId, [...(m.get(p.wineId) ?? []), p]);
  return m;
}

function located(snap: Parameters<typeof locateById>[0], wineId: string): Located {
  const at = locateById(snap, "WineID", wineId, "Wine");
  if (!at.headers.includes(COL_KC) || !at.headers.includes(COL_HOME)) {
    throw new Error(`The Inventory table needs "${COL_KC}" and "${COL_HOME}" columns.`);
  }
  return at;
}

/**
 * Opens every bottle in `pours`: takes them off where they are, adds them to the
 * bottle history (dated `date`, occasion `occasion`) and notes them on their tasting.
 * Checks every bottle is there before changing anything.
 */
export function openLineUp(itemId: string, pours: Pour[], date: string, occasion: string): Promise<LineUpResult> {
  return withSession(itemId, async (wb) => {
    const snap = await wb.readTable(config.tables.inventory);
    const groups = byWine(pours);
    const spots = new Map<string, Located>();
    for (const [wineId, ps] of groups) {
      const at = located(snap, wineId);
      for (const loc of LOCATIONS) {
        const need = ps.filter((p) => p.from === loc).reduce((s, p) => s + p.n, 0);
        const have = count(at.row[at.col(LOCATION_COLUMN[loc])]);
        if (need > have) {
          const w = result(at);
          throw new Error(`Only ${have} bottle${have === 1 ? "" : "s"} of ${[w.producer, w.name, w.vintage].filter(Boolean).join(" ")} at ${placeName(loc)}. Reload and try again.`);
        }
      }
      spots.set(wineId, at);
    }
    const wines: Wine[] = [];
    const logs: Record<string, Cell>[] = [];
    const owners: Pour[] = [];
    for (const [wineId, ps] of groups) {
      const at = spots.get(wineId)!;
      for (const p of ps) {
        const before = count(at.row[at.col(LOCATION_COLUMN[p.from])]);
        await setCells(wb, at, countCells(at, p.from, before - p.n, { from: p.spot }));
        const w = result(at);
        for (let i = 0; i < p.n; i++) {
          logs.push(openingValues(w, p.from, date, occasion));
          owners.push(p);
        }
      }
      wines.push(result(at));
    }
    let openings: Opening[] = [];
    let logError: unknown = null;
    try {
      openings = (await appendLogs(wb, OPENED_SPEC, logs)).map(toOpening);
    } catch (e) {
      logError = e;
    }
    let rows: RsRow[] | null = null;
    let marked: OpenMark[] = [];
    try {
      marked = await markOpenedIn(
        wb,
        owners.map((p, i) => ({ tastingId: p.tastingId, wineId: p.wineId, openId: openings[i]?.openId ?? null })),
      );
      rows = await readReserveRows(wb);
    } catch (e) {
      logError = logError ?? e;
    }
    return { pours, wines, openings, rows, marked, logError };
  });
}

/** Undo of openLineUp: the bottles go back where they came from, out of the history and back on the tasting. */
export function undoLineUp(itemId: string, r: LineUpResult): Promise<{ wines: Wine[]; rows: RsRow[] }> {
  return withSession(itemId, async (wb) => {
    const snap = await wb.readTable(config.tables.inventory);
    const wines: Wine[] = [];
    for (const [wineId, ps] of byWine(r.pours)) {
      const at = located(snap, wineId);
      for (const p of ps) {
        const before = count(at.row[at.col(LOCATION_COLUMN[p.from])]);
        await setCells(wb, at, countCells(at, p.from, before + p.n, { to: p.spot }));
      }
      wines.push(result(at));
    }
    if (r.openings.length) await removeLogs(wb, OPENED_SPEC, r.openings.map((o) => o.openId));
    if (r.marked.length) await markOpenedIn(wb, r.marked, true);
    return { wines, rows: await readReserveRows(wb) };
  });
}

/** A blind draft and the wine it turned out to be. */
export interface Revealed {
  draft: Draft;
  cells: Record<string, Cell>;
  /** Has a wine and a type: saved as a note (else it stays a draft, filled in). */
  finished: boolean;
}

/**
 * Saves a blind tasting revealed from the line-up: finished ones become notes (and
 * their drafts go), the rest stay drafts with the wine filled in. Stops at the
 * first failure and says how far it got.
 */
export function saveRevealed(itemId: string, list: Revealed[]): Promise<{ tastings: Tasting[]; drafts: Draft[]; removed: string[]; error: unknown }> {
  return withSession(itemId, async (wb) => {
    const tastings: Tasting[] = [];
    const drafts: Draft[] = [];
    const removed: string[] = [];
    try {
      for (const x of list) {
        if (x.finished) {
          tastings.push(await addTastingIn(wb, x.cells));
          await removeLog(wb, DRAFT_SPEC, x.draft.draftId);
          removed.push(x.draft.draftId);
        } else {
          drafts.push(await updateDraftIn(wb, x.draft.draftId, x.cells));
        }
      }
      return { tastings, drafts, removed, error: null };
    } catch (e) {
      return { tastings, drafts, removed, error: e };
    }
  });
}
