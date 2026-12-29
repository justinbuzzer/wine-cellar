import { lazy, Suspense, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import type { AccountInfo } from "@azure/msal-browser";
import { isAllowed, signIn, signOut } from "./auth";
import { config } from "./config";
import { CrashGuard } from "./crash";
import { href, useRoute } from "./router";
import { useWorkbook, WorkbookGate } from "./store";
import { BackToTop, ToastProvider, useToast } from "./ui";
import { onUpdateReady, updateReady } from "./update";
import Cellar from "./views/Cellar";
import { probeReader, useReaderBlockedId } from "./label";
import WineDetail from "./views/WineDetail";
import SaleLists from "./views/SaleLists";
import Tastings, { ReserveGuard, TastingsMove } from "./views/Tastings";
import { WelcomeCards } from "./views/Welcome";
import WineList from "./views/WineList";
import { WeeklyBackup } from "./views/Backups";
import SellForm from "./views/SellForm";
import NoteView from "./views/NoteView";
import Notes from "./views/Notes";
import Overview from "./views/Overview";
import Storage from "./views/Storage";
import { useFeatures } from "./features";
import { LogoProvider } from "./logos";
import { BRAND, BrandLogo } from "./brand";
import { retrySync, useSyncStatus } from "./syncstatus";

/**
 * A screen loaded the first time it's opened, so opening the app reads less. If its
 * file has gone (a new version was published while the app was open), the app
 * reloads once into the new version.
 */
function screen<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return lazy(() =>
    load().catch((e: unknown) => {
      const key = "wine-cellar.reloadedForUpdate";
      if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) > 60_000) {
        sessionStorage.setItem(key, String(Date.now()));
        location.reload();
        return new Promise<never>(() => {});
      }
      throw e;
    }),
  );
}
const Diagnostics = screen(() => import("./views/Diagnostics"));
const Help = screen(() => import("./views/Help"));
const WineForm = screen(() => import("./views/WineForm"));
const PurchaseForm = screen(() => import("./views/PurchaseForm"));
const NoteForm = screen(() => import("./views/NoteForm"));
const NoteCompare = screen(() => import("./views/NoteCompare"));
const History = screen(() => import("./views/History"));
const Producers = screen(() => import("./views/Producers"));
const Sales = screen(() => import("./views/Sales"));
const Stocktake = screen(() => import("./views/Stocktake"));
const Settings = screen(() => import("./views/Settings"));
const GroupBuys = screen(() => import("./views/GroupBuys"));
const Blind = screen(() => import("./views/Blind"));
const Arrivals = screen(() => import("./views/Arrivals"));
const OpenBottles = screen(() => import("./views/OpenBottles"));

export default function App({ account }: { account: AccountInfo | null }) {
  if (!account) {
    return (
      <Shell>
        <section className="card center">
          <p>Sign in with your Microsoft account to open your wine cellar.</p>
          <button className="primary" onClick={() => signIn()}>Sign in with Microsoft</button>
        </section>
      </Shell>
    );
  }
  if (!isAllowed(account)) {
    return (
      <Shell>
        <section className="card center">
          <p>This account isn't authorised to use this app.</p>
          <button className="link" onClick={() => void signOut()}>Sign out</button>
        </section>
      </Shell>
    );
  }
  return (
    <ToastProvider>
      <Shell tabs>
        <WorkbookGate>
          <LogoProvider>
            <TestBanner />
            <ScreenGuard>
              <Suspense fallback={null}>
                <Routes />
              </Suspense>
            </ScreenGuard>
            <ReserveGuard />
            <TastingsMove />
            <UpdateNotice />
            <WeeklyBackup />
            <WelcomeCards />
          </LogoProvider>
        </WorkbookGate>
      </Shell>
    </ToastProvider>
  );
}

/** A screen that stops with an error says so in its place; the tabs keep working. */
function ScreenGuard({ children }: { children: ReactNode }) {
  return <CrashGuard page={useRoute().join("/")}>{children}</CrashGuard>;
}

/** When a new version of the app has arrived while it's open: a Reload to open it. */
function UpdateNotice() {
  const toast = useToast();
  useEffect(() => {
    const say = () => toast({ text: "A new version of the app is ready.", action: { label: "Reload", run: () => location.reload() } });
    if (updateReady()) say();
    return onUpdateReady(say);
  }, [toast]);
  return null;
}

const TABS = [
  { path: "cellar", label: "Cellar" },
  { path: "notes", label: "Notes" },
  { path: "overview", label: "Overview" },
  { path: "list", label: "Wine list" },
  { path: "groupbuys", label: "Group Buys" },
  { path: "settings", label: "Settings" },
];

