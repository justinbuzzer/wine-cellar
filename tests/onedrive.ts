// A pretend OneDrive with Excel workbooks in it. It answers the same requests the app
// sends to Microsoft Graph, and is as strict as the real one about the things that
// have gone wrong before: rows of the wrong width, ranges that don't fit their
// values, writes outside a session, deleting a table's last row.

import { vi } from "vitest";
import type { Cell } from "../src/data";
import { cellAddress, parseAddress } from "../src/sheet";

interface Table {
  id: string;
  name: string;
  sheet: string;
  /** 0-based position of the header row, and the number of rows including it. */
  row: number;
  col: number;
  rows: number;
  cols: number;
}

export class Book {
  sheets = new Map<string, Cell[][]>();
  tables: Table[] = [];
  lists = new Map<string, string[]>();
  /** Every cell written, e.g. "Inventory!R2", in order. */
  written: string[] = [];

  addTable(name: string, headers: readonly string[], rows: Record<string, Cell>[], sheet = name): this {
    this.sheets.set(sheet, [[...headers], ...rows.map((r) => headers.map((h) => r[h] ?? ""))]);
    this.tables.push({ id: `{${name}}`, name, sheet, row: 0, col: 0, rows: rows.length + 1, cols: headers.length });
    return this;
  }

  table(name: string): Table {
    const t = this.tables.find((x) => x.name === name || x.id === name);
    if (!t) throw new Refused(404, "ItemNotFound", `No table ${name}`);
    return t;
  }

  has = (name: string) => this.tables.some((t) => t.name === name);

  removeTable(name: string): void {
    const t = this.table(name);
    this.sheets.delete(t.sheet);
    this.tables = this.tables.filter((x) => x !== t);
  }

  grid(sheet: string): Cell[][] {
    const g = this.sheets.get(sheet);
    if (!g) throw new Refused(404, "ItemNotFound", `No sheet ${sheet}`);
    return g;
  }

  /** The table as Excel shows it: header row first, formulas worked out. */
  values(name: string): Cell[][] {
    const t = this.table(name);
    const g = this.grid(t.sheet);
    const headers = g[t.row].slice(t.col, t.col + t.cols).map(String);
    return Array.from({ length: t.rows }, (_, i) => {
      const row = Array.from({ length: t.cols }, (_, c) => g[t.row + i]?.[t.col + c] ?? "");
      return row.map((v) => (typeof v === "string" && v.startsWith("=") ? calculate(v, headers, row) : v));
    });
  }

  /** The table's rows as records, by heading. */
  rows(name: string): Record<string, Cell>[] {
    const [headers, ...body] = this.values(name);
    return body.map((r) => Object.fromEntries(headers.map((h, i) => [String(h), r[i]])));
  }

  row(name: string, idHeader: string, id: string): Record<string, Cell> {
    const r = this.rows(name).find((x) => x[idHeader] === id);
    if (!r) throw new Error(`${name} has no ${id}`);
    return r;
  }

  /** Everything in the workbook, to compare before and after. */
  everything(): Record<string, Record<string, Cell>[]> {
    return Object.fromEntries(this.tables.map((t) => [t.name, this.rows(t.name)]));
  }

  write(sheet: string, address: string, values: Cell[][]): void {
    const g = this.grid(sheet);
    const a = parseAddress(`${sheet}!${address}`);
    const [h, w] = [a.lastRow - a.firstRow + 1, a.lastCol - a.firstCol + 1];
    if (values.length !== h || values.some((r) => r.length !== w)) {
      throw new Refused(400, "InvalidArgument", `The values don't fit ${address}`);
    }
    values.forEach((r, i) =>
      r.forEach((v, j) => {
        const at = a.firstRow - 1 + i;
        while (g.length <= at) g.push([]);
        g[at][a.firstCol + j] = v ?? "";
        this.written.push(`${sheet}!${cellAddress(a.firstCol + j, at + 1)}`);
      }),
    );
  }
}

/** Two formulas are all the app writes: one column plus another, and one minus another. */
function calculate(formula: string, headers: string[], row: Cell[]): Cell {
  const [a, b] = [...formula.matchAll(/\[@\[?([^\]]+)\]/g)].map((m) => row[headers.indexOf(m[1])]);
  if (/\]-\[/.test(formula)) return typeof a === "number" && typeof b === "number" ? a - b : "";
  return (Number(a) || 0) + (Number(b) || 0);
}

class Refused extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

interface File {
  id: string;
  name: string;
  folder: string;
  created: string;
  modified: string;
  content: Blob;
  book?: Book;
  /** Whether OneDrive's search has caught up with this file. */
  searchable?: boolean;
}

interface Failure {
  match: RegExp;
  status: number;
  left: number;
  /** The change was made all the same: only the answer got lost. */
  afterwards: boolean;
}

export class OneDrive {
  files: File[] = [];
  /** "METHOD path" of every request. */
  requests: string[] = [];
  private sessions = new Set<string>();
  private failures: Failure[] = [];
  private count = 0;

