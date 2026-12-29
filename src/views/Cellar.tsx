import { Icon } from "../icons";
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { config } from "../config";
import { formatPrice, shortName, type Wine } from "../data";
import { activeLocations, placeName, type Location } from "../locations";
import { ProducerLogo } from "../logos";
import { forgetScroll, go, href } from "../router";
import { useWorkbook } from "../store";
import { useStocktake } from "../stocktake";
import { bottles, FilterChip, FilterHeader, metaLine, Modal, restoreListPosition, typeColour, typeName, useLongPress } from "../ui";
import { sellable } from "./SellForm";
import { MoveSheet } from "./SpotPicker";
import { ForSaleSheet } from "./SaleLists";
import { vintageBucket, vintageBuckets } from "../overview";
import { spendOn } from "../spend";
import { comingOf, isSetUp, onOrder, ownedOf, placementOf, sourcesOf, type Layout, type Source } from "../spots";
import { useHeld } from "./Tastings";
import { freeOf, reservedOf } from "../reservemodel";

type StatusFilter = "current" | "cellar" | "nya" | "finished" | "everything";
type SortKey = "producer" | "region" | "vintage" | "price" | "qty";

interface Filters {
  q: string;
  status: StatusFilter;
  type: string;
  country: string;
  region: string;
  /** A vintage bucket from the Overview ("2015–19", "NV", …). */
  vintage: string;
  source: string;
  /** A price band per bottle ("50-100", "500-"), "none" for wines with no price, or a range you set ("r:80-150"). */
  price: string;
  /** A location, bottles there not yet in a box or rack ("unplaced" = anywhere), or reserved / free bottles. */
  loc: "all" | Location | "unplaced" | `unplaced:${Location}` | "reserved" | "free";
  sort: SortKey;
}

const DEFAULTS: Filters = {
  q: "", status: "current", type: "", country: "", region: "", vintage: "", source: "", price: "", loc: "all", sort: "producer",
};

/** Price bands grow with currencies whose numbers run bigger, so the bands mean much the same everywhere. */
const PRICE_SCALE: Record<string, number> = { JPY: 100, CNY: 5, HKD: 5, MYR: 3 };

function priceBands(currency: string): { v: string; label: string }[] {
  const k = PRICE_SCALE[currency] ?? 1;
  const s = [50, 100, 200, 500].map((x) => x * k);
  const p = (n: number) => formatPrice(n, currency);
  return [
    { v: `0-${s[0]}`, label: `Under ${p(s[0])}` },
    ...s.slice(0, -1).map((lo, i) => ({ v: `${lo}-${s[i + 1]}`, label: `${p(lo)}–${p(s[i + 1])}` })),
    { v: `${s[s.length - 1]}-`, label: `${p(s[s.length - 1])} and up` },
    { v: "none", label: "No price" },
  ];
}

/** Round stops for the price slider, closer together where most wines sit. The last one means "and up". */
const RANGE_STOPS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 250, 300, 350, 400, 500, 600, 700, 800, 1000];
const RANGE_TICKS = [0, 50, 100, 200, 1000];

/** A range you set yourself, "r:80-150", both ends included; either end may be left open. */
function parseRange(v: string): { lo: number | null; hi: number | null } | null {
  if (!v.startsWith("r:")) return null;
  const [a = "", b = ""] = v.slice(2).split("-");
  return { lo: a === "" ? null : Number(a), hi: b === "" ? null : Number(b) };
}
const rangeValue = (lo: number | null, hi: number | null) => `r:${lo ?? ""}-${hi ?? ""}`;
const EMPTY_RANGE = "r:-";

function rangeLabel(lo: number | null, hi: number | null, currency: string): string {
  const p = (n: number) => formatPrice(n, currency);
  if (lo !== null && hi !== null) return `${p(lo)}–${p(hi)}`;
  if (lo !== null) return `${p(lo)} and up`;
  if (hi !== null) return `Up to ${p(hi)}`;
  return "Any price";
}

/** Starting a range from a band keeps that band's prices. */
function rangeFrom(price: string): string {
  const m = /^(\d+)-(\d*)$/.exec(price);
  if (!m) return EMPTY_RANGE;
  return rangeValue(m[1] === "0" ? null : Number(m[1]), m[2] === "" ? null : Number(m[2]));
}

