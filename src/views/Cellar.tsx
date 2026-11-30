import { useLayoutEffect, useMemo, useState } from "react";
import { config } from "../config";
import { formatPrice, shortName, type Wine } from "../data";
import { LOCATIONS, type Location } from "../locations";
import { ProducerLogo } from "../logos";
import { forgetScroll, go, href } from "../router";
import { describeError, useWorkbook } from "../store";
import { useStocktake } from "../stocktake";
import { bottles, FilterHeader, Modal, restoreListPosition, TypeDot, useLongPress, useToast } from "../ui";
import { sellable } from "./SellForm";
import { MoveSheet, NEW_LOOSE, SpotSelect, useResolveSpot } from "./SpotPicker";
import { markArrived } from "../inventory";
import { arriveGroupBuyWines } from "../groupbuys";
import { ForSaleSheet } from "./SaleLists";
import { vintageBucket, vintageBuckets } from "../overview";
import { spendOn } from "../spend";
import { isSetUp, placementOf } from "../spots";
import { useHeld } from "./Reserved";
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
  /** A location, bottles there not yet in a box or rack ("unplaced" = anywhere), or reserved / free bottles. */
  loc: "all" | Location | "unplaced" | `unplaced:${Location}` | "reserved" | "free";
  sort: SortKey;
}

const DEFAULTS: Filters = {
  q: "", status: "current", type: "", country: "", region: "", vintage: "", source: "", loc: "all", sort: "producer",
};

// Kept outside the component so filters survive visiting a wine and coming back.
let saved: Filters = DEFAULTS;
/** The wine you last opened, highlighted when you come back to the list. */
let lastOpened: string | null = null;

