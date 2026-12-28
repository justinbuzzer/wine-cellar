import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { msal, OfflineError } from "./auth";
import { isOfflineError, loadSnapshot, requestPersistentStorage, saveSnapshot } from "./offline";
import { setSyncView } from "./syncstatus";
import { config, setCurrency } from "./config";
import {
  checkSchema,
  inventoryColumns,
  hasContent,
  TASTING_COLUMNS,
  toTable,
  toTasting,
  toWine,
  type Cell,
  type SchemaCheck,
  type Tasting,
  type Wine,
} from "./data";
import { listWorkbooks } from "./backups";
import { findWorkbook, getStoredItemId, GraphError, storeItemId, timed, Workbook, type DriveItem } from "./graph";
import { COL_HOME, COL_KC, setColumns, setPlaces, usesNeutralColumns } from "./locations";
import { findQtyIssues, type QtyIssue } from "./bottlecheck";
import { readHistory } from "./history";
import { toOpening, type Opening } from "./historymodel";
import { readSales } from "./sales";
import { toSale, type Sale } from "./salesmodel";
import { readDrafts, toDraft, type Draft } from "./drafts";
import { readSettings, SETTINGS_TABLE } from "./settings";
import { layoutFromRows, type Layout } from "./spots";
import { fullPrefs, prefsFromRows, type AppPrefs } from "./prefs";
import { setGstRate } from "./purchase";
import { setFeatures } from "./features";
import Welcome, { startWelcomeCards } from "./views/Welcome";
import { setBoxNames } from "./spots";
import { readGroupBuys } from "./groupbuys";
import { toGbRow, type GbRow } from "./groupbuymodel";
import { readPurchases } from "./purchases";
import { toPurchase, type Purchase } from "./purchasemodel";
import { readSaleLists } from "./salelists";
import { toSlRow, type SlRow } from "./salelistmodel";
import { hasMovedColumns, readReserves, readTastingList } from "./reserves";
import { toRsRow, toTsRow, withHeaders, type RsRow, type TsRow } from "./reservemodel";

export interface WorkbookData {
  file: DriveItem;
  wines: Wine[];
  tastings: Tasting[];
  invSchema: SchemaCheck;
  tasSchema: SchemaCheck;
  /** Inventory rows whose bottle counts need repair (see Diagnostics). */
  qtyIssues: QtyIssue[];
  lists: Record<string, string[]>;
  timings: { label: string; ms: number }[];
  totalMs: number;
  /** Inventory has "Qty K Cellars" and "Qty Home" columns. */
  hasLocations: boolean;
  /** A cellar started in the app: its store columns are "Qty Store" / "Store Box". */
  neutralCols?: boolean;
  /** Bottles opened (empty until the first one is opened in the app). */
  history: Opening[];
  /** The "Opened" table exists in the workbook. */
  hasHistory: boolean;
  /** Bottles sold (empty until the first sale in the app). */
  sales: Sale[];
  /** The "Sold" table exists in the workbook. */
  hasSales: boolean;
  /** Unfinished tasting notes (the "Drafts" table; empty until the first draft). */
  drafts: Draft[];
  /** K Cellars boxes and Home racks (Settings page; empty until set up). */
  layout: Layout;
  /** Purchase defaults and the stocktake reminder (Settings; in the same table as the layout). */
  prefs: AppPrefs;
  /** Group buys split with friends (the "GroupBuys" table; empty until the first). */
  groupBuys: GbRow[];
  /** Bottles you bought, by date (the "Purchases" table; empty until the first purchase after it was added). */
  purchases: Purchase[];
  /** Wines on your sale lists (the "SaleLists" table; empty until the first list). */
  saleLists: SlRow[];
  /** Bottles held back for tastings (the "Reserved" table; empty until the first), with their tasting's name and date. */
  reserved: RsRow[];
  /** Tastings, planned and done (the "Tastings" table; null until it's made). */
  events: TsRow[] | null;
  /** The Reserved table still repeats each tasting's name, date and note (they move to the Tastings table once). */
  reservedOld: boolean;
}

