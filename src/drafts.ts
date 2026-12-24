// Unfinished tasting notes, kept on their own "Drafts" sheet (created
// automatically the first time) so they never mix with finished notes in the
// Tasted table. Same columns as Tasted, plus DraftID and when it was saved.

import { config } from "./config";
import { headersOf, LINK_COLUMNS, ORDER_COLUMNS, TASTING_COLUMNS, recordFrom, toTasting, type Cell, type Tasting } from "./data";
import { withSession, type TableSnapshot, type Workbook } from "./graph";
import { appendLog, appendLogs, readLog, removeLog, type LogSpec } from "./logtable";
import { ensureColumns, fillsAny, locateById, setCells } from "./tableops";
import { BLIND_COLUMNS, SURE_COLUMNS } from "./blindmodel";
import { linkCells, type PourSet } from "./notes";

const NOTE_COLUMNS = TASTING_COLUMNS.filter((c) => c !== "TastingID" && c !== "Age Tasted");

export const DRAFT_COLUMNS = ["DraftID", "Saved", ...NOTE_COLUMNS, ...BLIND_COLUMNS, ...SURE_COLUMNS, ...LINK_COLUMNS, ...ORDER_COLUMNS] as const;

/** Blind, tasting-link and pour-order columns these cells fill (added to the Drafts table the first time). */
function extras(cells: Record<string, Cell>): string[] {
  return [BLIND_COLUMNS, SURE_COLUMNS, LINK_COLUMNS, ORDER_COLUMNS].flatMap((cs) => (fillsAny(cells, cs) ? [...cs] : []));
}

const SPEC: LogSpec = {
  table: config.tables.drafts,
  columns: DRAFT_COLUMNS,
  idHeader: "DraftID",
  idPrefix: "D",
  idWidth: 4,
  formats: { Saved: "d mmm yyyy h:mm", "Date Tasted": "d mmm yyyy", "Alcohol %": "0.0%" },
  numeric: ["Score", "Year Tasted"],
  what: "draft notes",
};

export interface Draft {
  draftId: string;
  /** When it was last saved (ms since 1970), or null if unknown. */
  saved: number | null;
  /** The note so far (tastingId is always null). */
  note: Tasting;
}

const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

/** Now, as an Excel date-time in local time. */
function nowSerial(): number {
  const d = new Date();
  const local = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  return (local - EPOCH) / DAY;
}

function fromSerial(v: Cell | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const u = new Date(EPOCH + Math.round(v * DAY));
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes()).getTime();
}

export function toDraft(r: Record<string, Cell>): Draft {
  return {
    draftId: String(r["DraftID"] ?? "").trim(),
    saved: fromSerial(r["Saved"] ?? undefined),
    note: { ...toTasting(r), tastingId: null },
  };
}

export function readDrafts(wb: Workbook): Promise<TableSnapshot | null> {
  return readLog(wb, SPEC.table);
}

/** Only the columns a draft keeps. */
function draftCells(fields: Record<string, Cell>): Record<string, Cell> {
  const out: Record<string, Cell> = { Saved: nowSerial() };
  for (const c of NOTE_COLUMNS) out[c] = fields[c] ?? "";
  for (const c of [...BLIND_COLUMNS, ...SURE_COLUMNS]) out[c] = fields[c] ?? "";
  for (const c of LINK_COLUMNS) out[c] = fields[c] ?? "";
  for (const c of ORDER_COLUMNS) out[c] = fields[c] ?? "";
  return out;
}

export const DRAFT_SPEC = SPEC;

/** Starts several drafts in one go (one workbook session), in this order. */
export function addDrafts(itemId: string, list: Record<string, Cell>[]): Promise<Draft[]> {
  return withSession(itemId, async (wb) => {
    if (!list.length) return [];
    const cells = list.map(draftCells);
    const need = [...new Set(cells.flatMap(extras))];
    const snap = need.length ? await readLog(wb, SPEC.table) : null;
    if (snap) await ensureColumns(wb, SPEC.table, snap, need);
    return (await appendLogs(wb, SPEC, cells)).map(toDraft);
  });
}

export function addDraft(itemId: string, fields: Record<string, Cell>): Promise<Draft> {
  return withSession(itemId, async (wb) => {
    const cells = draftCells(fields);
    // A blind draft's flag and guesses, and the tasting link, need their columns (added the first time).
    const need = extras(cells);
    const snap = need.length ? await readLog(wb, SPEC.table) : null;
    if (snap) await ensureColumns(wb, SPEC.table, snap, need);
    return toDraft(await appendLog(wb, SPEC, cells));
  });
}

