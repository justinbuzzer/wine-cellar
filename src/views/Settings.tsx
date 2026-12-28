import { Icon, type IconName } from "../icons";
import { Fragment, useMemo, useState } from "react";
import { href } from "../router";
import { saveLayoutChange, savePrefs, SETTINGS_SHEET } from "../settings";
import { msal, signOut } from "../auth";
import { clearSnapshots } from "../offline";
import { config } from "../config";
import { changeGroupBuy } from "../groupbuys";
import { isMe, personKey } from "../groupbuymodel";
import { activeLocations, isActive, placeName, type Location } from "../locations";
import { CURRENCIES, FEATURE_LABELS, STOCKTAKE_EVERY, type AppPrefs, type Features } from "../prefs";
import { bottles, Fold, FoldsStartOpen, InstallRow, useFold } from "../ui";
import { BackupRow } from "./Backups";
import ReaderOff from "./ReaderOff";
import { BUILD } from "../update";
import {
  columnLetters, drawnRows, hasGrid, HOME_OVERFLOW, looseSpot, looseSpots, MAX_COLS, MAX_LOOSE, MAX_RACKS, MAX_ROWS, rackSpot, strays, topSpot,
  type Layout, spotName, spotTotals, BOX_COLOURS, boxColour, colourLabel, withLooseAdded, withLooseRemoved, type BoxColour,
} from "../spots";
import { describeError, useSyncInfo, useWorkbook } from "../store";
import { useToast } from "../ui";
import { getTextSize, setTextSize, TEXT_SIZES, type TextSizeKey } from "../textsize";
import { setThemeChoice, themeChoice, type ThemeChoice } from "../theme";

const KC_KEYS = ["kcCols", "kcRows", "kcRow1", "kcOverflow", "kcLoose", "looseGone", "colours", "boxSize", "looseSize"] as const;
const HOME_KEYS = ["homeRacks", "homeOverflow", "rackSize"] as const;

type SectionKey = "cellar" | "storage" | "purchases" | "groupbuys" | "display" | "account";

/**
 * #/settings lists the sections, each with what it's set to now; #/settings/<section>
 * opens one, with its cards open. (#/settings/layout, from older links, opens Storage.)
 */
export default function Settings({ arg }: { arg?: string }) {
  const { data } = useWorkbook();
  const { syncedAt, syncing } = useSyncInfo();
  const friends = useFriends();
  const p = data.prefs;
  const ft = p.features;
  const sections: { key: SectionKey; icon: IconName; title: string; summary: string }[] = [
    { key: "cellar", icon: "glass", title: "Your cellar", summary: `${placesSummary(p)} · ${extrasSummary(ft)}` },
    { key: "storage", icon: "box", title: "Storage", summary: storageSummary(data.layout) },
    { key: "purchases", icon: "receipt", title: ft.stocktake ? "Purchases and stocktakes" : "Purchases", summary: prefsSummary(p) },
    ...(ft.groupBuys ? [{ key: "groupbuys" as const, icon: "coin" as const, title: "Group Buys", summary: friendsSummary(friends.length) }] : []),
    { key: "display", icon: "palette", title: "Display", summary: `${themeLabel(themeChoice())} · ${textSizeLabel(getTextSize()).toLowerCase()} text` },
    { key: "account", icon: "lock", title: "Account", summary: accountSummary(data.file.name, syncedAt, syncing) },
  ];
  const shown = sections.find((x) => x.key === (arg === "layout" ? "storage" : arg));

  if (!shown) {
    return (
      <>
        <h2 className="st-title">Settings</h2>
        <nav className="card set-sections" aria-label="Settings">
          {sections.map((x) => (
            <a key={x.key} className="set-section" href={href(`settings/${x.key}`)}>
              <span className="set-section-icon" aria-hidden="true"><Icon name={x.icon} /></span>
              <span className="set-fold-text">
                <strong>{x.title}</strong>
                <span className="muted small">{x.summary}</span>
              </span>
              <span className="set-section-chev" aria-hidden="true" />
            </a>
          ))}
        </nav>

        <h3 className="set-group">Tools</h3>
        <section className="card set-tools">
          <a href={href("help")}><Icon name="note" /> How do I…? →</a>
          <a href={href("storage")}><Icon name="box" /> Boxes and racks →</a>
          {ft.stocktake && <a href={href("stocktake")}><Icon name="clipboard" /> Stocktake →</a>}
          <a href={href("producers")}><Icon name="tag" /> Producer logos →</a>
          <a href={href("diagnostics")}><Icon name="pulse" /> Diagnostics → <span className="muted small">bottle-count check and repair, duplicates</span></a>
        </section>
      </>
    );
  }

  return (
    <FoldsStartOpen.Provider value={true}>
      <a className="back" href={href("settings")}>← Settings</a>
      <h2 className="st-title">{shown.title}</h2>
      {shown.key === "cellar" && (
        <>
          <PlacesCard />
          <FeaturesCard />
        </>
      )}
      {shown.key === "storage" && <StorageCards />}
      {shown.key === "purchases" && <PrefsCard />}
      {shown.key === "groupbuys" && <FriendsCard />}
      {shown.key === "display" && (
        <>
          <ThemeCard />
          <TextSizeCard />
        </>
      )}
      {shown.key === "account" && <AccountCard />}
    </FoldsStartOpen.Provider>
  );
}