export function describeError(e: unknown): string {
  if (e instanceof OfflineError || (isOfflineError(e) && navigator.onLine === false)) return new OfflineError().message;
  if (isOfflineError(e)) {
    const detail = (e as { errorCode?: string; message?: string }).errorCode || (e instanceof Error ? e.message : String(e));
    return `Couldn't reach Microsoft (${detail}). Check your internet connection, VPN or browser extensions, then try again.`;
  }
  if (e instanceof GraphError) {
    if (e.status === 423 || /lock/i.test(e.code)) {
      return "The workbook is locked for editing (is it open in desktop Excel?). Close it there, or use Excel for the web, and try again.";
    }
    return `${e.message} (Graph ${e.status} ${e.code})`;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

export async function loadWorkbook(file: DriveItem): Promise<WorkbookData> {
  const wb = Workbook.reader(file.id);
  const start = performance.now();
  const [inv, tas, hist, sold, drafts, settings, groups, bought, forSale, held, occasions, ...lists] = await Promise.all([
    timed(() => wb.readTable(config.tables.inventory)),
    timed(() => wb.readTable(config.tables.tastings)),
    timed(() => readHistory(wb)),
    timed(() => readSales(wb)),
    timed(() => readDrafts(wb)),
    timed(() => readSettings(wb)),
    timed(() => readGroupBuys(wb)),
    timed(() => readPurchases(wb)),
    timed(() => readSaleLists(wb)),
    timed(() => readReserves(wb)),
    timed(() => readTastingList(wb)),
    ...config.lists.map((n) => timed(() => wb.readNamedList(n))),
  ]);
  const invTable = toTable(inv.value.values);
  const tasTable = toTable(tas.value.values);
  // Before any wine is read: which columns hold the wine store's bottles.
  const neutralCols = usesNeutralColumns(invTable.headers);
  setColumns(neutralCols);
  const rowsOf = (snap: { values: Cell[][] } | null) =>
    snap ? toTable(snap.values).rows.filter((r) => Object.values(r).some((v) => v !== null)) : [];
  return {
    history: rowsOf(hist.value).map(toOpening),
    hasHistory: hist.value !== null,
    sales: rowsOf(sold.value).map(toSale),
    hasSales: sold.value !== null,
    drafts: rowsOf(drafts.value).map(toDraft).filter((d) => d.draftId),
    layout: layoutFromRows(rowsOf(settings.value)),
    prefs: prefsFromRows(rowsOf(settings.value)),
    groupBuys: rowsOf(groups.value).map(toGbRow).filter((r) => r.rowId && r.groupId),
    purchases: rowsOf(bought.value).map(toPurchase).filter((p) => p.purchaseId),
    saleLists: rowsOf(forSale.value).map(toSlRow).filter((r) => r.rowId && r.listId),
    events: occasions.value ? rowsOf(occasions.value).map(toTsRow).filter((e) => e.id) : null,
    reserved: withHeaders(
      rowsOf(held.value).map(toRsRow).filter((r) => r.rowId && r.tastingId),
      occasions.value ? rowsOf(occasions.value).map(toTsRow).filter((e) => e.id) : null,
    ),
    reservedOld: hasMovedColumns(held.value),
    file,
    wines: invTable.rows.filter(hasContent).map(toWine),
    tastings: tasTable.rows.filter(hasContent).map(toTasting),
    invSchema: checkSchema(invTable.headers, inventoryColumns()),
    neutralCols,
    tasSchema: checkSchema(tasTable.headers, TASTING_COLUMNS),
    lists: Object.fromEntries(config.lists.map((n, i) => [n, lists[i].value])),
    timings: [
      { label: `Table "${config.tables.inventory}"`, ms: inv.ms },
      { label: `Table "${config.tables.tastings}"`, ms: tas.ms },
      { label: `Table "${config.tables.history}"${hist.value ? "" : " (not created yet)"}`, ms: hist.ms },
      { label: `Table "${config.tables.sales}"${sold.value ? "" : " (not created yet)"}`, ms: sold.ms },
      { label: `Table "${config.tables.drafts}"${drafts.value ? "" : " (not created yet)"}`, ms: drafts.ms },
      { label: `Table "${SETTINGS_TABLE}"${settings.value ? "" : " (not created yet)"}`, ms: settings.ms },
      { label: `Table "GroupBuys"${groups.value ? "" : " (not created yet)"}`, ms: groups.ms },
      { label: `Table "Purchases"${bought.value ? "" : " (not created yet)"}`, ms: bought.ms },
      { label: `Table "SaleLists"${forSale.value ? "" : " (not created yet)"}`, ms: forSale.ms },
      { label: `Table "Reserved"${held.value ? "" : " (not created yet)"}`, ms: held.ms },
      { label: `Table "Tastings"${occasions.value ? "" : " (not created yet)"}`, ms: occasions.ms },
      { label: `${config.lists.length} dropdown lists (slowest)`, ms: Math.max(...lists.map((l) => l.ms)) },
    ],
    totalMs: Math.round(performance.now() - start),
    hasLocations: invTable.headers.includes(COL_KC) && invTable.headers.includes(COL_HOME),
    qtyIssues: findQtyIssues(invTable.headers, inv.value.values.slice(1)),
  };
}

interface Store {
  data: WorkbookData;
  reload(): Promise<void>;
  /** Replace (or add) one wine in the app's copy after a successful write. */
  putWine(w: Wine): void;
  /** Replace (or add) one tasting note after a successful write. */
  putTasting(t: Tasting): void;
  /** Add a history entry after a successful write. */
  putOpening(o: Opening): void;
  removeOpening(openId: string): void;
  putSale(s: Sale): void;
  removeSale(saleId: string): void;
  putDraft(d: Draft): void;
  removeDraft(draftId: string): void;
  putLayout(l: Layout): void;
  putPrefs(p: AppPrefs): void;
  /** Re-read the workbook from OneDrive in the background. */
  refresh(): Promise<void>;
  /** Replace the group buy rows after a write (writes return them all). */
  putGroupBuys(rows: GbRow[]): void;
  /** Replace the purchase log after a write (writes return it all). */
  putPurchases(rows: Purchase[]): void;
  /** Replace the sale list rows after a write (writes return them all). */
  putSaleLists(rows: SlRow[]): void;
  /** Replace the reserved rows after a write (writes return them all). */
  putReserves(rows: RsRow[]): void;
  /** Replace the Tastings table after a write (`moved`: the Reserved table no longer repeats their names). */
  putEvents(events: TsRow[], moved?: boolean): void;
  changeFile(): void;
}

const StoreContext = createContext<Store | null>(null);

export function useWorkbook(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error("useWorkbook outside WorkbookGate");
  return s;
}

export interface SyncInfo {
  /** When the workbook was last read from OneDrive (null: showing this device's saved copy). */
  syncedAt: number | null;
  /** Reading the workbook again now. */
  syncing: boolean;
}

// Kept apart from the data, so "Updating…" coming and going doesn't redraw every screen.
const SyncContext = createContext<SyncInfo>({ syncedAt: null, syncing: false });
export const useSyncInfo = (): SyncInfo => useContext(SyncContext);

/** Items that didn't change keep their old objects, so screens redraw only what did. */
function keepUnchanged<T>(before: T[] | undefined, after: T[], id: (x: T) => string | null): T[] {
  if (!before) return after;
  const old = new Map(before.map((x) => [id(x) ?? "", x] as const));
  let same = before.length === after.length;
  const out = after.map((x, i) => {
    const o = old.get(id(x) ?? "");
    const keep = o !== undefined && JSON.stringify(o) === JSON.stringify(x);
    if (!keep || before[i] !== o) same = false;
    return keep ? o : x;
  });
  return same ? before : out;
}

type Phase =
  | { kind: "finding" }
  | { kind: "notFound"; results: DriveItem[] | null }
  | { kind: "loading"; file: DriveItem }
  | { kind: "loaded"; data: WorkbookData }
  | { kind: "error"; message: string };

/** Whether the data on screen is fresh from OneDrive or the offline copy. */
type Sync =
  | { state: "fresh"; changed?: number; at?: number }
  | { state: "updating"; savedAt: number }
  | { state: "offline"; savedAt: number }
  | { state: "failed"; savedAt: number; message: string };

/** Wines added, gone, or with different bottles, place, status, name or price. */
function changedWines(before: WorkbookData["wines"] | undefined, after: WorkbookData["wines"]): number {
  if (!before) return 0;
  const key = (w: WorkbookData["wines"][number]) => [w.qty, w.kc, w.home, w.coming, w.status, w.kcSpots, w.homeSpots, w.name, w.vintage, w.price].join("|");
  const was = new Map(before.map((w) => [w.wineId, key(w)]));
  const now = new Set(after.map((w) => w.wineId));
  return after.filter((w) => was.get(w.wineId) !== key(w)).length + before.filter((w) => !now.has(w.wineId)).length;
}

/** Bump when WorkbookData changes shape, so an old offline copy is ignored. */
const SNAPSHOT_VERSION = 11;

function snapshotKey(): string {
  return `v${SNAPSHOT_VERSION}:${import.meta.env.MODE}:${msal.getActiveAccount()?.homeAccountId ?? "none"}`;
}

/**
 * Finds and loads the workbook, then renders children with the data available.
 * If this device has an offline copy, it's shown straight away while the
 * workbook is re-read in the background (or kept, with a notice, when offline).
 */
export function WorkbookGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ kind: "finding" });
  const [sync, setSync] = useState<Sync>({ state: "fresh" });
  // The header's sync dot follows this; tapping it when offline tries again.
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => setSyncView(sync, () => void refreshRef.current()), [sync]);
  const cachedAt = useRef<number | null>(null);
  /** The data on screen, to tell what an update changed. */
  const shownRef = useRef<WorkbookData | null>(null);
  if (phase.kind === "loaded") shownRef.current = phase.data;
  // Numbers dim while the copy on screen is being updated.
  useEffect(() => {
    document.body.classList.toggle("updating", sync.state === "updating");
  }, [sync.state]);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const key = snapshotKey();

  // Goes up when a workbook is chosen, so a read already running for the last one is dropped
  // when it finishes, rather than bringing that workbook back.
  const choice = useRef(0);

  const open = useCallback(async (file: DriveItem) => {
    const mine = ++choice.current;
    setPhase({ kind: "loading", file });
    try {
      const read = await loadWorkbook(file);
      if (choice.current !== mine) return;
      setPhase({ kind: "loaded", data: read });
      setSync({ state: "fresh" });
      setSyncedAt(Date.now());
    } catch (e) {
      setPhase({ kind: "error", message: describeError(e) });
    }
  }, []);

  const search = useCallback(async (from?: DriveItem) => {
    choice.current++;
    setSync({ state: "fresh" });
    setPhase({ kind: "notFound", results: null });
    try {
      setPhase({ kind: "notFound", results: await listWorkbooks(from) });
    } catch (e) {
      setPhase({ kind: "error", message: describeError(e) });
    }
  }, []);

  const find = useCallback(async () => {
    setPhase({ kind: "finding" });
    try {
      const file = await findWorkbook();
      if (file) return open(file);
      await search();
    } catch (e) {
      setPhase({ kind: "error", message: describeError(e) });
    }
  }, [open, search]);

  /** Re-reads the workbook while the offline copy stays on screen (dimmed), then says if wines changed. */
  const refresh = useCallback(async () => {
    const mine = choice.current;
    const savedAt = cachedAt.current ?? Date.now();
    setSync({ state: "updating", savedAt });
    try {
      const shown = shownRef.current;
      const known = shown?.file && shown.file.id === getStoredItemId() ? shown.file : null;
      // The file is looked up (in case it was moved or renamed) while it's read, not first.
      const [file, early] = await Promise.all([findWorkbook(), known ? loadWorkbook(known).catch(() => null) : Promise.resolve(null)]);
      if (choice.current !== mine) return;
      if (!file) return void search();
      const before = shown?.wines;
      const read = early && file.id === known?.id ? { ...early, file } : await loadWorkbook(file);
      if (choice.current !== mine) return;
      const fresh = {
        ...read,
        wines: keepUnchanged(before, read.wines, (w) => w.wineId),
        tastings: keepUnchanged(shown?.tastings, read.tastings, (t) => t.tastingId),
      };
      setPhase({ kind: "loaded", data: fresh });
      setSync({ state: "fresh", changed: changedWines(before, fresh.wines), at: Date.now() });
      setSyncedAt(Date.now());
    } catch (e) {
      if (choice.current !== mine) return;
      // "Offline" only when the device itself says so; otherwise show what failed.
      setSync(
        e instanceof OfflineError || (navigator.onLine === false && isOfflineError(e))
          ? { state: "offline", savedAt }
          : { state: "failed", savedAt, message: describeError(e) },
      );
    }
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const snap = await loadSnapshot<WorkbookData>(key);
      if (cancelled) return;
      if (snap && Array.isArray(snap.data?.wines)) {
        cachedAt.current = snap.savedAt;
        const saved = { ...snap.data, prefs: fullPrefs(snap.data.prefs) };
        setPhase({ kind: "loaded", data: saved });
        shownRef.current = saved; // so the refresh knows the file now, before the screen draws it
        void refresh();
      } else {
        void find();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, find, refresh]);

  // Box names shown on every label follow the layout (set while rendering, so labels are never a step behind).
  if (phase.kind === "loaded") {
    setBoxNames(phase.data.layout?.names);
    // Place names, which places are in use, the currency and the store's columns follow the workbook too.
    setColumns(!!phase.data.neutralCols);
    setPlaces(phase.data.prefs);
    setCurrency(phase.data.prefs.currency);
  }

  // GST used across the app follows the workbook's setting.
  const gst = phase.kind === "loaded" ? phase.data.prefs?.gstRate : undefined;
  useEffect(() => {
    if (typeof gst === "number") setGstRate(gst);
  }, [gst]);

  // Extras switched off in Settings leave the tab bar too.
  const features = phase.kind === "loaded" ? JSON.stringify(phase.data.prefs.features) : null;
  useEffect(() => {
    if (features) setFeatures(JSON.parse(features));
  }, [features]);

  // Keep the offline copy up to date with what's on screen (only fresh data). Copying
  // the whole workbook takes a moment, so it's saved once things settle (several
  // changes in a row are saved once), or straight away when the app is put away.
  useEffect(() => {
    if (phase.kind !== "loaded" || sync.state !== "fresh") return;
    cachedAt.current = Date.now();
    const data = phase.data;
    let saved = false;
    const save = () => {
      if (saved) return;
      saved = true;
      void saveSnapshot(key, data);
      requestPersistentStorage();
    };
    const timer = window.setTimeout(save, 2000);
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, [phase, sync.state, key]);

  // Showing the saved copy: try again when the connection returns, when the
  // app comes back into view, and every minute, so the notice never sticks.
  useEffect(() => {
    if (sync.state !== "offline" && sync.state !== "failed") return;
    const retry = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onVisible = () => document.visibilityState === "visible" && retry();
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(retry, 60_000);
    return () => {
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [sync.state, refresh]);

  if (phase.kind === "finding") return <Status text="Looking for your workbook in OneDrive…" />;
  if (phase.kind === "loading") return <Status text={`Reading ${phase.file.name}…`} />;
  if (phase.kind === "error") {
    return (
      <section className="card error">
        <h2>Something went wrong</h2>
        <p>{phase.message}</p>
        <button className="primary" onClick={() => void find()}>Try again</button>
      </section>
    );
  }
  if (phase.kind === "notFound") {
    return (
      <Welcome
        results={phase.results}
        onOpen={(f, made) => {
          storeItemId(f.id);
          if (made) startWelcomeCards();
          void open(f);
        }}
      />
    );
  }

  refreshRef.current = refresh;
  return (
    <StoreValue data={phase.data} setPhase={setPhase} refresh={refresh} search={search} syncedAt={syncedAt} syncing={sync.state === "updating"}>
      {children}
    </StoreValue>
  );
}

/** The data's context, rebuilt only when the data changes; "Updating…" and the last sync time go in their own. */
function StoreValue({
  data,
  setPhase,
  refresh,
  search,
  syncedAt,
  syncing,
  children,
}: {
  data: WorkbookData;
  setPhase: React.Dispatch<React.SetStateAction<Phase>>;
  refresh: () => Promise<void>;
  search: (from?: DriveItem) => Promise<void>;
  syncedAt: number | null;
  syncing: boolean;
  children: ReactNode;
}) {
  const store = useMemo((): Store => ({
    data,
    reload: async () => {
      const fresh = await loadWorkbook(data.file);
      setPhase((p) => (p.kind === "loaded" && p.data.file.id === data.file.id ? { kind: "loaded", data: fresh } : p));
    },
    putWine: (w) =>
      setPhase((p) => {
        if (p.kind !== "loaded") return p;
        const wines = p.data.wines.some((x) => x.wineId === w.wineId)
          ? p.data.wines.map((x) => (x.wineId === w.wineId ? w : x))
          : [...p.data.wines, w];
        return { kind: "loaded", data: { ...p.data, wines } };
      }),
    putTasting: (t) =>
      setPhase((p) => {
        if (p.kind !== "loaded") return p;
        const tastings = p.data.tastings.some((x) => x.tastingId === t.tastingId)
          ? p.data.tastings.map((x) => (x.tastingId === t.tastingId ? t : x))
          : [...p.data.tastings, t];
        return { kind: "loaded", data: { ...p.data, tastings } };
      }),
    putOpening: (o) =>
      setPhase((p) =>
        p.kind !== "loaded"
          ? p
          : { kind: "loaded", data: { ...p.data, hasHistory: true, history: [...p.data.history.filter((x) => x.openId !== o.openId), o] } },
      ),
    removeOpening: (id) =>
      setPhase((p) =>
        p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, history: p.data.history.filter((x) => x.openId !== id) } },
      ),
    putSale: (s) =>
      setPhase((p) =>
        p.kind !== "loaded"
          ? p
          : { kind: "loaded", data: { ...p.data, hasSales: true, sales: [...p.data.sales.filter((x) => x.saleId !== s.saleId), s] } },
      ),
    removeSale: (id) =>
      setPhase((p) =>
        p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, sales: p.data.sales.filter((x) => x.saleId !== id) } },
      ),
    putDraft: (d) =>
      setPhase((p) =>
        p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, drafts: [...p.data.drafts.filter((x) => x.draftId !== d.draftId), d] } },
      ),
    removeDraft: (id) =>
      setPhase((p) =>
        p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, drafts: p.data.drafts.filter((x) => x.draftId !== id) } },
      ),
    putLayout: (l) => setPhase((p) => (p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, layout: l } })),
    putPrefs: (pr) => setPhase((p) => (p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, prefs: pr } })),
    refresh,
    putGroupBuys: (rows) => setPhase((p) => (p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, groupBuys: rows } })),
    putPurchases: (rows) => setPhase((p) => (p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, purchases: rows } })),
    putSaleLists: (rows) => setPhase((p) => (p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, saleLists: rows } })),
    putReserves: (rows) =>
      setPhase((p) => (p.kind !== "loaded" ? p : { kind: "loaded", data: { ...p.data, reserved: withHeaders(rows, p.data.events) } })),
    putEvents: (events, moved) =>
      setPhase((p) =>
        p.kind !== "loaded"
          ? p
          : { kind: "loaded", data: { ...p.data, events, reserved: withHeaders(p.data.reserved, events), reservedOld: moved ? false : p.data.reservedOld } },
      ),
    changeFile: () => {
      storeItemId(null);
      void search(data.file);
    },
  }), [data, setPhase, refresh, search]);
  const sync = useMemo(() => ({ syncedAt, syncing }), [syncedAt, syncing]);
  return (
    <StoreContext.Provider value={store}>
      <SyncContext.Provider value={sync}>{children}</SyncContext.Provider>
    </StoreContext.Provider>
  );
}

export function Status({ text }: { text: string }) {
  return (
    <section className="card center">
      <div className="spinner" aria-hidden />
      <p>{text}</p>
    </section>
  );
}