export function updateDraft(itemId: string, draftId: string, fields: Record<string, Cell>): Promise<Draft> {
  return withSession(itemId, (wb) => updateDraftIn(wb, draftId, fields));
}

/** Updates a draft within a session that's already open. */
export function updateDraftIn(wb: Workbook, draftId: string, fields: Record<string, Cell>): Promise<Draft> {
  return (async () => {
    let snap = await readLog(wb, SPEC.table);
    if (!snap) throw new Error(`Draft ${draftId} is no longer in the spreadsheet. Reload and try again.`);
    const need = extras(draftCells(fields));
    if (need.length) snap = await ensureColumns(wb, SPEC.table, snap, need);
    const at = locateById(snap, SPEC.idHeader, draftId, "Draft");
    // Only columns the sheet has (someone may have removed one in Excel).
    const cells = Object.fromEntries(Object.entries(draftCells(fields)).filter(([h]) => at.headers.includes(h)));
    await setCells(wb, at, cells);
    const rec: Record<string, Cell> = {};
    at.headers.forEach((h, i) => (rec[h] = at.row[i] === "" ? null : at.row[i]));
    return toDraft(rec);
  })();
}

/**
 * Within a session: puts drafts on a tasting (`occasionId`), or takes them off it
 * (""). Drafts no longer in the spreadsheet are skipped. Returns the drafts changed.
 */
export async function linkDraftsIn(wb: Workbook, draftIds: string[], occasionId: string): Promise<Draft[]> {
  if (!draftIds.length) return [];
  let snap = await readLog(wb, SPEC.table);
  if (!snap) return [];
  if (occasionId) snap = await ensureColumns(wb, SPEC.table, snap, LINK_COLUMNS);
  else if (!headersOf(snap.values[0]).includes(LINK_COLUMNS[0])) return [];
  const idCol = headersOf(snap.values[0]).indexOf(SPEC.idHeader);
  const out: Draft[] = [];
  for (const id of draftIds) {
    if (!snap.values.some((r, k) => k > 0 && String(r[idCol] ?? "") === id)) continue;
    const at = locateById(snap, SPEC.idHeader, id, "Draft");
    await setCells(wb, at, linkCells(at, occasionId));
    out.push(toDraft(recordFrom(at.headers, at.row)));
  }
  return out;
}

/** Within a session: sets drafts' places in the pouring order. Drafts no longer in the spreadsheet are skipped. Returns the drafts changed. */
export async function pourDraftsIn(wb: Workbook, list: PourSet[]): Promise<Draft[]> {
  if (!list.length) return [];
  let snap = await readLog(wb, SPEC.table);
  if (!snap) return [];
  snap = await ensureColumns(wb, SPEC.table, snap, ORDER_COLUMNS);
  const idCol = headersOf(snap.values[0]).indexOf(SPEC.idHeader);
  const out: Draft[] = [];
  for (const { id, pour } of list) {
    if (!snap.values.some((r, k) => k > 0 && String(r[idCol] ?? "") === id)) continue;
    const at = locateById(snap, SPEC.idHeader, id, "Draft");
    await setCells(wb, at, { [ORDER_COLUMNS[0]]: pour });
    out.push(toDraft(recordFrom(at.headers, at.row)));
  }
  return out;
}

export function deleteDraft(itemId: string, draftId: string): Promise<void> {
  return withSession(itemId, (wb) => removeLog(wb, SPEC, draftId));
}

/** Deletes several drafts in one go, calling `done` after each, so a failure part-way still reports what went. */
export function deleteDrafts(itemId: string, draftIds: string[], done: (id: string) => void): Promise<void> {
  return withSession(itemId, async (wb) => {
    for (const id of draftIds) {
      await removeLog(wb, SPEC, id);
      done(id);
    }
  });
}

/** Newest first. */
export function newestDrafts(xs: Draft[]): Draft[] {
  return [...xs].sort((a, b) => (b.saved ?? 0) - (a.saved ?? 0) || b.draftId.localeCompare(a.draftId));
}

/** "21 Nov, 9:42 pm" */
export function formatSaved(ms: number | null): string {
  if (ms === null) return "";
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString("en-SG", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}