/** "S$", "€", "CHF": the currency's sign, for the boxes. */
const currencySign = (currency: string) => formatPrice(0, currency).replace(/[\d.,\s]/g, "");

const typedPrice = (t: string): number | null => {
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
};

/** The range row: two boxes to type exact prices, and a two-handle slider for a rough range. */
function PriceRange({ lo, hi, currency, onChange }: {
  lo: number | null; hi: number | null; currency: string; onChange: (lo: number | null, hi: number | null) => void;
}) {
  const stops = useMemo(() => RANGE_STOPS.map((x) => x * (PRICE_SCALE[currency] ?? 1)), [currency]);
  const last = stops.length - 1;
  // Where a price sits on the slider, between its stops.
  const at = (v: number | null, open: number) => {
    if (v === null) return open;
    if (v >= stops[last]) return last;
    let i = 0;
    while (stops[i + 1] <= v) i++;
    return i + (v - stops[i]) / (stops[i + 1] - stops[i]);
  };
  const a = at(lo, 0);
  const b = at(hi, last);
  // What's typed, kept as text so "52." or an empty box doesn't jump about.
  const [loText, setLoText] = useState(lo === null ? "" : String(lo));
  const [hiText, setHiText] = useState(hi === null ? "" : String(hi));
  useEffect(() => { if (typedPrice(loText) !== lo) setLoText(lo === null ? "" : String(lo)); }, [lo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (typedPrice(hiText) !== hi) setHiText(hi === null ? "" : String(hi)); }, [hi]); // eslint-disable-line react-hooks/exhaustive-deps
  const sign = currencySign(currency);
  const clean = (t: string) => t.replace(/[^\d.]/g, "");
  return (
    <div className="price-range">
      <div className="prange-boxes">
        <label className="prange-box">
          <span>{sign}</span>
          <input inputMode="decimal" placeholder="Any" aria-label="Lowest price" value={loText}
            onChange={(e) => { const t = clean(e.target.value); setLoText(t); onChange(typedPrice(t), hi); }} />
        </label>
        <span className="muted">to</span>
        <label className="prange-box">
          <span>{sign}</span>
          <input inputMode="decimal" placeholder="Any" aria-label="Highest price" value={hiText}
            onChange={(e) => { const t = clean(e.target.value); setHiText(t); onChange(lo, typedPrice(t)); }} />
        </label>
      </div>
      <div className="prange-slider" style={{ "--a": Math.min(a, b) / last, "--b": b / last } as CSSProperties}>
        <div className="prange-track"><div className="prange-sel" /></div>
        {/* When the handles meet, the one that can still move is on top. */}
        <input type="range" className={a > last / 2 ? "top" : undefined} min={0} max={last} step="any" value={a} aria-label="Lowest price"
          onChange={(e) => { const i = Math.min(Math.round(Number(e.target.value)), Math.floor(b)); onChange(i === 0 ? null : stops[i], hi); }} />
        <input type="range" min={0} max={last} step="any" value={b} aria-label="Highest price"
          onChange={(e) => { const i = Math.max(Math.round(Number(e.target.value)), Math.ceil(a)); onChange(lo, i === last ? null : stops[i]); }} />
      </div>
      <div className="prange-ticks" aria-hidden="true">
        {RANGE_TICKS.map((t) => {
          const i = RANGE_STOPS.indexOf(t);
          return <span key={t} style={{ left: `${(i / last) * 100}%` }}>{formatPrice(stops[i], currency)}{i === last ? "+" : ""}</span>;
        })}
      </div>
    </div>
  );
}

function inPriceBand(price: number | null, band: string): boolean {
  if (!band) return true;
  if (band === "none") return price === null;
  const r = parseRange(band);
  if (r) {
    if (r.lo === null && r.hi === null) return true;
    return price !== null && (r.lo === null || price >= r.lo) && (r.hi === null || price <= r.hi);
  }
  const [lo, hi] = band.split("-").map((x) => (x === "" ? Infinity : Number(x)));
  return price !== null && price >= lo && price < hi;
}