/** Opens the Cellar with these filters (used by the Overview page's bars). */
export function showInCellar(p: Partial<Filters>) {
  saved = { ...DEFAULTS, ...p };
  lastOpened = null;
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
      return nya || w.qty > 0;
    case "cellar":
      return w.qty > 0 && !nya;
    case "nya":
      return nya;
    case "finished":
      return w.qty <= 0 && !nya;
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

export function locationLine(w: Wine): string {
  if (w.kc === null || w.home === null) return bottles(w.qty);
  if (w.qty === 0) return "Finished";
  const parts = [w.kc > 0 && `K Cellars ${w.kc}`, w.home > 0 && `Home ${w.home}`].filter(Boolean);
  return `${bottles(w.qty)} · ${parts.join(" · ")}`;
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
  const laidOut = LOCATIONS.filter((l) => isSetUp(data.layout, l));
  /** Bottles of this wine in no box or rack, at the filter's location (or any). */
  const unplacedIn = (w: Wine) =>
    (f.loc.startsWith("unplaced:") ? [f.loc.slice(9) as Location] : laidOut).reduce((n, l) => n + (laidOut.includes(l) ? placementOf(w, l).unplaced : 0), 0);
  const regions = uniq(data.wines.filter((w) => !f.country || w.country === f.country).map((w) => w.region));
  const sources = useMemo(() => uniq(data.wines.map((w) => w.source)), [data.wines]);
  const vintages = useMemo(() => vintageBuckets(data.wines), [data.wines]);

  // Every filter except status, so "spent" includes finished wines too.
  const matching = useMemo(() => {
    const tokens = f.q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return data.wines
      .filter((w) => !f.type || w.type === f.type)
      .filter((w) => !f.vintage || vintageBucket(w.vintage) === f.vintage)
      .filter((w) => !f.source || w.source === f.source)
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
  }, [data.wines, f, held]);
  const list = useMemo(() => matching.filter((w) => matchesStatus(w, f.status)).sort(SORTS[f.sort]), [matching, f.status, f.sort]);
  const spent = useMemo(
    () => (f.source ? spendOn(matching, data.history, data.sales) : null),
    [f.source, matching, data.history, data.sales],
  );

  const totalBottles = list.reduce((s, w) => {
    if (f.loc === "reserved") return s + reservedOf(w, held.get(w.wineId ?? ""));
    if (f.loc === "free") return s + freeOf(w, held.get(w.wineId ?? ""));
    if (f.loc.startsWith("unplaced")) return s + unplacedIn(w);
    if (f.loc !== "all" && w.kc !== null && w.home !== null) return s + (f.loc === "Home" ? w.home : w.kc);
    return s + w.qty;
  }, 0);
  const filtered = JSON.stringify({ ...f, sort: "" }) !== JSON.stringify({ ...DEFAULTS, sort: "" });
  const activeFilters = (["status", "loc", "type", "country", "region", "vintage", "source"] as const).filter((k) => f[k] !== DEFAULTS[k]).length;

  // Press and hold a wine to pick several to sell; unticking the last one ends it.
  const hold = useLongPress();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [moving, setMoving] = useState<Wine[] | null>(null);
  /** Wines picked to put on a sale list. */
  const [listing, setListing] = useState<string[] | null>(null);
  /** Not-yet-arrived wines picked to mark as arrived together. */
  const [arriving, setArriving] = useState<Wine[] | null>(null);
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

      {stocktake && (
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
        actions={
          <>
            <button className="primary icon-btn" onClick={() => go("sell")} aria-label="Sell" title="Sell">💰</button>
            <button className="primary icon-btn" onClick={() => go("add")} aria-label="Add wine" title="Add wine">+🍷</button>
            <button className="primary icon-btn" onClick={() => go("purchase")} aria-label="Add purchase" title="Add purchase">+🧾</button>
          </>
        }
      >
          <select value={f.status} onChange={(e) => update({ status: e.target.value as StatusFilter })} aria-label="Status">
            <option value="current">Current wines</option>
            <option value="cellar">In cellar</option>
            <option value="nya">Not yet arrived</option>
            <option value="finished">Finished</option>
            <option value="everything">Everything</option>
          </select>
          {data.hasLocations && (
            <select value={f.loc} onChange={(e) => update({ loc: e.target.value as Filters["loc"] })} aria-label="Location">
              <option value="all">Any location</option>
              {LOCATIONS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
              {laidOut.length > 0 && <option value="unplaced">Not placed yet</option>}
              {laidOut.length > 1 && laidOut.map((l) => <option key={l} value={`unplaced:${l}`}>{l} · not placed yet</option>)}
              {(held.size > 0 || f.loc === "reserved" || f.loc === "free") && (
                <>
                  <option value="reserved">Reserved</option>
                  <option value="free">Free to drink</option>
                </>
              )}
            </select>
          )}
          <select value={f.type} onChange={(e) => update({ type: e.target.value })} aria-label="Type">
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select value={f.country} onChange={(e) => update({ country: e.target.value, region: "" })} aria-label="Country">
            <option value="">All countries</option>
            {countries.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select value={f.region} onChange={(e) => update({ region: e.target.value })} aria-label="Region">
            <option value="">All regions</option>
            {regions.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <select value={f.vintage} onChange={(e) => update({ vintage: e.target.value })} aria-label="Vintage">
            <option value="">All vintages</option>
            {vintages.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <select value={f.source} onChange={(e) => update({ source: e.target.value })} aria-label="Source">
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select value={f.sort} onChange={(e) => update({ sort: e.target.value as SortKey })} aria-label="Sort">
            <option value="producer">Sort: Producer</option>
            <option value="region">Sort: Region</option>
            <option value="vintage">Sort: Vintage (newest)</option>
            <option value="price">Sort: Price (highest)</option>
            <option value="qty">Sort: Bottles (most)</option>
          </select>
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

      {list.length === 0 ? (
        <p className="muted center-text">No wines match.</p>
      ) : (
        <div className="wine-grid">
          {list.map((w) => {
            const id = w.wineId ?? "";
            const body = (
              <>
                <ProducerLogo producer={w.producer} />
                <div className="wc-body">
                  <div className="wc-top">
                    <TypeDot type={w.type} />
                    <span className="wc-producer">{w.producer}</span>
                    <span className="wc-vintage">{w.vintage}</span>
                  </div>
                  <div className="wc-name">{shortName(w)}</div>
                  <div className="wc-meta">{[w.type, w.region, w.location].filter(Boolean).join(" · ")}</div>
                  <div className="wc-bottom">
                    <span className={w.qty > 0 ? "wc-qty" : "wc-qty muted"}>{locationLine(w)}</span>
                    <span className="wc-price">{formatPrice(w.price, config.currency)}</span>
                  </div>
                  {w.status === "NYA" && <span className="badge">Not yet arrived</span>}
                  {f.loc.startsWith("unplaced") && <span className="badge">{unplacedIn(w)} not placed</span>}
                  {reservedOf(w, held.get(id)) > 0 && <span className="badge badge-held">🔒 {reservedOf(w, held.get(id))} reserved</span>}
                </div>
              </>
            );
            if (picked) {
              const can = sellable(w);
              return (
                <label
                  key={w.wineId ?? w.name}
                  className={`wine-card pick-card${picked.has(id) ? " on" : ""}${can ? "" : " cant"}`}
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
                className="wine-card hold-card"
                href={href(`wine/${w.wineId}`)}
                data-wine={w.wineId ?? undefined}
                onClick={() => {
                  lastOpened = w.wineId;
                }}
                {...(sellable(w) ? hold.bind(() => setPicked(new Set([id]))) : {})}
              >
                {body}
              </a>
            );
          })}
        </div>
      )}

      {picked && (
        <div className="select-bar">
          <span>
            <strong>{picked.size}</strong> wine{picked.size === 1 ? "" : "s"} · {bottles(pickedBottles)} in stock
          </span>
          <button type="button" className="link" onClick={() => setPicked(null)}>Cancel</button>
          <span className="select-actions">
            {allNya ? (
              <button type="button" onClick={() => setArriving(pickedWines)}>✓ Arrived</button>
            ) : (
              <button type="button" onClick={() => setMoving(pickedWines)}>⇄ Move</button>
            )}
            <button type="button" onClick={() => setListing([...picked])}>🏷️ For sale</button>
            <button type="button" className="primary" onClick={() => go(`sell/${[...picked].join(",")}`)}>💰 Sell {picked.size}</button>
          </span>
        </div>
      )}
      {arriving && (
        <ArrivedSheet
          wines={arriving}
          onClose={() => setArriving(null)}
          onDone={() => {
            setArriving(null);
            setPicked(null);
          }}
        />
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
      {!picked && list.some(sellable) && <p className="muted small center-text">Press and hold a wine to pick several to sell, move or mark arrived.</p>}
    </>
  );
}

/** Several not-yet-arrived wines arrived: one place (and box) for all of them. */
function ArrivedSheet({ wines, onClose, onDone }: { wines: Wine[]; onClose: () => void; onDone: () => void }) {
  const { data, putWine, putGroupBuys } = useWorkbook();
  const toast = useToast();
  const resolveSpot = useResolveSpot();
  const homeOnly = wines.every((w) => (w.home ?? 0) > 0 && (w.kc ?? 0) === 0);
  const [loc, setLoc] = useState<Location>(homeOnly ? "Home" : "K Cellars");
  const [spot, setSpot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const total = wines.reduce((n, w) => n + w.qty, 0);

  async function save() {
    setBusy(true);
    let done = 0;
    try {
      // A "new loose box" is made once and used for every wine.
      const s = await resolveSpot(spot);
      for (const w of wines) {
        setStep(`${done + 1} of ${wines.length}`);
        putWine(await markArrived(data.file.id, w.wineId!, loc, s));
        done++;
      }
      // Their Group Buy lines (where you bought them in one) have arrived too.
      const gb = await arriveGroupBuyWines(data.file.id, wines.map((w) => w.wineId!)).catch(() => null);
      if (gb) putGroupBuys(gb);
      toast({ text: `${done} wine${done === 1 ? "" : "s"} marked as arrived at ${loc}${s ? ` · ${s}` : ""}${gb ? ", and in Group Buys" : ""}.` });
      onDone();
    } catch (e) {
      toast({ text: `${done} of ${wines.length} marked as arrived, then: ${describeError(e)}`, error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Where did the bottles go?" onClose={onClose}>
      <p className="muted">
        {wines.length} wine{wines.length === 1 ? "" : "s"} · {bottles(total)} not yet arrived
      </p>
      <div className="seg">
        {LOCATIONS.map((l) => (
          <button key={l} className={l === loc ? "on" : ""} onClick={() => { setLoc(l); setSpot(null); }}>{l}</button>
        ))}
      </div>
      <SpotSelect loc={loc} value={spot} onChange={setSpot} />
      <p className="muted small">They all go to the same place. To use different boxes, mark them one by one or move them afterwards.</p>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => void save()}>
          {busy ? `Saving ${step}…` : `✓ ${wines.length} arrived at ${loc}${spot && spot !== NEW_LOOSE ? ` · ${spot}` : ""}`}
        </button>
      </div>
    </Modal>
  );
}
