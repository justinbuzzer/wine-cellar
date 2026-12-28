// Microsoft Graph client: OneDrive file lookup + Excel workbook reads and writes.
//
// Write safety rules (enforced by callers in inventory.ts):
//  - writes go through a workbook session (createSession/closeSession)
//  - only individual cells are written, never whole rows, so formulas elsewhere survive
//  - the target row is re-located by WineID immediately before every write

import { getToken } from "./auth";
import { config } from "./config";
import type { Cell } from "./data";
import { parseAddress, type TableAddress } from "./sheet";
import { sessionEnded, sessionStarted } from "./syncstatus";

const GRAPH = "https://graph.microsoft.com/v1.0";

export interface DriveItem {
  id: string;
  name: string;
  lastModifiedDateTime: string;
  webUrl: string;
  size?: number;
  parentReference?: { path?: string };
}

export class GraphError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface Timed<T> {
  value: T;
  ms: number;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  sessionId?: string,
  attempt = 1,
): Promise<T> {
  const token = await getToken();
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  const raw = body instanceof Blob;
  if (body !== undefined) headers["Content-Type"] = raw ? body.type || "application/octet-stream" : "application/json";
  if (sessionId) headers["workbook-session-id"] = sessionId;

  // Paging links (@odata.nextLink) are full URLs.
  const res = await fetch(path.startsWith("https://") ? path : `${GRAPH}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });

  // 429 = request was not processed, always safe to retry. 503/504 only for
  // idempotent requests, so a POST (e.g. add row) is never applied twice.
  const retryable = res.status === 429 || (method !== "POST" && (res.status === 503 || res.status === 504));
  if (retryable && attempt < 4) {
    const retryAfter = Number(res.headers.get("Retry-After")) || attempt * 2;
    await new Promise((r) => setTimeout(r, retryAfter * 1000));
    return request<T>(method, path, body, sessionId, attempt + 1);
  }
  if (!res.ok) {
    let code = String(res.status);
    let message = res.statusText;
    try {
      const err = await res.json();
      code = err?.error?.code ?? code;
      message = err?.error?.message ?? message;
    } catch {
      /* non-JSON error body */
    }
    throw new GraphError(res.status, code, message);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function timed<T>(fn: () => Promise<T>): Promise<Timed<T>> {
  const start = performance.now();
  const value = await fn();
  return { value, ms: Math.round(performance.now() - start) };
}

// ---- OneDrive file lookup ---------------------------------------------------

const ITEM_FIELDS = "$select=id,name,lastModifiedDateTime,webUrl,size,parentReference";

function encodePath(p: string): string {
  return p.split("/").map(encodeURIComponent).join("/");
}

export function getStoredItemId(): string | null {
  try {
    return localStorage.getItem(config.storageKey);
  } catch {
    return null;
  }
}

export function storeItemId(id: string | null): void {
  try {
    if (id) localStorage.setItem(config.storageKey, id);
    else localStorage.removeItem(config.storageKey);
  } catch {
    /* storage unavailable: we'll just look the file up again next time */
  }
}

/**
 * Find the workbook: remembered OneDrive item ID first (survives renames/moves),
 * then the default path. Returns null if neither works (caller offers a search).
 */
export async function findWorkbook(): Promise<DriveItem | null> {
  const stored = getStoredItemId();
  if (stored) {
    try {
      return await request<DriveItem>("GET", `/me/drive/items/${stored}?${ITEM_FIELDS}`);
    } catch (e) {
      if (!(e instanceof GraphError && e.status === 404)) throw e;
      storeItemId(null);
    }
  }
  // Yours, then one made by "Start a new cellar".
  for (const path of [config.defaultWorkbookPath, config.newCellarPath]) {
    const item = await itemAt(path);
    if (item) {
      storeItemId(item.id);
      return item;
    }
  }
  return null;
}

/** The file or folder at a path, or null if there's none. */
export async function itemAt(path: string): Promise<DriveItem | null> {
  try {
    return await request<DriveItem>("GET", `/me/drive/root:${encodePath(path)}?${ITEM_FIELDS}`);
  } catch (e) {
    if (e instanceof GraphError && e.status === 404) return null;
    throw e;
  }
}

export const getItem = (id: string): Promise<DriveItem> => request<DriveItem>("GET", `/me/drive/items/${id}?${ITEM_FIELDS}`);

/** A file and its content, as they are in OneDrive now. */
export async function downloadFile(id: string): Promise<{ item: DriveItem; content: Blob }> {
  const item = await request<DriveItem & { "@microsoft.graph.downloadUrl"?: string }>("GET", `/me/drive/items/${id}`);
  const link = item["@microsoft.graph.downloadUrl"];
  if (!link) throw new Error("OneDrive gave no download link for the file.");
  const res = await fetch(link); // a short-lived link that needs no sign-in
  if (!res.ok) throw new GraphError(res.status, String(res.status), "OneDrive couldn't send the file.");
  return { item, content: await res.blob() };
}

export async function searchWorkbooks(text: string): Promise<DriveItem[]> {
  const q = encodeURIComponent(text.replace(/'/g, "''"));
  const res = await request<{ value: DriveItem[] }>("GET", `/me/drive/root/search(q='${q}')?${ITEM_FIELDS}`);
  return res.value.filter((i) => i.name.toLowerCase().endsWith(".xlsx"));
}

// ---- Files in a OneDrive folder (producer logos, backups) -------------------

export interface FolderFile {
  id: string;
  name: string;
  eTag: string;
  created?: string;
  /** Short-lived link to the file's content (no sign-in needed). */
  downloadUrl?: string;
}

interface RawFile {
  id: string;
  name: string;
  eTag: string;
  createdDateTime?: string;
  file?: unknown;
  "@microsoft.graph.downloadUrl"?: string;
}

const toFolderFile = (f: RawFile): FolderFile => ({
  id: f.id,
  name: f.name,
  eTag: f.eTag,
  created: f.createdDateTime,
  downloadUrl: f["@microsoft.graph.downloadUrl"],
});

/** Files directly inside a folder. A folder that doesn't exist yet is empty. */
export const listFolder = async (path: string): Promise<FolderFile[]> => (await filesIn(path)).map(toFolderFile);

export const workbooksIn = async (path: string): Promise<DriveItem[]> => (await filesIn(path)).filter((f) => /\.xlsx$/i.test(f.name));

async function filesIn(path: string): Promise<(RawFile & DriveItem)[]> {
  const out: (RawFile & DriveItem)[] = [];
  let next: string | undefined = `/me/drive/root:${encodePath(path)}:/children?$top=200`;
  try {
    while (next) {
      const page: { value: (RawFile & DriveItem)[]; "@odata.nextLink"?: string } = await request<{
        value: (RawFile & DriveItem)[];
        "@odata.nextLink"?: string;
      }>("GET", next);
      out.push(...page.value.filter((f) => f.file));
      next = page["@odata.nextLink"];
    }
  } catch (e) {
    if (e instanceof GraphError && e.status === 404) return [];
    throw e;
  }
  return out;
}

/** Saves a small file (under 4 MB) at a path, replacing any file already there. The folder is created if needed. */
export async function uploadFile(path: string, content: Blob): Promise<FolderFile> {
  const f = await request<RawFile>("PUT", `/me/drive/root:${encodePath(path)}:/content?@microsoft.graph.conflictBehavior=replace`, content);
  return toFolderFile(f);
}

export async function renameFile(id: string, name: string): Promise<FolderFile> {
  const f = await request<RawFile>("PATCH", `/me/drive/items/${id}`, { name, "@microsoft.graph.conflictBehavior": "replace" });
  return toFolderFile(f);
}

/** Saves a new file; if the name is taken, OneDrive picks a new one ("Wine Cellar 1.xlsx"). Never replaces a file. */
export async function createFile(path: string, content: Blob): Promise<DriveItem> {
  return request<DriveItem>("PUT", `/me/drive/root:${encodePath(path)}:/content?@microsoft.graph.conflictBehavior=rename`, content);
}

/** Moves a file to the OneDrive recycle bin. */
export async function deleteFile(id: string): Promise<void> {
  await request("DELETE", `/me/drive/items/${id}`);
}

// ---- Excel workbook ---------------------------------------------------------

const enc = encodeURIComponent;

export interface TableSnapshot {
  address: TableAddress;
  /** Header row first, then data rows. */
  values: Cell[][];
}

export class Workbook {
  private constructor(readonly itemId: string, private readonly sessionId?: string) {}

  /** Sessionless, for reads. */
  static reader(itemId: string): Workbook {
    return new Workbook(itemId);
  }

  static async openSession(itemId: string): Promise<Workbook> {
    const res = await request<{ id: string }>(
      "POST",
      `/me/drive/items/${itemId}/workbook/createSession`,
      { persistChanges: true },
    );
    return new Workbook(itemId, res.id);
  }

  async close(): Promise<void> {
    if (!this.sessionId) return;
    try {
      await this.req("POST", "/closeSession", {});
    } catch {
      /* sessions also expire on their own */
    }
  }

  private req<T>(method: Method, path: string, body?: unknown): Promise<T> {
    // Reads go side by side, never in a $batch: Graph runs a batch's Excel reads one
    // after another (measured: 12–15 s as one batch against 2.3–3.8 s side by side).
    return request<T>(method, `/me/drive/items/${this.itemId}/workbook${path}`, body, this.sessionId);
  }

  /** Whole table including header row, plus its address. */
  async readTable(table: string): Promise<TableSnapshot> {
    const res = await this.req<{ address: string; values: Cell[][] }>(
      "GET",
      `/tables/${enc(table)}/range?$select=address,values`,
    );
    return { address: parseAddress(res.address), values: res.values };
  }

  /** A named range's first column (used for the dropdown lists on "Dont Touch"). */
  async readNamedList(name: string): Promise<string[]> {
    const res = await this.req<{ values: Cell[][] }>("GET", `/names/${enc(name)}/range?$select=values`);
    return res.values.map((r) => String(r[0] ?? "")).filter((v) => v !== "");
  }

  async writeCell(sheet: string, address: string, value: Cell): Promise<void> {
    await this.req("PATCH", `/worksheets/${enc(sheet)}/range(address='${address}')`, {
      values: [[value ?? ""]],
    });
  }

  async writeNumberFormat(sheet: string, address: string, formats: string[][]): Promise<void> {
    await this.req("PATCH", `/worksheets/${enc(sheet)}/range(address='${address}')`, { numberFormat: formats });
  }

  async writeFormulas(sheet: string, address: string, formulas: string[][]): Promise<void> {
    await this.req("PATCH", `/worksheets/${enc(sheet)}/range(address='${address}')`, { formulas });
  }

  /** Adds a new, empty worksheet. */
  async addWorksheet(name: string): Promise<void> {
    await this.req("POST", "/worksheets/add", { name });
  }

  /** Turns a range (header row included) into a table and gives it a name. */
  async addTable(sheet: string, address: string, name: string): Promise<void> {
    const t = await this.req<{ id: string }>("POST", `/worksheets/${enc(sheet)}/tables/add`, { address, hasHeaders: true });
    await this.req("PATCH", `/tables/${enc(t.id)}`, { name });
  }

  async writeValues(sheet: string, address: string, values: Cell[][]): Promise<void> {
    await this.req("PATCH", `/worksheets/${enc(sheet)}/range(address='${address}')`, { values });
  }

  /** Deletes cells and shifts the cells below up (used to remove one table row). */
  async deleteRange(sheet: string, address: string): Promise<void> {
    await this.req("POST", `/worksheets/${enc(sheet)}/range(address='${address}')/delete`, { shift: "Up" });
  }

  /** Adds a column at the end of a table. `values` is the header plus one cell per body row. */
  async addTableColumn(table: string, values: Cell[][]): Promise<void> {
    await this.req("POST", `/tables/${enc(table)}/columns/add`, { index: null, values: values.map((r) => r.map((v) => v ?? "")) });
  }

  /** Removes a table's column (by its header), with its cells; does nothing if it's already gone. */
  async deleteTableColumn(table: string, header: string): Promise<void> {
    try {
      await this.req("DELETE", `/tables/${enc(table)}/columns/${enc(header)}`);
    } catch (e) {
      if (e instanceof GraphError && (e.status === 404 || /notfound/i.test(e.code))) return;
      throw e;
    }
  }

  /** Appends a row to a table. Returns the new row's 0-based index and its values. */
  async addRow(table: string, row: Cell[]): Promise<{ index: number; values: Cell[][] }> {
    return this.req("POST", `/tables/${enc(table)}/rows`, { values: [row.map((v) => v ?? "")] });
  }

  /** Appends several rows to a table in one request. */
  async addRows(table: string, rows: Cell[][]): Promise<void> {
    if (!rows.length) return;
    await this.req("POST", `/tables/${enc(table)}/rows`, { values: rows.map((r) => r.map((v) => v ?? "")) });
  }

  /** Everything used on a worksheet, or null if the sheet doesn't exist. */
  async readUsedRange(sheet: string): Promise<Cell[][] | null> {
    try {
      const res = await this.req<{ values: Cell[][] }>("GET", `/worksheets/${enc(sheet)}/usedRange?$select=values`);
      return res.values;
    } catch (e) {
      if (e instanceof GraphError && (e.status === 404 || /notfound/i.test(e.code))) return null;
      throw e;
    }
  }

  /** Empties the cells in a range (values only). */
  async clearRange(sheet: string, address: string): Promise<void> {
    await this.req("POST", `/worksheets/${enc(sheet)}/range(address='${address}')/clear`, { applyTo: "Contents" });
  }

  /** Removes a worksheet; does nothing if it's already gone. */
  async deleteWorksheet(sheet: string): Promise<void> {
    try {
      await this.req("DELETE", `/worksheets/${enc(sheet)}`);
    } catch (e) {
      if (e instanceof GraphError && (e.status === 404 || /notfound/i.test(e.code))) return;
      throw e;
    }
  }
}

/** Run writes inside a workbook session that is always closed afterwards. */
export async function withSession<T>(itemId: string, fn: (wb: Workbook) => Promise<T>): Promise<T> {
  // The header's sync dot shows "Syncing…" while any session runs.
  sessionStarted();
  try {
    const wb = await Workbook.openSession(itemId);
    try {
      return await fn(wb);
    } finally {
      await wb.close();
    }
  } finally {
    sessionEnded();
  }
}