// Kept outside the component so filters survive visiting a wine and coming back.
let saved: Filters = DEFAULTS;
/** A wine card's contents. Memoised: typing, filtering and picking redraw only cards that changed. */
const CardBody = memo(function CardBody({ w, layout, unplaced, reserved }: { w: Wine; layout: Layout; unplaced: number | null; reserved: number; cardKey: string }) {
  return (
    <>
      <ProducerLogo producer={w.producer} type={w.type} />
      <div className="wc-body">
        <div className="wc-top">
          <span className="wc-producer">{w.producer}</span>
          <span className="wc-vintage">{w.vintage}</span>
        </div>
        <div className="wc-name">{shortName(w)}</div>
        <div className="wc-meta">{metaLine([typeName(w.type), w.location, w.region])}</div>
        <div className="wc-bottom">
          <span className={ownedOf(w) > 0 ? "wc-qty" : "wc-qty muted"}>{locationLine(w, layout)}</span>
          <span className="wc-price">{formatPrice(w.price, config.currency)}</span>
        </div>
        {w.status === "NYA" && <span className="badge">Not yet arrived</span>}
        {w.status !== "NYA" && w.qty > 0 && w.coming > 0 && <span className="badge">{w.coming} on the way</span>}
        {unplaced !== null && <span className="badge">{unplaced} not placed</span>}
        {reserved > 0 && <span className="badge badge-held"><Icon name="lock" /> {reserved} reserved</span>}
      </div>
    </>
  );
});

const HOLD_TIP = "wine-cellar.tip.hold";

/** Once: how to pick several wines (the gesture can't be seen). */
function HoldTip({ selling }: { selling: boolean }) {
  const [shown, setShown] = useState(() => !localStorage.getItem(HOLD_TIP));
  if (!shown) return null;
  return (
    <p className="tip">
      <span>Tip: press and hold a wine to pick several, then {selling ? "open, move or sell" : "open or move"} them together.</span>
      <button type="button" className="link" aria-label="Got it" onClick={() => { localStorage.setItem(HOLD_TIP, "1"); setShown(false); }}>✕</button>
    </p>
  );
}

/** The wine you last opened, highlighted when you come back to the list. */
let lastOpened: string | null = null;

/**
 * Cards are drawn a screenful or two at a time as you scroll, not all 600 at once:
 * typing in the search and changing filters stay quick on a phone. How many were
 * drawn is kept, so coming back from a wine lands in the same place.
 */
const FIRST_CARDS = 60;
const MORE_CARDS = 120;
let savedCards = FIRST_CARDS;

/** Opens the Cellar with these filters (used by the Overview page's bars). */
export function showInCellar(p: Partial<Filters>) {
  saved = { ...DEFAULTS, ...p };
  lastOpened = null;
  savedCards = FIRST_CARDS;
  forgetScroll("cellar");
  go("cellar");
}

const uniq = (xs: (string | null)[]) =>
  [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));

function matchesStatus(w: Wine, s: StatusFilter): boolean {
  const nya = w.status === "NYA";
  switch (s) {
    case "current":
      // Everything except finished wines (Qty 0); not-yet-arrived wines stay visible.
      return nya || ownedOf(w) > 0;
    case "cellar":
      return w.qty > 0 && !nya;
    case "nya":
      return nya || w.coming > 0;
    case "finished":
      return ownedOf(w) <= 0 && !nya;
    default:
      return true;
  }
}

const vintageNum = (w: Wine) => (typeof w.vintage === "number" ? w.vintage : -1);
const text = (s: string | null) => (s ?? "").toLocaleLowerCase();

const SORTS: Record<SortKey, (a: Wine, b: Wine) => number> = {
  producer: (a, b) => text(a.producer).localeCompare(text(b.producer)) || text(a.name).localeCompare(text(b.name)) || vintageNum(a) - vintageNum(b),
  region: (a, b) =>
    text(a.country).localeCompare(text(b.country)) ||
    text(a.region).localeCompare(text(b.region)) ||
    text(a.location).localeCompare(text(b.location)) ||
    text(a.producer).localeCompare(text(b.producer)),
  vintage: (a, b) => vintageNum(b) - vintageNum(a) || text(a.producer).localeCompare(text(b.producer)),
  price: (a, b) => (b.price ?? -1) - (a.price ?? -1),
  qty: (a, b) => b.qty - a.qty || text(a.producer).localeCompare(text(b.producer)),
};