  /** Answers the app's requests from now on. */
  connect(): this {
    vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => this.answer(String(url), init));
    return this;
  }

  add(path: string, content: Blob = new Blob(["PK made-up workbook"]), book?: Book): File {
    const cut = path.lastIndexOf("/");
    const now = new Date().toISOString();
    const f: File = { id: `file-${++this.count}`, name: path.slice(cut + 1), folder: path.slice(0, cut), created: now, modified: now, content, book };
    this.files.push(f);
    return f;
  }

  in = (folder: string) => this.files.filter((f) => f.folder === folder);

  /** The next `times` matching requests fail. */
  fail(match: RegExp, status: number, times = 1, afterwards = false): void {
    this.failures.push({ match, status, left: times, afterwards });
  }

  get openSessions(): number {
    return this.sessions.size;
  }

  private async answer(url: string, init: RequestInit): Promise<Response> {
    const method = init.method ?? "GET";
    const path = decodeURIComponent(url.replace("https://graph.microsoft.com/v1.0", "").replace(/[?&]\$?(select|top)=[^&]*/g, ""));
    this.requests.push(`${method} ${path}`);
    const failure = this.failures.find((f) => f.left > 0 && f.match.test(`${method} ${path}`));
    if (failure) failure.left--;
    try {
      if (failure && !failure.afterwards) throw new Refused(failure.status, "generalException", "Try again later");
      const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
      const out = this.handle(method, path, body, new Headers(init.headers as Record<string, string>).get("workbook-session-id"));
      if (failure) throw new Refused(failure.status, "generalException", "The answer was lost");
      return reply(200, out);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return reply(e.status, { error: { code: e.code, message: e.message } });
    }
  }

  private handle(method: string, path: string, body: any, session: string | null): unknown {
    // The Cloudflare Worker: this account isn't on its list.
    if (path.includes("wine-label-reader")) throw new Refused(403, "forbidden", "Not on the list");
    const download = /^https:\/\/download\/(.+)$/.exec(path);
    if (download) return this.file(download[1]).content;

    let m: RegExpExecArray | null;
    if ((m = /^\/me\/drive\/root\/search\(q='(.*)'\)$/.exec(path))) {
      // The real search leaves out files for days, even the workbook in use.
      return { value: this.files.filter((f) => f.searchable && f.name.toLowerCase().includes(m![1].toLowerCase())).map(item) };
    }
    if ((m = /^\/me\/drive\/root:(.+):\/children$/.exec(path))) {
      if (!this.in(m[1]).length) throw new Refused(404, "itemNotFound", "No such folder");
      return { value: this.in(m[1]).map(item) };
    }
    if ((m = /^\/me\/drive\/root:(.+):\/content\?@microsoft\.graph\.conflictBehavior=(\w+)$/.exec(path)) && method === "PUT") {
      const taken = (p: string) => this.files.find((f) => `${f.folder}/${f.name}` === p);
      let to = m[1];
      const old = taken(to);
      if (old && m[2] === "replace") {
        old.content = body;
        return item(old);
      }
      for (let n = 1; taken(to); n++) to = m[1].replace(/(\.\w+)$/, ` ${n}$1`);
      return item(this.add(to, body));
    }
    if ((m = /^\/me\/drive\/root:([^:]+)$/.exec(path))) {
      const f = this.files.find((x) => `${x.folder}/${x.name}` === m![1]);
      if (f) return item(f);
      if (this.in(m[1]).length) return { id: "folder", name: m[1], webUrl: `https://onedrive.example${m[1]}` };
      throw new Refused(404, "itemNotFound", "No such file");
    }
    if ((m = /^\/me\/drive\/items\/([^/]+)$/.exec(path)) && method === "GET") return item(this.file(m[1]));
    if ((m = /^\/me\/drive\/items\/([^/]+)\/workbook(\/.*)$/.exec(path))) {
      const f = this.file(m[1]);
      if (!f.book) throw new Refused(400, "notSupported", "Not a workbook");
      return this.workbook(f, method, m[2], body, session);
    }
    throw new Error(`The pretend OneDrive doesn't know: ${method} ${path}`);
  }

  private file(id: string): File {
    const f = this.files.find((x) => x.id === id);
    if (!f) throw new Refused(404, "itemNotFound", "No such file");
    return f;
  }

  private workbook(f: File, method: string, path: string, body: any, session: string | null): unknown {
    const b = f.book!;
    if (path === "/createSession") {
      const id = `session-${++this.count}`;
      this.sessions.add(id);
      return { id };
    }
    if (path === "/closeSession") {
      this.sessions.delete(session ?? "");
      return undefined;
    }
    let m: RegExpExecArray | null;
    if (method === "GET") {
      if ((m = /^\/tables\/(.+)\/range$/.exec(path))) {
        const t = b.table(m[1]);
        const address = `'${t.sheet}'!${cellAddress(t.col, t.row + 1)}:${cellAddress(t.col + t.cols - 1, t.row + t.rows)}`;
        return { address, values: b.values(m[1]) };
      }
      if ((m = /^\/names\/(.+)\/range$/.exec(path))) return { values: (b.lists.get(m[1]) ?? [""]).map((v) => [v]) };
      if ((m = /^\/worksheets\/(.+)\/usedRange$/.exec(path))) return { values: b.grid(m[1]) };
      throw new Error(`The pretend Excel doesn't know: ${method} ${path}`);
    }

    if (!session || !this.sessions.has(session)) throw new Refused(400, "invalidSession", "Changes need an open session");
    f.modified = new Date().toISOString();
    if (path === "/worksheets/add") {
      if (b.sheets.has(body.name)) throw new Refused(400, "ItemAlreadyExists", `There's already a sheet called ${body.name}`);
      b.sheets.set(body.name, []);
      return undefined;
    }
    if ((m = /^\/worksheets\/(.+)\/tables\/add$/.exec(path))) {
      const a = parseAddress(`${m[1]}!${body.address}`);
      const t: Table = { id: `{new-${++this.count}}`, name: `Table${this.count}`, sheet: m[1], row: a.firstRow - 1, col: a.firstCol, rows: a.lastRow - a.firstRow + 1, cols: a.lastCol - a.firstCol + 1 };
      b.tables.push(t);
      return { id: t.id };
    }
    if ((m = /^\/worksheets\/(.+)\/range\(address='(.+?)'\)(\/delete|\/clear)?$/.exec(path))) {
      const [, sheet, address, action] = m;
      if (action === "/delete") {
        const a = parseAddress(`${sheet}!${address}`);
        const t = b.tables.find((x) => x.sheet === sheet)!;
        if (t.rows <= 2) throw new Refused(400, "InvalidOperation", "A table keeps at least one row");
        if (a.lastRow !== a.firstRow || a.firstCol !== t.col || a.lastCol !== t.col + t.cols - 1) throw new Refused(400, "InvalidArgument", `${address} isn't one whole table row`);
        b.grid(sheet).splice(a.firstRow - 1, 1);
        t.rows--;
      } else if (action === "/clear") {
        const a = parseAddress(`${sheet}!${address}`);
        for (let r = a.firstRow - 1; r < a.lastRow; r++) for (let c = a.firstCol; c <= a.lastCol; c++) if (b.grid(sheet)[r]) b.grid(sheet)[r][c] = "";
      } else if (body.values) b.write(sheet, address, body.values);
      else if (body.formulas) b.write(sheet, address, body.formulas);
      return undefined;
    }
    if ((m = /^\/tables\/(.+)\/rows$/.exec(path))) {
      const t = b.table(m[1]);
      const g = b.grid(t.sheet);
      const index = t.rows - 1;
      for (const r of body.values as Cell[][]) {
        if (r.length !== t.cols) throw new Refused(400, "InvalidArgument", `${t.name} has ${t.cols} columns, not ${r.length}`);
        g.splice(t.row + t.rows, 0, [...Array(t.col).fill(""), ...r]);
        t.rows++;
      }
      return { index, values: body.values };
    }
    if ((m = /^\/tables\/(.+)\/columns\/add$/.exec(path))) {
      const t = b.table(m[1]);
      if (body.values.length !== t.rows) throw new Refused(400, "InvalidArgument", `${t.name} has ${t.rows} rows, not ${body.values.length}`);
      body.values.forEach((r: Cell[], i: number) => (b.grid(t.sheet)[t.row + i][t.col + t.cols] = r[0]));
      t.cols++;
      return undefined;
    }
    if ((m = /^\/tables\/(.+)\/columns\/(.+)$/.exec(path)) && method === "DELETE") {
      const t = b.table(m[1]);
      const c = b.grid(t.sheet)[t.row].indexOf(m[2]);
      if (c < 0) throw new Refused(404, "ItemNotFound", `No column ${m[2]}`);
      for (let i = 0; i < t.rows; i++) b.grid(t.sheet)[t.row + i].splice(c, 1);
      t.cols--;
      return undefined;
    }
    if ((m = /^\/tables\/(.+)$/.exec(path)) && method === "PATCH") {
      b.table(m[1]).name = body.name;
      return undefined;
    }
    if ((m = /^\/worksheets\/(.+)$/.exec(path)) && method === "DELETE") {
      b.grid(m[1]);
      b.sheets.delete(m[1]);
      b.tables = b.tables.filter((t) => t.sheet !== m![1]);
      return undefined;
    }
    throw new Error(`The pretend Excel doesn't know: ${method} ${path}`);
  }
}

const item = (f: File) => ({
  id: f.id,
  name: f.name,
  eTag: `${f.id}-1`,
  size: f.content.size,
  createdDateTime: f.created,
  lastModifiedDateTime: f.modified,
  webUrl: `https://onedrive.example${f.folder}/${f.name}`,
  parentReference: { path: `/drive/root:${f.folder}` },
  file: {},
  "@microsoft.graph.downloadUrl": `https://download/${f.id}`,
});

const reply = (status: number, body: unknown): Response =>
  ({
    ok: status < 400,
    status,
    statusText: String(status),
    headers: new Headers({ "Retry-After": "0.001" }),
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
    json: async () => body,
    blob: async () => body,
  }) as unknown as Response;