/** Storage: the boxes and the racks, saved together with Save layout. Box colours change only here. */
function StorageCards() {
  const { data, putLayout } = useWorkbook();
  const toast = useToast();
  const [f, setF] = useState<Layout>(data.layout);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Layout>) => setF({ ...f, ...p });
  const changed = JSON.stringify(f) !== JSON.stringify(data.layout);
  const [kcOpen, toggleKc] = useFold();
  const [homeOpen, toggleHome] = useFold();
  // A card with unsaved changes stays open.
  const kcChanged = KC_KEYS.some((k) => f[k] !== data.layout[k]);
  const homeChanged = HOME_KEYS.some((k) => f[k] !== data.layout[k]);

  // Spots that would hold bottles but no longer be in the layout.
  const lost = (["K Cellars", "Home"] as const).flatMap((loc) => strays(data.wines, f, loc).map(([s, n]) => ({ loc, s, n })));

  async function save() {
    setBusy(true);
    try {
      await saveLayoutChange(data.file.id, data.layout, f);
      putLayout(f);
      toast({ text: "Storage layout saved." });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  const cols = columnLetters(f.kcCols);
  return (
    <>
      {isActive("K Cellars") && <Fold title={`${placeName("K Cellars")} boxes`} summary={kcSummary(f, cols)} open={kcOpen || kcChanged} onToggle={toggleKc}>
        <div className="set-fold-extra">
          <span />
          <a href={href("storage")}>View boxes →</a>
        </div>
        <Num label="Columns" hint={cols.length ? `${cols[0]}–${cols[cols.length - 1]}` : "none"} value={f.kcCols} max={MAX_COLS} onChange={(kcCols) => set({ kcCols })} />
        <Num label="Rows" value={f.kcRows} max={MAX_ROWS} onChange={(kcRows) => set({ kcRows })} />
        <div className="set-row">
          <span>Row 1 is at the</span>
          <div className="seg set-seg">
            {(["Top", "Bottom"] as const).map((v) => (
              <button key={v} type="button" className={f.kcRow1 === v ? "on" : ""} onClick={() => set({ kcRow1: v })}>{v}</button>
            ))}
          </div>
        </div>
        <label className="set-row switch">
          <span>Overflow spot on top of each column</span>
          <input type="checkbox" checked={f.kcOverflow} onChange={(e) => set({ kcOverflow: e.target.checked })} />
        </label>
        <Num
          label="Loose cardboard boxes"
          hint={
            looseSpots(f).length
              ? `L1–${looseSpot(f.kcLoose)}${f.looseGone.length ? `, not ${f.looseGone.map((n) => looseSpot(n)).join(", ")}` : ""}`
              : "none"
          }
          value={looseSpots(f).length}
          max={MAX_LOOSE}
          onChange={(n) => {
            if (n > looseSpots(f).length) return setF(withLooseAdded(f).layout);
            // Minus takes away the last empty box, never one with bottles in it.
            const held = spotTotals(data.wines, "K Cellars").bySpot;
            const empty = [...looseSpots(f)].reverse().find((s) => !held.get(s));
            if (empty) setF(withLooseRemoved(f, empty));
            else toast({ text: "Every loose box has bottles in it. Move them out first, then remove the box." });
          }}
        />
        <Num label="Bottles per box" hint="Bordeaux size" value={f.boxSize} max={200} onChange={(boxSize) => set({ boxSize })} />
        {looseSpots(f).length > 0 && <Num label="Bottles per loose box" hint="Bordeaux size" value={f.looseSize} max={200} onChange={(looseSize) => set({ looseSize })} />}
        <OwnSizes f={f} loc="K Cellars" />

        <PaintBoxes f={f} cols={cols} onChange={(colours) => set({ colours })} />
      </Fold>}

      {isActive("Home") && <Fold title={`${placeName("Home")} racks`} summary={f.homeRacks ? `${f.homeRacks} rack${f.homeRacks === 1 ? "" : "s"}${f.homeOverflow ? " + overflow" : ""}` : "Not set up"} open={homeOpen || homeChanged} onToggle={toggleHome}>
        <Num label="Racks" hint="Rack 1 at the top" value={f.homeRacks} max={MAX_RACKS} onChange={(homeRacks) => set({ homeRacks })} />
        <label className="set-row switch">
          <span>Overflow spot</span>
          <input type="checkbox" checked={f.homeOverflow} onChange={(e) => set({ homeOverflow: e.target.checked })} />
        </label>
        {f.homeRacks > 0 && <Num label="Bottles per rack" hint={f.rackSize ? "Bordeaux size" : "not set"} value={f.rackSize} max={500} onChange={(rackSize) => set({ rackSize })} />}
        <OwnSizes f={f} loc="Home" />
        {f.homeRacks > 0 && (
          <div className="chips preview-chips">
            {Array.from({ length: f.homeRacks }, (_, i) => <span key={i} className="chip">{rackSpot(i + 1)}</span>)}
            {f.homeOverflow && <span className="chip dashed">{HOME_OVERFLOW}</span>}
          </div>
        )}
      </Fold>}

      {lost.length > 0 && (
        <p className="notice">
          {lost.length === 1 ? "This spot holds" : "These spots hold"} bottles but {lost.length === 1 ? "isn't" : "aren't"} in the layout:{" "}
          {lost.map((x) => `${placeName(x.loc)} ${x.s} (${x.n})`).join(", ")}. They'll show under “Not in your layout” on the boxes page until you move them.
        </p>
      )}

      {/* Only while the storage layout has unsaved changes (other settings save on their own). */}
      {changed && (
        <div className="save-bar">
          <button className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save layout"}</button>
          <button className="link" disabled={busy} onClick={() => setF(data.layout)}>Undo changes</button>
          <span className="muted small">Saved on an “{SETTINGS_SHEET}” sheet in your workbook.</span>
        </div>
      )}
    </>
  );
}

/** "A–F × 8 rows", or null with no grid. */
const gridText = (f: Layout, cols: string[]) => (hasGrid(f) ? `${cols[0]}–${cols[cols.length - 1]} × ${f.kcRows} row${f.kcRows === 1 ? "" : "s"}` : null);

/** "A–F × 8 rows · top spots · 12 loose", or "Not set up". */
function kcSummary(f: Layout, cols: string[]): string {
  const parts = [
    gridText(f, cols),
    hasGrid(f) && f.kcOverflow ? "top spots" : null,
    looseSpots(f).length ? `${looseSpots(f).length} loose` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not set up";
}

/** For the Settings list: "A–F × 8 rows · 12 loose · 6 racks", places switched off left out. */
function storageSummary(f: Layout): string {
  const parts = [
    isActive("K Cellars") ? gridText(f, columnLetters(f.kcCols)) : null,
    isActive("K Cellars") && looseSpots(f).length ? `${looseSpots(f).length} loose` : null,
    isActive("Home") && f.homeRacks ? `${f.homeRacks} rack${f.homeRacks === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not set up";
}

/** "K Cellars · not yet arrived · GST 9% · stocktake every 6 mo" */
function prefsSummary(p: AppPrefs): string {
  return [
    activeLocations().length > 1 ? placeName(p.defaultWhere) : null,
    p.defaultNya ? "not yet arrived" : null,
    `GST ${p.gstRate}%`,
    !p.features.stocktake ? null : p.stocktakeMonths ? `stocktake every ${p.stocktakeMonths} mo` : "no stocktake reminder",
  ].filter(Boolean).join(" · ");
}

/** "K Cellars and Home · SGD" */
const placesSummary = (p: AppPrefs) => [p.storeOn && p.storeName, p.homeOn && p.homeName].filter(Boolean).join(" and ") + ` · ${p.currency}`;

/** "all extras on", "2 extras on", "just the basics" */
function extrasSummary(ft: Features): string {
  const keys = Object.keys(FEATURE_LABELS) as (keyof Features)[];
  const n = keys.filter((k) => ft[k]).length;
  return n === keys.length ? "all extras on" : n ? `${n} extra${n === 1 ? "" : "s"} on` : "just the basics";
}

const friendsSummary = (n: number) => (n ? `${n} friend${n === 1 ? "" : "s"}` : "No friends yet");

const when = (t: number) => new Date(t).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** "Wine Knowledge Bank v3 · synced 7 Dec, 10:07 pm" */
const accountSummary = (file: string, syncedAt: number | null, syncing: boolean) =>
  `${file.replace(/\.xlsx$/i, "")} · ${syncing ? "reading now…" : syncedAt ? `synced ${when(syncedAt)}` : "this device's copy"}`;

const THEMES: { key: ThemeChoice; label: string }[] = [
  { key: "auto", label: "Automatic" },
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
];
const themeLabel = (c: ThemeChoice) => THEMES.find((t) => t.key === c)?.label ?? "Automatic";
const textSizeLabel = (k: TextSizeKey) => TEXT_SIZES.find((s) => s.key === k)?.label ?? "Default";

/** Light or dark for this device (Automatic follows the device): applies straight away. */
function ThemeCard() {
  const [choice, setChoice] = useState<ThemeChoice>(themeChoice());
  const [open, toggle] = useFold();
  return (
    <Fold title="Theme" summary={themeLabel(choice)} open={open} onToggle={toggle}>
      <div className="seg set-theme" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.key}
            type="button"
            role="radio"
            aria-checked={choice === t.key}
            className={choice === t.key ? "on" : ""}
            onClick={() => {
              setThemeChoice(t.key);
              setChoice(t.key);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
    </Fold>
  );
}

/** Purchase defaults and the stocktake reminder, saved in the workbook. */
function PrefsCard() {
  const { data, putPrefs } = useWorkbook();
  const toast = useToast();
  const [f, setF] = useState<AppPrefs>(data.prefs);
  const [gst, setGst] = useState(String(data.prefs.gstRate));
  const [busy, setBusy] = useState(false);
  const gstNum = Number(gst);
  const gstOk = gst.trim() !== "" && Number.isFinite(gstNum) && gstNum >= 0 && gstNum <= 50;
  const next: AppPrefs = { ...data.prefs, defaultWhere: f.defaultWhere, defaultNya: f.defaultNya, stocktakeMonths: f.stocktakeMonths, gstRate: gstOk ? gstNum : f.gstRate };
  const changed = JSON.stringify(next) !== JSON.stringify(data.prefs);
  const [open, toggle] = useFold();
  const p = data.prefs;
  const summary = prefsSummary(p);

  async function save() {
    if (!gstOk) {
      toast({ text: "GST must be a number like 9.", error: true });
      return;
    }
    setBusy(true);
    try {
      await savePrefs(data.file.id, next);
      putPrefs(next);
      toast({ text: "Saved." });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Fold title="Add a purchase starts with" summary={summary} open={open || changed} onToggle={toggle}>
      {activeLocations().length > 1 && (
        <div className="set-row">
          <span>Bottles go to</span>
          <div className="seg set-seg">
            {activeLocations().map((l) => (
              <button key={l} type="button" className={f.defaultWhere === l ? "on" : ""} onClick={() => setF({ ...f, defaultWhere: l })}>{placeName(l)}</button>
            ))}
          </div>
        </div>
      )}
      <label className="set-row switch">
        <span>Not yet arrived ticked</span>
        <input type="checkbox" checked={f.defaultNya} onChange={(e) => setF({ ...f, defaultNya: e.target.checked })} />
      </label>
      <label className="set-row">
        <span>GST rate <span className="muted small">added to "before GST" prices and by the invoice reader</span></span>
        <span className="set-gst">
          <input value={gst} inputMode="decimal" onChange={(e) => setGst(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="GST rate %" />%
        </span>
      </label>

      {p.features.stocktake && <h2 className="set-sub">Stocktake reminder</h2>}
      {p.features.stocktake && <div className="set-row">
        <span>Remind me on the Overview</span>
        <div className="seg set-seg">
          {STOCKTAKE_EVERY.map((m) => (
            <button key={m} type="button" className={f.stocktakeMonths === m ? "on" : ""} onClick={() => setF({ ...f, stocktakeMonths: m })}>
              {m === 0 ? "Off" : `${m} mo`}
            </button>
          ))}
        </div>
      </div>}

      {changed && (
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          <button className="link" disabled={busy} onClick={() => { setF(data.prefs); setGst(String(data.prefs.gstRate)); }}>Undo changes</button>
        </div>
      )}
    </Fold>
  );
}

type PlaceForm = Pick<AppPrefs, "storeName" | "homeName" | "storeOn" | "homeOn" | "currency">;
const placeForm = (p: AppPrefs): PlaceForm => ({ storeName: p.storeName, homeName: p.homeName, storeOn: p.storeOn, homeOn: p.homeOn, currency: p.currency });

const PLACE_ROWS = [
  { loc: "K Cellars", on: "storeOn", name: "storeName", title: "A wine store", hint: "boxes you rent, with a box map" },
  { loc: "Home", on: "homeOn", name: "homeName", title: "At home", hint: "racks, a fridge, a cupboard" },
] as const;

/** Your two places (rename one, or switch it off) and the currency, saved in the workbook. */
function PlacesCard() {
  const { data, putPrefs } = useWorkbook();
  const toast = useToast();
  const p = data.prefs;
  const [f, setF] = useState<PlaceForm>(placeForm(p));
  const [busy, setBusy] = useState(false);
  const [open, toggle] = useFold();
  const changed = JSON.stringify(f) !== JSON.stringify(placeForm(p));
  const at = (l: Location) => data.wines.reduce((s, w) => s + Math.max(0, (l === "Home" ? w.home : w.kc) ?? 0), 0);
  const summary = placesSummary(p);

  async function save() {
    if (!f.storeOn && !f.homeOn) return toast({ text: "Keep at least one place.", error: true });
    for (const r of PLACE_ROWS) {
      if (!f[r.on] && p[r.on] && at(r.loc) > 0) return toast({ text: `${bottles(at(r.loc))} are at ${p[r.name]}. Move them before switching it off.`, error: true });
      if (f[r.on] && !f[r.name].trim()) return toast({ text: "Give each place you use a name.", error: true });
    }
    const next: AppPrefs = {
      ...p,
      ...f,
      storeName: f.storeName.trim() || p.storeName,
      homeName: f.homeName.trim() || p.homeName,
      defaultWhere: !f.storeOn ? "Home" : !f.homeOn ? "K Cellars" : p.defaultWhere,
    };
    setBusy(true);
    try {
      await savePrefs(data.file.id, next);
      putPrefs(next);
      toast({ text: "Saved." });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Fold title="Places and currency" summary={summary} open={open || changed} onToggle={toggle}>
      {PLACE_ROWS.map((r) => (
        <div key={r.loc} className="set-place">
          <label className="set-row switch">
            <span>{r.title} <span className="muted small">{r.hint}</span></span>
            <input type="checkbox" checked={f[r.on]} onChange={(e) => setF({ ...f, [r.on]: e.target.checked })} />
          </label>
          {f[r.on] && (
            <label className="set-row">
              <span>Called</span>
              <input className="set-name" value={f[r.name]} maxLength={30} onChange={(e) => setF({ ...f, [r.name]: e.target.value })} aria-label={`${r.title}: name`} />
            </label>
          )}
        </div>
      ))}
      <label className="set-row">
        <span>Prices in</span>
        <select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-label="Currency">
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          {!(CURRENCIES as readonly string[]).includes(f.currency) && <option value={f.currency}>{f.currency}</option>}
        </select>
      </label>
      {changed && (
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          <button className="link" disabled={busy} onClick={() => setF(placeForm(p))}>Undo changes</button>
        </div>
      )}
    </Fold>
  );
}

const FEATURE_HINTS: Record<keyof Features, string> = {
  groupBuys: "split a purchase with friends",
  selling: "sell bottles, keep sale lists",
  reserving: "hold bottles for a tasting, with a pull list",
  blind: "taste without knowing the wine, then reveal it",
  stocktake: "count your bottles box by box",
};

/** The extras: each switch saves straight away and shows or hides that part of the app. */
function FeaturesCard() {
  const { data, putPrefs } = useWorkbook();
  const toast = useToast();
  const [open, toggle] = useFold();
  const [busy, setBusy] = useState(false);
  const ft = data.prefs.features;
  const keys = Object.keys(FEATURE_LABELS) as (keyof Features)[];
  const on = keys.filter((k) => ft[k]);
  const summary = on.length === keys.length ? "All on" : on.length ? on.map((k) => FEATURE_LABELS[k]).join(", ") : "Just the basics";

  async function flip(k: keyof Features, v: boolean) {
    const next: AppPrefs = { ...data.prefs, features: { ...ft, [k]: v } };
    setBusy(true);
    try {
      await savePrefs(data.file.id, next);
      putPrefs(next);
      toast({ text: `${FEATURE_LABELS[k]} ${v ? "on" : "off"}.` });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Fold title="Features" summary={summary} open={open} onToggle={toggle}>
      {keys.map((k) => (
        <label key={k} className="set-row switch">
          <span>{FEATURE_LABELS[k]} <span className="muted small">{FEATURE_HINTS[k]}</span></span>
          <input type="checkbox" checked={ft[k]} disabled={busy} onChange={(e) => void flip(k, e.target.checked)} />
        </label>
      ))}
    </Fold>
  );
}

/** The people in your Group Buys (not you), by name, with their bottles and orders. */
function useFriends() {
  const { data } = useWorkbook();
  return useMemo(() => {
    const m = new Map<string, { key: string; name: string; bottles: number; orders: Set<string> }>();
    for (const r of data.groupBuys) {
      if (!r.person || isMe(r.person)) continue;
      const k = personKey(r.person);
      const f = m.get(k) ?? { key: k, name: r.person, bottles: 0, orders: new Set<string>() };
      f.bottles += r.bottles;
      f.orders.add(r.groupId);
      m.set(k, f);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data.groupBuys]);
}

/** Friends in your Group Buys: rename one, or merge two that are the same person. */
function FriendsCard() {
  const { data, putGroupBuys } = useWorkbook();
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const friends = useFriends();
  const [open, toggle] = useFold();

  async function save(oldKey: string) {
    const target = name.trim();
    if (!target || isMe(target)) {
      toast({ text: "Enter a name.", error: true });
      return;
    }
    const into = friends.find((f) => f.key === personKey(target) && f.key !== oldKey);
    const from = friends.find((f) => f.key === oldKey);
    if (into && !confirm(`${from?.name} and ${into.name} will become one person, “${into.name}”. Merge them?`)) return;
    const newName = into ? into.name : target;
    setBusy(true);
    try {
      const set = data.groupBuys.filter((r) => personKey(r.person) === oldKey).map((r) => ({ rowId: r.rowId, cells: { Person: newName } }));
      putGroupBuys(await changeGroupBuy(data.file.id, { set }));
      toast({ text: into ? `Merged into ${newName}.` : `Renamed to ${newName}.` });
      setEditing(null);
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Fold title="Friends" summary={friendsSummary(friends.length)} open={open || editing !== null} onToggle={toggle}>
      {friends.length === 0 ? (
        <p className="muted small">None yet.</p>
      ) : (
        <>
          <ul className="set-friends">
            {friends.map((f) => (
              <li key={f.key}>
                {editing === f.key ? (
                  <span className="split-new">
                    <input value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save(f.key)} aria-label={`New name for ${f.name}`} />
                    <button className="primary small" disabled={busy} onClick={() => void save(f.key)}>{busy ? "Saving…" : "Save"}</button>
                    <button className="link" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                  </span>
                ) : (
                  <>
                    <span>
                      <strong>{f.name}</strong>{" "}
                      <span className="muted small">{f.bottles} btl · {f.orders.size} order{f.orders.size === 1 ? "" : "s"}</span>
                    </span>
                    <button className="link small" onClick={() => { setEditing(f.key); setName(f.name); }}><Icon name="edit" /> Rename</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Fold>
  );
}

/** Who's signed in, which workbook, when it last synced; refresh, start afresh, install, sign out. */
function AccountCard() {
  const { data, refresh, changeFile } = useWorkbook();
  const { syncedAt, syncing } = useSyncInfo();
  const account = msal.getActiveAccount();
  const isTest = /test/i.test(data.file.name);
  const [open, toggle] = useFold();
  const summary = accountSummary(data.file.name, syncedAt, syncing);
  return (
    <Fold title="Account" summary={summary} open={open} onToggle={toggle} className="set-account">
      <div className="set-row">
        <span>Signed in as</span>
        <strong>{account?.name ?? account?.username ?? "–"}</strong>
      </div>
      <div className="set-row">
        <span>Workbook</span>
        <span className="set-file">
          {data.file.name} {isTest && <span className="badge">TEST</span>}
        </span>
      </div>
      <div className="set-row">
        <span>Last read from OneDrive</span>
        <span className="muted small">{syncing ? "Reading now…" : syncedAt ? when(syncedAt) : "Showing this device's saved copy"}</span>
      </div>
      <BackupRow />
      <div className="set-row">
        <span>App version</span>
        <span className="muted small">{BUILD}</span>
      </div>
      <InstallRow />
      <ReaderOff plain />
      <div className="actions">
        <button disabled={syncing} onClick={() => void refresh()}>⟳ Refresh now</button>
        <button
          onClick={async () => {
            if (!confirm("Forget the copy saved on this device and read everything again from OneDrive?")) return;
            await clearSnapshots();
            location.reload();
          }}
        >
          Start afresh
        </button>
      </div>
      <p className="muted small set-note">
        Start afresh clears the copy this device keeps for offline use, then reloads it from OneDrive. Your workbook isn't changed.
      </p>
      <div className="actions set-account-end">
        <button className="link small" onClick={() => { if (confirm(`Use a different workbook than ${data.file.name}?`)) changeFile(); }}>Use a different workbook</button>
        <button className="danger" onClick={() => void signOut()}>Sign out</button>
      </div>
      {config.usingTestFile && <p className="muted small">Development mode: this copy of the app uses the TEST workbook.</p>}
    </Fold>
  );
}

/** Text size for this device: applies straight away, no Save needed. */
function TextSizeCard() {
  const [size, setSize] = useState<TextSizeKey>(getTextSize());
  const [open, toggle] = useFold();
  return (
    <Fold title="Text size" summary={textSizeLabel(size)} open={open} onToggle={toggle}>
      <div className="text-sizes" role="radiogroup" aria-label="Text size">
        {TEXT_SIZES.map((s) => (
          <button
            key={s.key}
            type="button"
            role="radio"
            aria-checked={size === s.key}
            className={size === s.key ? "on" : ""}
            onClick={() => {
              setTextSize(s.key);
              setSize(s.key);
            }}
          >
            <span className="ts-a" style={{ fontSize: `${(s.pct / 100) * 1.15}rem` }}>A</span>
            <span className="ts-l">{s.label}</span>
          </button>
        ))}
      </div>
    </Fold>
  );
}

/**
 * The K Cellars grid, to paint your boxes' colours: pick a colour, then tap boxes, or a
 * column letter for the whole stack; tapping again clears. Loose boxes are brown unless
 * painted. This is the only place colours change; the rest of the app just shows them.
 */
function PaintBoxes({ f, cols, onChange }: { f: Layout; cols: string[]; onChange: (colours: Record<string, BoxColour>) => void }) {
  const [brush, setBrush] = useState<BoxColour>("black");
  const rows = drawnRows(f);
  const paint = (spots: string[]) => {
    const next = { ...f.colours };
    // A whole column clears only when every box in it is already this colour.
    const clear = spots.every((x) => boxColour(f, x) === brush);
    for (const x of spots) {
      if (clear) delete next[x];
      else next[x] = brush;
    }
    onChange(next);
  };
  const cell = (spot: string) => {
    const c = boxColour(f, spot);
    return (
      <button key={spot} type="button" className={`spot-cell paint-cell${c ? ` bx-${c}` : ""}`} onClick={() => paint([spot])} aria-label={`${spot}${c ? `, ${colourLabel(c)}` : ""}`}>
        <span>{spot}</span>
      </button>
    );
  };
  if (!hasGrid(f) && !looseSpots(f).length) return null;
  return (
    <div className="paint">
      <div className="set-row paint-head">
        <span>Box colours</span>
      </div>
      <div className="paint-sw" role="radiogroup" aria-label="Colour to paint">
        {BOX_COLOURS.map((c) => (
          <button key={c.key} type="button" role="radio" aria-checked={brush === c.key} className={`chip-btn${brush === c.key ? " on" : ""}`} onClick={() => setBrush(c.key)}>
            <i className={`paint-dot bx-${c.key}`} aria-hidden="true" /> {c.label}
          </button>
        ))}
      </div>
      {hasGrid(f) && (
        <div className="spot-grid preview" style={{ gridTemplateColumns: `28px repeat(${cols.length}, minmax(0, 1fr))` }}>
          <span />
          {cols.map((c) => (
            <button key={c} type="button" className="spot-head paint-col" aria-label={`Paint column ${c}`} onClick={() => paint(rows.map((r) => `${c}${r}`))}>{c}</button>
          ))}
          {f.kcOverflow && (
            <>
              <span className="spot-head">top</span>
              {cols.map((c) => <span key={c} className="spot-cell top"><span>{topSpot(c)}</span></span>)}
            </>
          )}
          {rows.map((r) => (
            <Fragment key={r}>
              <span className="spot-head">{r}</span>
              {cols.map((c) => cell(`${c}${r}`))}
            </Fragment>
          ))}
        </div>
      )}
      {looseSpots(f).length > 0 && (
        <div className="chips preview-chips">
          {looseSpots(f).map((x) => (
            <button key={x} type="button" className={`chip paint-loose bx-${boxColour(f, x)}`} onClick={() => paint([x])}>{spotName(x)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Boxes or racks with a size of their own (set on their page, or learned from Full), each a link to change it. */
function OwnSizes({ f, loc }: { f: Layout; loc: "K Cellars" | "Home" }) {
  const own = Object.entries(f.sizes ?? {})
    .filter(([s]) => (loc === "Home" ? /^Rack \d+$/.test(s) : !/^Rack \d+$/.test(s)))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  if (!own.length) return null;
  return (
    <div className="set-row">
      <span>Own sizes</span>
      <span className="chips">
        {own.map(([s, n]) => (
          <a key={s} className="chip-btn" href={href(`storage/${loc === "Home" ? "home" : "kc"}/${encodeURIComponent(s)}`)}>{s} · {n}</a>
        ))}
      </span>
    </div>
  );
}

function Num({ label, hint, value, max, onChange }: { label: string; hint?: string; value: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="set-row">
      <span>
        {label} {hint && <span className="muted small">{hint}</span>}
      </span>
      <div className="st-step">
        <button type="button" disabled={value <= 0} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label.toLowerCase()}`}>−</button>
        <b>{value}</b>
        <button type="button" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label.toLowerCase()}`}>+</button>
      </div>
    </div>
  );
}