/**
 * How many, and where: "1 bottle · Home · Rack 2". In more than one box, just the boxes:
 * "3 bottles · B9 ×2 · Rack 7 ×1".
 */
export function locationLine(w: Wine, l: Layout): string {
  if (w.kc === null || w.home === null) return bottles(w.qty);
  if (w.qty === 0) return w.coming > 0 ? `${bottles(w.coming)} on the way` : "Finished";
  const at = ([["K Cellars", w.kc], ["Home", w.home]] as const).filter(([, n]) => n > 0);
  if (at.length === 0) return bottles(w.qty);
  const from = onOrder(w) ? [] : sourcesOf(w);
  if (from.length === 1) {
    const [{ loc, spot }] = from;
    return `${bottles(w.qty)} · ${placeName(loc)}${spot ? ` · ${spot}` : isSetUp(l, loc) ? " · not placed" : ""}`;
  }
  if (from.some((s) => s.spot)) {
    // Those in no box go by their place, unless the wine is in a box there too.
    const name = (s: Source) => s.spot ?? (from.some((o) => o.spot && o.loc === s.loc) ? "not placed" : placeName(s.loc));
    return `${bottles(w.qty)} · ${from.map((s) => `${name(s)} ×${s.n}`).join(" · ")}`;
  }
  // On the way, or in no boxes: "3 bottles · K Cellars", "3 bottles · K Cellars 1 · Home 2".
  if (at.length === 1) return `${bottles(w.qty)} · ${placeName(at[0][0])}`;
  return `${bottles(w.qty)} · ${at.map(([l, n]) => `${placeName(l)} ${n}`).join(" · ")}`;
}