/** Simple line icons for the tab dock (drawn here so they look the same on every phone). */
function TabIcon({ path }: { path: string }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
      {path === "cellar" && (
        <g {...p}>
          <path d="M10 2.5h4M10.5 2.5v4.2c0 .6-.3 1.1-.7 1.5L8.6 9.6c-.4.4-.6.9-.6 1.5V20a1.5 1.5 0 0 0 1.5 1.5h5a1.5 1.5 0 0 0 1.5-1.5v-8.9c0-.6-.2-1.1-.6-1.5l-1.2-1.4c-.4-.4-.7-.9-.7-1.5V2.5" />
          <path d="M8 13.5h8v4H8z" />
        </g>
      )}
      {path === "notes" && (
        <g {...p}>
          <path d="M6 3.5h9l3 3v14H6z" />
          <path d="M9 10h6M9 13.5h6M9 17h4" />
        </g>
      )}
      {path === "overview" && (
        <g {...p}>
          <path d="M4 20.5h16" />
          <path d="M6.5 17v-5M11 17V7M15.5 17v-7.5M20 17V4.5" />
        </g>
      )}
      {path === "list" && (
        <g {...p}>
          <path d="M9 6.5h11M9 12h11M9 17.5h11" />
          <circle cx="5" cy="6.5" r=".9" />
          <circle cx="5" cy="12" r=".9" />
          <circle cx="5" cy="17.5" r=".9" />
        </g>
      )}
      {path === "settings" && (
        <g {...p}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </g>
      )}
      {path === "groupbuys" && (
        <g {...p}>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 20c.4-3.4 2.9-5.5 6-5.5s5.6 2.1 6 5.5" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M16.2 14.6c2.7.1 4.4 1.9 4.8 5.4" />
        </g>
      )}
    </svg>
  );
}

/** Saved / Syncing… / Offline, top right. Offline or not updated: tap to try again. */
function SyncDot() {
  const { view, active } = useSyncStatus();
  const k = view.state === "offline" ? "offline" : view.state === "failed" ? "failed" : view.state === "updating" || active > 0 ? "busy" : "ok";
  const at = view.savedAt ? new Date(view.savedAt).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  const label = { ok: "Saved", busy: view.state === "updating" ? "Updating…" : "Saving…", offline: "Offline", failed: "Not updated" }[k];
  // Once the copy on screen is updated: say so if wines changed since last time.
  const toast = useToast();
  const told = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (view.state !== "fresh" || !view.changed || !view.at || told.current === view.at) return;
    told.current = view.at;
    toast({ text: `Updated · ${view.changed} wine${view.changed === 1 ? "" : "s"} changed since last time` });
  }, [view, toast]);
  const title = {
    ok: "Up to date with OneDrive",
    busy: "Reading or saving your workbook…",
    offline: `Offline: showing your cellar as saved on this device at ${at}. Changes need a connection. Tap to try again.`,
    failed: `Couldn't update from OneDrive (${view.message ?? "unknown error"}). Showing the copy saved at ${at}. Tap to try again.`,
  }[k];
  const tappable = k === "offline" || k === "failed";
  return (
    <button type="button" className={`sync-dot ${k}`} title={title} aria-label={title} aria-live="polite" onClick={tappable ? retrySync : undefined} tabIndex={tappable ? 0 : -1}>
      {label}
    </button>
  );
}

