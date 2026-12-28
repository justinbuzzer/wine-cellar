// Dated copies of the workbook, in a "Wine Cellar Backups" folder in the person's own
// OneDrive: one a week, if the workbook changed since the last one, and whenever
// "Back up now" is tapped. A backup never replaces another, and none is ever deleted.

import { config } from "./config";
import { createFile, downloadFile, getItem, itemAt, listFolder, searchWorkbooks, workbooksIn, type DriveItem } from "./graph";

const WEEK = 7 * 24 * 60 * 60_000;
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface Backup {
  name: string;
  /** When it was made. */
  at: number;
}

const stem = (file: string) => file.replace(/\.xlsx$/i, "");

/** "Wine Cellar.xlsx" on 28 December 2026: "Wine Cellar 2026-12-28.xlsx". */
export function backupName(file: string, now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${stem(file)} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.xlsx`;
}

/** A dated copy; a second one on the same day is numbered by OneDrive ("… 2026-12-28 1.xlsx"). */
export const isBackupName = (name: string): boolean => / \d{4}-\d{2}-\d{2}( \d+)?\.xlsx$/i.test(name);

/** Whether `name` is a dated copy of this workbook, not of another one in the same folder. */
export const isBackupOf = (name: string, file: string): boolean =>
  name.startsWith(`${stem(file)} `) && /^\d{4}-\d{2}-\d{2}( \d+)?\.xlsx$/i.test(name.slice(stem(file).length + 1));

/** None yet, or a week has passed and the workbook has changed since. */
export const backupDue = (last: number | null, modified: number, now: number): boolean =>
  last === null || (now - last >= WEEK && modified > last);

/** This workbook's backups, newest first. */
export async function listBackups(file: Pick<DriveItem, "name">): Promise<Backup[]> {
  const files = await listFolder(config.backupFolder);
  return files
    .filter((f) => isBackupOf(f.name, file.name))
    .map((f) => ({ name: f.name, at: Date.parse(f.created ?? "") || 0 }))
    .sort((a, b) => b.at - a.at);
}

/**
 * The workbooks to choose from: live ones, then dated copies, newest first. OneDrive's search
 * can leave files out for days, even the one in use, so where the app keeps them is looked in too.
 */
export async function listWorkbooks(open?: DriveItem): Promise<DriveItem[]> {
  const [usual, copies, ...found] = await Promise.all([
    // Yours ("Wine Knowledge Bank…") and ones made by "Start a new cellar" ("Wine Cellar…").
    Promise.all([config.defaultWorkbookPath, config.newCellarPath].map(itemAt)),
    workbooksIn(config.backupFolder),
    searchWorkbooks(config.workbookSearchText),
    searchWorkbooks("Wine Cellar"),
  ]);
  const all = [open, ...usual, ...found.flat(), ...copies].filter((f) => !!f);
  const once = all.filter((f, i) => all.findIndex((x) => x.id === f.id) === i);
  const dated = once.filter((f) => isBackupName(f.name)).sort((a, b) => stem(b.name).localeCompare(stem(a.name), undefined, { numeric: true }));
  return [...once.filter((f) => !isBackupName(f.name)), ...dated];
}

// When the last backup was made, remembered on this device so the folder is only
// looked at when one may be due.
const key = (id: string) => `wine-cellar.lastBackup.${id}`;
function remembered(id: string): number | null {
  try {
    return Number(localStorage.getItem(key(id))) || null;
  } catch {
    return null;
  }
}
function remember(id: string, at: number): void {
  try {
    localStorage.setItem(key(id), String(at));
  } catch {
    /* looked up again next time */
  }
}

const listeners = new Set<(at: number) => void>();
/** Hears of every backup made while the app is open. Returns the way to stop. */
export function onBackup(heard: (at: number) => void): () => void {
  listeners.add(heard);
  return () => void listeners.delete(heard);
}

/** Copies the workbook as it is in OneDrive now, and checks the copy arrived whole. */
export async function backUp(file: Pick<DriveItem, "id">, now = new Date()): Promise<Backup> {
  const { item, content } = await downloadFile(file.id);
  // Every .xlsx starts with "PK" (it's a zip): anything else isn't the workbook.
  const start = new Uint8Array(await content.slice(0, 2).arrayBuffer());
  if (start[0] !== 0x50 || start[1] !== 0x4b) throw new Error("OneDrive didn't send the workbook. Try again.");
  const saved = await createFile(`${config.backupFolder}/${backupName(item.name, now)}`, new Blob([content], { type: XLSX }));
  if (saved.size !== undefined && saved.size !== content.size) {
    throw new Error(`The copy is incomplete (${saved.size} of ${content.size} bytes). Try again.`);
  }
  remember(file.id, now.getTime());
  listeners.forEach((heard) => heard(now.getTime()));
  return { name: saved.name, at: now.getTime() };
}

/** Makes this week's backup if it's due. Returns it, or null if there was nothing to do. */
export async function weeklyBackup(file: Pick<DriveItem, "id" | "name">, now = new Date()): Promise<Backup | null> {
  const known = remembered(file.id);
  if (known !== null && now.getTime() - known < WEEK) return null;
  // Another device may have made one.
  const [made, item] = await Promise.all([listBackups(file), getItem(file.id)]);
  const last = made[0]?.at ?? null;
  if (!backupDue(last, Date.parse(item.lastModifiedDateTime), now.getTime())) {
    if (last !== null) remember(file.id, last);
    return null;
  }
  return backUp(file, now);
}