export default function Cellar() {
  const { data } = useWorkbook();
  const held = useHeld();
  const stocktake = useStocktake();
  const [f, setF] = useState<Filters>(saved);
  const update = (p: Partial<Filters>) => setF((prev) => (saved = { ...prev, ...p }));

  // Coming back from a wine: return to the same spot and highlight that wine.
  useLayoutEffect(() => {
    restoreListPosition("cellar", lastOpened ? `[data-wine="${CSS.escape(lastOpened)}"]` : null);
  }, []);

  const typeOrder = data.lists["List_Type"] ?? [];
  const types = uniq(data.wines.map((w) => w.type)).sort(
    (a, b) => (typeOrder.indexOf(a) + 1 || 99) - (typeOrder.indexOf(b) + 1 || 99),
  );
  const countries = uniq(data.wines.map((w) => w.country));
  /** Locations that have boxes or racks set up (only there can a bottle be "not placed"). */
  const laidOut = activeLocations().filter((l) => isSetUp(data.layout, l));
  /** Bottles of this wine in no box or rack, at the filter's location (or any). */
  const unplacedIn = (w: Wine) =>
    (f.loc.startsWith("unplaced:") ? [f.loc.slice(9) as Location] : laidOut).reduce((n, l) => n + (laidOut.includes(l) ? placementOf(w, l).unplaced : 0), 0);
  const regions = uniq(data.wines.filter((w) => !f.country || w.country === f.country).map((w) => w.region));
  const sources = useMemo(() => uniq(data.wines.map((w) => w.source)), [data.wines]);
  const vintages = useMemo(() => vintageBuckets(data.wines), [data.wines]);

  // Every filter except status, so "spent" includes finished wines too.
  const q = useDeferredValue(f.q);
  // Deferred too, so dragging the price slider stays smooth.
  const price = useDeferredValue(f.price);
  const matching = useMemo(() => {
    const tokens = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return data.wines
      .filter((w) => !f.type || w.type === f.type)
      .filter((w) => !f.vintage || vintageBucket(w.vintage) === f.vintage)
      .filter((w) => !f.source || w.source === f.source)
      .filter((w) => inPriceBand(w.price, price))
      .filter((w) => !f.country || w.country === f.country)
      .filter((w) => !f.region || w.region === f.region)
      .filter((w) => {
        // Reserved for a tasting; free to drink: here (not still on order) and not all reserved.
        if (f.loc === "reserved") return reservedOf(w, held.get(w.wineId ?? "")) > 0;
        if (f.loc === "free") return w.status !== "NYA" && freeOf(w, held.get(w.wineId ?? "")) > 0;
        if (f.loc === "all" || w.kc === null || w.home === null) return true;
        // Not placed yet: bottles that are here (not still on order) but in no box or rack.
        if (f.loc.startsWith("unplaced")) return w.status !== "NYA" && unplacedIn(w) > 0;
        return (f.loc === "Home" ? w.home : w.kc) > 0;
      })
      .filter((w) => {
        if (tokens.length === 0) return true;
        const hay = [w.wineId, w.producer, w.name, w.vintage, w.region, w.location, w.country, w.varietal, w.source, w.type]
          .join(" ")
          .toLocaleLowerCase();
        return tokens.every((t) => hay.includes(t));
      });
    // The search is read through q (deferred), not f.q.
  }, [data.wines, f.type, f.vintage, f.source, price, f.country, f.region, f.loc, q, held]);
  const list = useMemo(() => matching.filter((w) => matchesStatus(w, f.status)).sort(SORTS[f.sort]), [matching, f.status, f.sort]);

  // How many cards are drawn: back to the first screenful when the search or filters change.
  const listKey = JSON.stringify({ ...f, q });
  const [drawn, setDrawn] = useState(() => {
    const at = lastOpened ? list.findIndex((w) => w.wineId === lastOpened) : -1;
    return { key: listKey, n: Math.max(savedCards, at + 20) };
  });
  const cards = drawn.key === listKey ? drawn.n : FIRST_CARDS;
  useEffect(() => {
    savedCards = cards;
  }, [cards]);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver((seen) => {
      if (seen.some((s) => s.isIntersecting)) setDrawn({ key: listKey, n: cards + MORE_CARDS });
    }, { rootMargin: "1500px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [listKey, cards, list.length]);
  /** What a card's text depends on besides its wine. */
  const cardKey = `${placeName("K Cellars")}|${placeName("Home")}|${config.currency}`;
  const spent = useMemo(
    () => (f.source ? spendOn(matching, data.history, data.sales) : null),
    [f.source, matching, data.history, data.sales],
  );

  const totalBottles = list.reduce((s, w) => {
    if (f.loc === "reserved") return s + reservedOf(w, held.get(w.wineId ?? ""));
    if (f.loc === "free") return s + freeOf(w, held.get(w.wineId ?? ""));
    if (f.loc.startsWith("unplaced")) return s + unplacedIn(w);
    if (f.loc !== "all" && w.kc !== null && w.home !== null) return s + (f.loc === "Home" ? w.home : w.kc);
    return s + (f.status === "nya" ? comingOf(w) : f.status === "cellar" ? w.qty : ownedOf(w));
  }, 0);
  const filtered = JSON.stringify({ ...f, sort: "" }) !== JSON.stringify({ ...DEFAULTS, sort: "" });
  const range = parseRange(f.price);
  // An empty range row isn't a filter yet.
  const priceOn = f.price !== "" && f.price !== EMPTY_RANGE;
  const activeFilters = (["status", "loc", "type", "country", "region", "vintage", "source"] as const).filter((k) => f[k] !== DEFAULTS[k]).length + (priceOn ? 1 : 0);

  // Press and hold a wine to pick several to sell; unticking the last one ends it.
  const hold = useLongPress();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [moving, setMoving] = useState<Wine[] | null>(null);
  /** Wines picked to put on a sale list. */
  const [listing, setListing] = useState<string[] | null>(null);
  /** Not-yet-arrived wines picked to mark as arrived together. */
  /** The floating ＋ on phones: its list is open. */
  const [fab, setFab] = useState(false);
  // The back-to-top button moves aside for the floating ＋.
  useEffect(() => {
    document.body.classList.add("has-fab");
    return () => document.body.classList.remove("has-fab");
  }, []);
  /** Wines on their way (Not yet arrived): the 📦 Arrivals button shows while there are any. */
  const onTheWay = useMemo(() => data.wines.filter((w) => w.wineId && comingOf(w) > 0).length, [data.wines]);
  const toggle = (id: string) =>
    setPicked((p) => {
      const s = new Set(p);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s.size ? s : null;
    });
  const pickedWines = picked ? data.wines.filter((w) => picked.has(w.wineId ?? "")) : [];
  const pickedBottles = pickedWines.reduce((s, w) => s + w.qty, 0);
  // "✓ Arrived" only when every picked wine is not yet arrived (it takes Move's place: those bottles aren't here to move).
  const allNya = pickedWines.length > 0 && pickedWines.every((w) => (w.status ?? "").toUpperCase() === "NYA");

  return (
    <>
      {!data.hasLocations && (
        <div className="notice">
          The Inventory table is missing its <strong>Qty K Cellars</strong> / <strong>Qty Home</strong> columns, so
          bottles can't be tracked by location.
        </div>
      )}

      {data.hasLocations && data.qtyIssues.length > 0 && (
        <div className="notice">
          {data.qtyIssues.length} wine{data.qtyIssues.length === 1 ? "" : "s"} {data.qtyIssues.length === 1 ? "has" : "have"} bottle
          counts that need repairing in the spreadsheet. <a href={href("diagnostics")}>Review and repair</a>
        </div>
      )}

      {stocktake && data.prefs.features.stocktake && (
        <a className="notice st-banner" href={href("stocktake")}>
          Stocktake in progress · {Object.keys(stocktake.counts).length} counted <span>Continue →</span>
        </a>
      )}

      <FilterHeader
        id="cellar"
        watch={JSON.stringify(f)}
        q={f.q}
        onQ={(q) => update({ q })}
        placeholder="Search…"
        active={activeFilters}
        onClear={filtered ? () => update({ ...DEFAULTS, sort: f.sort }) : undefined}
        summary={
          <>
            <strong>{list.length.toLocaleString()}</strong> wine{list.length === 1 ? "" : "s"}
            <br />
            <strong>{totalBottles.toLocaleString()}</strong> btl
          </>
        }
        tool={laidOut.length > 0 && (
          <button type="button" className="fhead-toggle" onClick={() => go("storage")} aria-label="Boxes and racks" title="Boxes and racks"><Icon name="grid" /></button>
        )}
        actions={
          // On phones these move into the floating ＋ (below).
          <span className="cellar-acts">
            {onTheWay > 0 && (
              <button className="icon-btn add-btn" onClick={() => go("arrivals")} aria-label={`Arrivals: ${onTheWay} wine${onTheWay === 1 ? "" : "s"} on the way`} title="Arrivals"><Icon name="box" /> {onTheWay}</button>
            )}
            <button className="icon-btn" onClick={() => go("open")} aria-label="Open bottles" title="Open bottles"><Icon name="glass" /></button>
            {data.prefs.features.selling && <button className="icon-btn" onClick={() => go("sell")} aria-label="Sell" title="Sell"><Icon name="coin" /></button>}
            <button className="primary icon-btn add-btn" onClick={() => go("purchase")} aria-label="Add a purchase" title="Add a purchase">＋ Add</button>
          </span>
        }
      >
          <FilterChip on={f.status !== "current"}>
          <select value={f.status} onChange={(e) => update({ status: e.target.value as StatusFilter })} aria-label="Status">
            <option value="current">Current wines</option>
            <option value="cellar">In cellar</option>
            <option value="nya">Not yet arrived</option>
            <option value="finished">Finished</option>
            <option value="everything">Everything</option>
          </select>
          </FilterChip>
          {data.hasLocations && (
            <FilterChip label="Place" on={f.loc !== "all"}>
            <select value={f.loc} onChange={(e) => update({ loc: e.target.value as Filters["loc"] })} aria-label="Location">
              <option value="all">Any location</option>
              {activeLocations().length > 1 && activeLocations().map((l) => (
                <option key={l} value={l}>{placeName(l)}</option>
              ))}
              {laidOut.length > 0 && <option value="unplaced">Not placed yet</option>}
              {laidOut.length > 1 && laidOut.map((l) => <option key={l} value={`unplaced:${l}`}>{placeName(l)} · not placed yet</option>)}
              {(held.size > 0 || f.loc === "reserved" || f.loc === "free") && (
                <>
                  <option value="reserved">Reserved</option>
                  <option value="free">Free to drink</option>
                </>
              )}
            </select>
            </FilterChip>
          )}
          <FilterChip label="Type" on={!!f.type}>
            <select value={f.type} onChange={(e) => update({ type: e.target.value })} aria-label="Type">
              <option value="">All types</option>
              {types.map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
            </select>
          </FilterChip>
          <FilterChip label="Country" on={!!f.country}>
            <select value={f.country} onChange={(e) => update({ country: e.target.value, region: "" })} aria-label="Country">
              <option value="">All countries</option>
              {countries.map((c) => <option key={c}>{c}</option>)}
            </select>
          </FilterChip>
          <FilterChip label="Region" on={!!f.region}>
            <select value={f.region} onChange={(e) => update({ region: e.target.value })} aria-label="Region">
              <option value="">All regions</option>
              {regions.map((r) => <option key={r}>{r}</option>)}
            </select>
          </FilterChip>
          <FilterChip label="Vintage" on={!!f.vintage}>
            <select value={f.vintage} onChange={(e) => update({ vintage: e.target.value })} aria-label="Vintage">
              <option value="">All vintages</option>
              {vintages.map((v) => <option key={v}>{v}</option>)}
            </select>
          </FilterChip>
          <FilterChip label="Source" on={!!f.source}>
            <select value={f.source} onChange={(e) => update({ source: e.target.value })} aria-label="Source">
              <option value="">All sources</option>
              {sources.map((s) => <option key={s}>{s}</option>)}
            </select>
          </FilterChip>
          <FilterChip label="Price" on={priceOn}>
            <select value={f.price} onChange={(e) => update({ price: e.target.value === "r:" ? rangeFrom(f.price) : e.target.value })} aria-label="Price">
              <option value="">Any price</option>
              {priceBands(config.currency).map((b) => <option key={b.v} value={b.v}>{b.label}</option>)}
              {range
                ? <option value={f.price}>{rangeLabel(range.lo, range.hi, config.currency)}</option>
                : <option value="r:">Set a range…</option>}
            </select>
          </FilterChip>
          <FilterChip>
            <select value={f.sort} onChange={(e) => update({ sort: e.target.value as SortKey })} aria-label="Sort">
              <option value="producer">Sort: Producer</option>
              <option value="region">Sort: Region</option>
              <option value="vintage">Sort: Vintage, newest</option>
              <option value="price">Sort: Price, highest</option>
              <option value="qty">Sort: Most bottles</option>
            </select>
          </FilterChip>
          {range && (
            <PriceRange lo={range.lo} hi={range.hi} currency={config.currency}
              onChange={(lo, hi) => update({ price: rangeValue(lo, hi) })} />
          )}
      </FilterHeader>

      {spent && (
        <div className="card spend-card">
          <div>
            Spent at <strong>{f.source}</strong>: <strong>{formatPrice(spent.total, config.currency)}</strong> on{" "}
            {bottles(spent.bottles)}
          </div>
          <div className="muted small">
            Bottles you still have, have opened or sold, from {matching.length} wine{matching.length === 1 ? "" : "s"} (finished
            ones included). Bottles opened before the app kept a history aren't counted
            {spent.unpriced > 0 && <>, and {bottles(spent.unpriced)} with no price aren't in the total</>}.
          </div>
        </div>
      )}

      {!data.wines.some((w) => w.wineId) ? (
        <section className="card empty-card">
          <Icon name="glass" className="empty-icon" />
          <h2>No wines yet</h2>
          <p className="muted">Add the bottles you have now: photograph them or type them in.</p>
          <div className="actions">
            <button className="primary" onClick={() => go("purchase")}>＋ Add wines</button>
            <a href={href("note/new")}>Write a tasting note</a>
          </div>
        </section>
      ) : list.length === 0 ? (
        <p className="muted center-text">No wines match.</p>
      ) : (
        <>
        {list.length > 1 && <HoldTip selling={data.prefs.features.selling} />}
        <div className="wine-grid">
          {list.slice(0, cards).map((w) => {
            const id = w.wineId ?? "";
            const body = (
              <CardBody
                w={w}
                layout={data.layout}
                unplaced={f.loc.startsWith("unplaced") ? unplacedIn(w) : null}
                reserved={reservedOf(w, held.get(id))}
                cardKey={cardKey}
              />
            );
            if (picked) {
              const can = sellable(w);
              return (
                <label
                  key={w.wineId ?? w.name}
                  className={`wine-card pick-card typed${picked.has(id) ? " on" : ""}${can ? "" : " cant"}`}
                  style={{ "--tc": typeColour(w.type) ?? "transparent" } as CSSProperties}
                  onClickCapture={hold.swallow}
                  title={can ? undefined : "No bottles in stock to sell"}
                >
                  <input type="checkbox" checked={picked.has(id)} disabled={!can} onChange={() => toggle(id)} aria-label={`Sell ${w.producer ?? ""} ${shortName(w)}`} />
                  {body}
                </label>
              );
            }
            return (
              <a
                key={w.wineId ?? w.name}
                className="wine-card hold-card typed"
                href={href(`wine/${w.wineId}`)}
                data-wine={w.wineId ?? undefined}
                style={{ "--tc": typeColour(w.type) ?? "transparent", viewTransitionName: lastOpened === w.wineId ? "wine-hero" : undefined } as CSSProperties}
                onClick={(e) => {
                  lastOpened = w.wineId;
                  // This card (and only this one) grows into the wine's page.
                  document.querySelectorAll<HTMLElement>(".wine-card").forEach((el) => {
                    if (el.style.viewTransitionName) el.style.viewTransitionName = "";
                  });
                  e.currentTarget.style.viewTransitionName = "wine-hero";
                }}
                {...(sellable(w) ? hold.bind(() => setPicked(new Set([id]))) : {})}
              >
                {body}
              </a>
            );
          })}
        </div>
        {list.length > cards && <div ref={more} className="more-cards" aria-hidden="true" />}
        </>
      )}

      {!picked && (
        <button type="button" className="cellar-fab" onClick={() => setFab(true)} aria-label={onTheWay ? `Add, open, sell or arrivals (${onTheWay} on the way)` : "Add, open or sell"}>
          ＋
        </button>
      )}
      {fab && (
        <Modal title="Cellar" onClose={() => setFab(false)}>
          <div className="choice-list">
            {onTheWay > 0 && (
              <button type="button" className="choice" onClick={() => go("arrivals")}>
                <span><Icon name="box" /> Arrivals</span>
                <span className="pill-count">{onTheWay} on the way</span>
              </button>
            )}
            <button type="button" className="choice" onClick={() => go("open")}><span><Icon name="glass" /> Open bottles</span></button>
            {data.prefs.features.selling && <button type="button" className="choice" onClick={() => go("sell")}><span><Icon name="coin" /> Sell</span></button>}
            <button type="button" className="choice" onClick={() => go("purchase")}><span>＋ Add a purchase</span></button>
          </div>
        </Modal>
      )}
      {picked && (
        <div className="select-bar">
          <span>
            <strong>{picked.size}</strong> wine{picked.size === 1 ? "" : "s"} · {bottles(pickedBottles)} in stock
          </span>
          <button type="button" className="link" onClick={() => setPicked(null)}>Cancel</button>
          <span className="select-actions">
            {!allNya && <button type="button" onClick={() => setMoving(pickedWines)}><Icon name="move" /> Move</button>}
            {data.prefs.features.selling && <button type="button" onClick={() => setListing([...picked])}><Icon name="tag" /> For sale</button>}
            <button type="button" onClick={() => go(`open/${[...picked].join(",")}`)}><Icon name="glass" /> Open {picked.size}</button>
            {data.prefs.features.selling && <button type="button" className="primary" onClick={() => go(`sell/${[...picked].join(",")}`)}><Icon name="coin" /> Sell {picked.size}</button>}
          </span>
        </div>
      )}
      {listing && (
        <ForSaleSheet
          ids={listing}
          onClose={() => {
            setListing(null);
            setPicked(null);
          }}
        />
      )}
      {moving && (
        <MoveSheet
          wines={moving}
          onClose={() => {
            setMoving(null);
            setPicked(null);
          }}
        />
      )}
    </>
  );
}