function Shell({ tabs, children }: { tabs?: boolean; children: ReactNode }) {
  const route = useRoute();
  const ft = useFeatures();
  useReaderBlockedId(); // the camera buttons come and go with it
  useEffect(() => {
    void probeReader();
  }, []);
  const section =
    route[0] === "wine" || route[0] === "arrivals" || route[0] === "open" || route[0] === "add" || route[0] === "edit" || route[0] === "purchase" || route[0] === "sell" || route[0] === "stocktake" || route[0] === "storage" || !route[0]
      ? "cellar"
      : route[0] === "note" || route[0] === "blind" || route[0] === "tastings" || route[0] === "reserved"
        ? "notes"
        : route[0] === "history" || route[0] === "producers" || route[0] === "sales"
          ? "overview"
          : route[0] === "forsale"
            ? "list"
            : route[0];
  const page = route[0] ?? "cellar";
  const isListPage = page === "cellar" || page === "list" || page === "notes" || page === "overview" || page === "history" || page === "producers" || page === "sales" || page === "groupbuys" || page === "blind" || page === "tastings";
  return (
    <div className="app">
      <header className="topbar">
        <h1>
          <a href={href("cellar")} aria-label={BRAND}>
            <BrandLogo />
          </a>
        </h1>
        {/* On a computer the dock sits here, between the logo and the buttons; on a phone it floats at the bottom. */}
        {tabs && (
          <nav className="tabs dock" aria-label="Sections">
            {TABS.filter((t) => t.path !== "groupbuys" || ft.groupBuys).map((t) => (
              <a
                key={t.path}
                href={href(t.path)}
                className={`${section === t.path ? "on" : ""}${t.path === "settings" ? " dock-settings" : ""}`}
                title={t.label}
                aria-label={t.label}
                onClick={(e) => {
                  // Tapping the tab you're already on goes back to the top.
                  if (page === t.path) {
                    e.preventDefault();
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
              >
                <TabIcon path={t.path} />
                <span>{t.label}</span>
              </a>
            ))}
          </nav>
        )}
        {tabs && <SyncDot />}
      </header>
      <main>{children}</main>
      {tabs && isListPage && <BackToTop />}
    </div>
  );
}

function TestBanner() {
  const { data } = useWorkbook();
  const isTest = /test/i.test(data.file.name);
  if (config.usingTestFile && !isTest) {
    return <div className="banner real">Development mode is using a file that isn't the TEST copy: {data.file.name}</div>;
  }
  if (isTest) return <div className="banner test">TEST copy: {data.file.name}</div>;
  return null;
}

function Routes() {
  const [page, arg, sub, subArg, extra, last] = useRoute();
  if (page === "note") {
    if (arg === "new") {
      // At a tasting: a note, a blind note, or one for a wine of its line-up (dated when it was drunk).
      if (sub === "at" && subArg) {
        const occasionId = subArg;
        if (extra === "blind") return <NoteForm key={`new-at-${subArg}-blind`} occasionId={occasionId} blindStart />;
        if (extra) return <NoteForm key={`new-at-${subArg}-${extra}`} occasionId={occasionId} wineId={extra} date={last} />;
        return <NoteForm key={`new-at-${subArg}`} occasionId={occasionId} />;
      }
      if (sub === "wine") return <NoteForm key={`new-w-${subArg}-${extra ?? ""}`} wineId={subArg} date={extra} />;
      if (sub === "from") return <NoteForm key={`new-t-${subArg}`} fromId={subArg} />;
      return <NoteForm key="new" />;
    }
    if (arg === "draft" && sub) return <NoteForm key={`draft-${sub}`} draftId={sub} />;
    if (arg && sub === "edit") return <NoteForm key={`edit-${arg}`} editId={arg} />;
    if (arg && sub === "compare") return <NoteCompare key={`cmp-${arg}`} id={arg} />;
    if (arg) return <NoteView key={arg} id={arg} />;
  }
  switch (page) {
    case undefined:
    case "cellar":
      return <Cellar />;
    case "wine":
      return <WineDetail key={arg} id={arg} />;
    case "add":
      return <WineForm key="add" />;
    case "purchase":
      return <PurchaseForm key={`${arg ?? "purchase"}-${sub ?? ""}`} startGroup={arg === "group"} wineId={arg === "wine" ? sub : undefined} fromPhoto={arg === "photo"} />;
    case "arrivals":
      return <Arrivals />;
    case "open":
      return <OpenBottles key={arg ?? "open"} preselect={arg} />;
    case "blind":
      return <Blind />;
    case "groupbuys":
      return <GroupBuys key={`${arg ?? ""}-${sub ?? ""}`} view={arg} arg={sub} />;
    case "sell":
      return <SellForm key={`${arg ?? "sell"}-${sub ?? ""}`} preselect={arg} fromWine={sub === "wine" ? arg : undefined} />;
    case "stocktake":
      return <Stocktake key={`${arg ?? ""}-${sub ?? ""}-${subArg ?? ""}-${extra ?? ""}`} step={arg} arg={sub} spot={subArg} from={extra} />;
    case "settings":
      return <Settings key={arg ?? ""} arg={arg} />;
    case "storage":
      return <Storage key={`${arg ?? ""}-${sub ?? ""}-${subArg ?? ""}`} loc={arg} spot={sub} step={subArg} />;
    case "edit":
      return <WineForm key={`edit-${arg}`} id={arg} />;
    case "list":
      return <WineList />;
    case "forsale":
      return <SaleLists key={`${arg ?? ""}-${sub ?? ""}-${subArg ?? ""}`} arg={arg} sub={sub} subArg={subArg} />;
    case "tastings":
      return <Tastings key={`${arg ?? ""}-${sub ?? ""}`} arg={arg} sub={sub} />;
    case "reserved":
      // Old links (the Wine list's Reserved page before tastings moved to the Notes tab).
      return <Moved to={["tastings", arg, sub].filter(Boolean).join("/")} />;
    case "notes":
      return <Notes />;
    case "overview":
      return <Overview />;
    case "history":
      return <History key={arg ?? "all"} month={arg} />;
    case "producers":
      return <Producers />;
    case "sales":
      return <Sales key={arg ?? "all"} period={arg} />;
    case "diagnostics":
      return <Diagnostics />;
    case "help":
      return <Help />;
    default:
      return <Cellar />;
  }
}

/** An old address: goes on to where the page is now. */
function Moved({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(`#/${to}`);
  }, [to]);
  return null;
}
