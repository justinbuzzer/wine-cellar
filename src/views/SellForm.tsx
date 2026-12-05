import { Icon } from "../icons";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { config } from "../config";
import { formatPrice, shortName, type Wine } from "../data";
import { placeName, type Location } from "../locations";
import { todayIso } from "../notesmodel";
import { go, href } from "../router";
import { sellBottles, undoSale } from "../sales";
import { formatPct, lastBoughtYear, saleMoney, type Sale } from "../salesmodel";
import { describeError, useWorkbook } from "../store";
import { bottles, Stepper, TypeDot, useToast } from "../ui";
import { placementOf, spotName } from "../spots";
import { useHeld } from "./Reserved";
import { heldText, type Held } from "../reservemodel";
import { groupBottles } from "../invoicemodel";
import { bottleTitle, labelReaderOn, matchLabel, type LabelResult } from "../label";
import LabelFill from "./LabelFill";

// Selling several wines in one go: one line per wine (where from, how many,
// price per bottle), with the date, buyer and notes shared by the whole order.
// Each line becomes one row on the Sold sheet, exactly like a single sale.

type LineState = "idle" | "saving" | "saved" | "error";
interface Line {
  key: string;
  wineId: string;
  from: Location;
  /** Box or rack to take them from first (null = not placed / no choice). */
  spot?: string | null;
  bottles: number;
  /** Sold for, per bottle. */
  price: string;
  /** Paid, per bottle (pre-filled from the wine list). */
  paid: string;
  /** Year bought (pre-filled). */
  year: string;
  state: LineState;
  message?: string;
  /** Once saved: what Undo needs. */
  saleId?: string | null;
  /** Bottles of it in the photos. */
  seen?: number;
  /** The sale list its asking price came from. */
  askedFrom?: string;
}
interface Shared {
  date: string;
  buyer: string;
  notes: string;
}

const DRAFT_KEY = `wine-cellar.saleDraft.${import.meta.env.MODE}`;
let keyCounter = 0;
const newKey = () => `sale-${Date.now()}-${keyCounter++}`;

const num = (s: string): number | null => {
  const t = s.replace(/[^0-9.]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const yearOf = (s: string): number | null => (/^\d{4}$/.test(s.trim()) ? Number(s.trim()) : null);
const money = (n: number) => formatPrice(Math.round(n * 100) / 100, config.currency);

const stock = (w: Wine | undefined, l: Location): number => (!w ? 0 : l === "Home" ? (w.home ?? 0) : (w.kc ?? 0));
const stockedAt = (w: Wine | undefined): Location[] => (["K Cellars", "Home"] as Location[]).filter((l) => stock(w, l) > 0);

/** Wines that can be sold: bottles at a location. */
export const sellable = (w: Wine): boolean => stockedAt(w).length > 0;

function loadDraft(): { shared: Shared; lines: Line[] } | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { shared: Shared; lines: Line[] };
    if (!d.lines?.length || d.lines.every((l) => l.state === "saved")) {
      localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    d.lines = d.lines.map((l) =>
      l.state === "saving" ? { ...l, state: "error", message: "Saving was interrupted. Check this wine's bottles before retrying." } : l,
    );
    return d;
  } catch {
    return null;
  }
}
function saveDraft(d: { shared: Shared; lines: Line[] } | null) {
  try {
    if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* a convenience only */
  }
}

/** Asking prices to start the next Sell with (from a sale list), by WineID. Used once. */
let asked: Record<string, number> = {};
export function presetAsking(prices: Record<string, number>) {
  asked = prices;
}

/** #/sell, #/sell/<ids> (picked in the Cellar or a sale list), or #/sell/<id>/wine (from a wine's page: Back and Done return to it). */
export default function SellForm({ preselect, fromWine }: { preselect?: string; fromWine?: string }) {
  const { data, putWine, putSale, removeSale } = useWorkbook();
  const toast = useToast();
  const held = useHeld();
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId, w])), [data.wines]);

  const lineFor = (w: Wine): Line => {
    const at = stockedAt(w);
    const year = w.yearPurchased ?? lastBoughtYear(data.sales, w.wineId ?? "");
    return {
      key: newKey(),
      wineId: w.wineId ?? "",
      from: at.includes("K Cellars") ? "K Cellars" : at[0] ?? "K Cellars",
      bottles: 1,
      price: asked[w.wineId ?? ""] !== undefined ? String(asked[w.wineId ?? ""]) : "",
      paid: w.price !== null ? String(w.price) : "",
      year: year !== null ? String(year) : "",
      state: "idle",
    };
  };

  const [initial] = useState(() => {
    const ids = (preselect ?? "").split(",").filter(Boolean);
    if (ids.length) {
      return {
        shared: { date: todayIso(), buyer: "", notes: "" },
        lines: ids.map((id) => wineById.get(id)).filter((w): w is Wine => !!w && sellable(w)).map(lineFor),
        restored: false,
      };
    }
    const d = loadDraft();
    return d ? { ...d, restored: true } : { shared: { date: todayIso(), buyer: "", notes: "" }, lines: [] as Line[], restored: false };
  });
  // Asking prices are only for the lines this Sell started with.
  useEffect(() => {
    asked = {};
  }, []);
  const [shared, setShared] = useState<Shared>(initial.shared);
  const [lines, setLines] = useState<Line[]>(initial.lines);
  const [restored, setRestored] = useState(initial.restored);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(false);
  /** In the photo, but not in your cellar. */
  const [extras, setExtras] = useState<{ key: string; label: LabelResult; bottles: number }[]>([]);
  const [tried, setTried] = useState(false);

  const finished = lines.length > 0 && lines.every((l) => l.state === "saved");
  useEffect(() => {
    if (finished) saveDraft(null);
    else if (lines.length) saveDraft({ shared, lines });
    else saveDraft(null);
  }, [shared, lines, finished]);

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const buyers = useMemo(
    () => [...new Set(data.sales.map((s) => s.buyer).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b)),
    [data.sales],
  );

  const lineProblem = (l: Line): string | null => {
    if (l.state === "saved") return null;
    const w = wineById.get(l.wineId);
    if (!w) return "This wine is no longer in the cellar.";
    if (stock(w, l.from) < l.bottles) return `Only ${bottles(stock(w, l.from))} at ${l.from}.`;
    if (num(l.price) === null) return "Enter the price each bottle sold for.";
    const y = yearOf(l.year);
    if (l.year.trim() && (y === null || y < 1900)) return "Year bought should be four digits, e.g. 2016.";
    if (y !== null && y > Number(shared.date.slice(0, 4))) return "The year bought is after the date sold.";
    return null;
  };

  /** A sale record for the money sums (not saved). */
  const asSale = (l: Line): Sale => ({
    saleId: "", date: shared.date, wineId: l.wineId, producer: null, name: null, vintage: null, type: null, from: l.from,
    bottles: l.bottles, salePrice: num(l.price), boughtPrice: num(l.paid), boughtYear: yearOf(l.year), buyer: null, notes: null,
  });

  const priced = lines.filter((l) => num(l.price) !== null);
  const totalBottles = lines.reduce((s, l) => s + l.bottles, 0);
  const totalValue = priced.reduce((s, l) => s + saleMoney(asSale(l)).revenue, 0);
  const withCost = priced.map((l) => saleMoney(asSale(l))).filter((m) => m.gain !== null && m.cost);
  const cost = withCost.reduce((s, m) => s + (m.cost ?? 0), 0);
  const gain = withCost.reduce((s, m) => s + (m.gain ?? 0), 0);
  const pending = lines.filter((l) => l.state !== "saved");

  async function sellAll() {
    setTried(true);
    const problems = pending.filter((l) => lineProblem(l));
    if (problems.length) {
      toast({ text: `Fix ${problems.length} line${problems.length === 1 ? "" : "s"} first.`, error: true });
      return;
    }
    setBusy(true);
    const sold: { wineId: string; from: Location; spot: string | null; bottles: number; saleId: string | null }[] = [];
    let failed = 0;
    for (const l of pending) {
      setLine(l.key, { state: "saving", message: undefined });
      try {
        const res = await sellBottles(data.file.id, l.wineId, l.from, {
          bottles: l.bottles,
          date: shared.date,
          salePrice: num(l.price)!,
          boughtPrice: num(l.paid),
          boughtYear: yearOf(l.year),
          buyer: shared.buyer,
          notes: shared.notes,
        }, lineSpot(wineById.get(l.wineId), l.from, l.spot));
        putWine(res.wine);
        if (res.sale) putSale(res.sale);
        const saleId = res.sale?.saleId ?? null;
        sold.push({ wineId: l.wineId, from: l.from, spot: lineSpot(wineById.get(l.wineId), l.from, l.spot), bottles: l.bottles, saleId });
        setLine(l.key, {
          state: "saved",
          saleId,
          message: res.logError
            ? `Took ${bottles(l.bottles)} off ${l.from}, but the sale couldn't be recorded: ${describeError(res.logError)}`
            : `Sold · ${res.wine.qty} left`,
        });
      } catch (e) {
        failed++;
        setLine(l.key, { state: "error", message: describeError(e) });
      }
    }
    setBusy(false);
    if (failed) {
      toast({ text: `${sold.length} sold, ${failed} failed. Fix or retry the lines marked in red.`, error: true });
      return;
    }
    saveDraft(null);
    const n = sold.reduce((s, x) => s + x.bottles, 0);
    toast({
      text: `Sold ${bottles(n)} for ${money(totalValue)}.`,
      action: {
        label: "Undo",
        run: async () => {
          try {
            for (const x of sold) {
              putWine(await undoSale(data.file.id, x.wineId, x.from, x.bottles, x.saleId, x.spot));
              if (x.saleId) removeSale(x.saleId);
            }
            toast({ text: "Sale undone: the bottles are back." });
            setLines((ls) => ls.map((l) => ({ ...l, state: "idle", message: undefined, saleId: undefined })));
          } catch (e) {
            toast({ text: describeError(e), error: true });
          }
        },
      },
    });
  }

  function discard() {
    saveDraft(null);
    setShared({ date: todayIso(), buyer: "", notes: "" });
    setLines([]);
    setExtras([]);
    setRestored(false);
    setTried(false);
  }

  const inSale = new Set(lines.map((l) => l.wineId));

  /** A wine's asking price on your sale lists (the most recently added), if it's on one. */
  const askingFor = (wineId: string): { price: number; list: string } | null => {
    const r = data.saleLists
      .filter((x) => x.wineId === wineId && x.asking !== null)
      .sort((a, b) => (b.added ?? "").localeCompare(a.added ?? ""))[0];
    return r ? { price: r.asking!, list: r.listName } : null;
  };

  /** The wines in the photo become lines (with their asking price); the rest are listed apart. */
  function fromPhoto(found: LabelResult[]) {
    setPhoto(false);
    const groups = groupBottles(found);
    if (!groups.length) {
      toast({ text: "No wine labels could be read in that photo.", error: true });
      return;
    }
    const inStock = data.wines.filter((w) => w.wineId && sellable(w));
    const more: { key: string; label: LabelResult; bottles: number }[] = [];
    let next = lines;
    let hits = 0;
    for (const g of groups) {
      const m = matchLabel(g.label, inStock, []).filter((x) => x.kind === "cellar");
      const pick = m.find((x) => x.exact) ?? (m.length === 1 ? m[0] : null);
      const w = pick ? (pick.wine as Wine) : null;
      if (!w) {
        more.push({ key: newKey(), label: g.label, bottles: g.count });
        continue;
      }
      hits++;
      const have = next.find((l) => l.wineId === w.wineId && l.state !== "saved");
      if (have) {
        next = next.map((l) => (l === have ? { ...l, bottles: Math.min(stock(w, l.from), l.bottles + g.count), seen: (l.seen ?? 0) + g.count } : l));
      } else {
        const line = lineFor(w);
        const a = line.price ? null : askingFor(w.wineId!);
        next = [...next, { ...line, bottles: Math.max(1, Math.min(stock(w, line.from), g.count)), seen: g.count, ...(a ? { price: String(a.price), askedFrom: a.list } : {}) }];
      }
    }
    setLines(next);
    setExtras((e) => [...e, ...more]);
    toast({
      text: [
        hits ? `${hits} wine${hits === 1 ? "" : "s"} from your cellar` : "Nothing in the photo is in your cellar",
        more.length ? `${more.length} not in your cellar` : null,
      ].filter(Boolean).join(" · ") + ".",
    });
  }

  return (
    <>
      <a className="back" href={href(fromWine ? `wine/${fromWine}` : "cellar")}>{fromWine ? "← Back to the wine" : "← Cellar"}</a>
      {restored && !finished && (
        <div className="notice">
          Restored your unsaved sale. <button className="link danger" onClick={discard}>Discard it</button>
        </div>
      )}

      <h2 className="note-form-title">Sell bottles</h2>

      {!finished && labelReaderOn() && (
        <div className="actions label-buttons">
          <button type="button" className="primary label-button" aria-expanded={photo} onClick={() => setPhoto((v) => !v)}>{photo ? "Close" : <><Icon name="camera" /> Bottles</>}</button>
        </div>
      )}
      {!finished && photo && (
        <section className="card st-find">
          <LabelFill onBottles={fromPhoto} />
        </section>
      )}

      {!finished && <WinePicker exclude={inSale} onPick={(w) => setLines((ls) => [...ls, lineFor(w)])} />}

      {!finished && extras.length > 0 && (
        <section className="card ar-order">
          <div className="ar-order-head">
            <strong>In the photo, not in your cellar</strong>
          </div>
          {extras.map((x) => (
            <div key={x.key} className="ar-row">
              <span className="ar-name">
                {bottleTitle(x.label)} <span className="muted">×{x.bottles}</span>
              </span>
              <button type="button" className="link" aria-label={`Leave out ${bottleTitle(x.label)}`} onClick={() => setExtras((e) => e.filter((y) => y.key !== x.key))}>✕</button>
            </div>
          ))}
        </section>
      )}

      {lines.map((l) => (
        <SellLine
          key={l.key}
          line={l}
          wine={wineById.get(l.wineId)}
          held={held.get(l.wineId)}
          problem={tried ? lineProblem(l) : null}
          money={num(l.price) !== null ? saleMoney(asSale(l)) : null}
          busy={busy}
          onChange={(p) => setLine(l.key, p)}
          onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
        />
      ))}

      {lines.length > 0 && (
        <section className="card note-section">
          <h3>For the whole sale</h3>
          <div className="row-2">
            <Label text="Date sold">
              <input type="date" value={shared.date} max={todayIso()} disabled={finished} onChange={(e) => setShared({ ...shared, date: e.target.value || todayIso() })} />
            </Label>
            <Label text="Buyer or where (optional)">
              <input value={shared.buyer} list="dl-sale-buyer" autoComplete="off" disabled={finished} placeholder="e.g. auction house, a friend" onChange={(e) => setShared({ ...shared, buyer: e.target.value })} />
              <datalist id="dl-sale-buyer">{buyers.map((b) => <option key={b} value={b} />)}</datalist>
            </Label>
          </div>
          <Label text="Notes (optional)">
            <input value={shared.notes} disabled={finished} placeholder="e.g. fees, lot numbers" onChange={(e) => setShared({ ...shared, notes: e.target.value })} />
          </Label>
          {!data.hasSales && <p className="muted small">This first sale also adds a "Sold" sheet to your workbook.</p>}
        </section>
      )}

      {lines.length > 0 && (
        <div className="save-bar purchase-bar">
          <div className="purchase-summary">
            <span><strong>{bottles(totalBottles)}</strong></span>
            <span><strong>{money(totalValue)}</strong>{priced.length < lines.length ? " so far" : ""}</span>
            {withCost.length > 0 && (
              <span className="muted">
                {gain >= 0 ? "gain" : "loss"} {money(Math.abs(gain))} ({formatPct(cost ? gain / cost : null)})
                {withCost.length < priced.length ? " on wines with a purchase price" : ""}
              </span>
            )}
          </div>
          {finished ? (
            <div className="purchase-done">
              <button onClick={discard}>Sell more</button>
              <button className="primary" onClick={() => { discard(); go(fromWine ? `wine/${fromWine}` : "cellar"); }}>{fromWine ? "Done: back to the wine" : "Done: back to Cellar"}</button>
            </div>
          ) : (
            <button className="primary" disabled={busy || pending.length === 0} onClick={() => void sellAll()}>
              {busy ? "Saving…" : <><Icon name="coin" /> Sell {bottles(pending.reduce((s, l) => s + l.bottles, 0))}{priced.length === lines.length ? ` for ${money(totalValue)}` : ""}</>}
            </button>
          )}
        </div>
      )}
      {lines.length === 0 && <p className="muted center-text">Search above to add the wines in this sale.</p>}
    </>
  );
}

function SellLine({
  line, wine, held, problem, money: m, busy, onChange, onRemove,
}: {
  line: Line;
  wine: Wine | undefined;
  held: Held | undefined;
  problem: string | null;
  money: ReturnType<typeof saleMoney> | null;
  busy: boolean;
  onChange: (p: Partial<Line>) => void;
  onRemove: () => void;
}) {
  const locked = line.state === "saved" || line.state === "saving" || busy;
  const at = stockedAt(wine);
  const places = at;
  const max = Math.max(1, stock(wine, line.from));
  return (
    <section className={`card note-section line-card ${line.state}`}>
      <div className="line-head">
        <h3>
          {line.state === "saved" ? "✓ " : ""}
          {wine ? (
            <>
              <TypeDot type={wine.type} /> {wine.producer} {shortName(wine)} <span className="muted">{wine.vintage}</span>
            </>
          ) : (
            line.wineId
          )}
        </h3>
        {line.seen !== undefined && line.state !== "saved" && <span className="ar-seen"><Icon name="camera" /> {line.seen}</span>}
        {!locked && <button type="button" className="link" aria-label="Remove this wine" onClick={onRemove}>✕</button>}
      </div>
      {line.message && <p className={line.state === "error" ? "warn" : "ok"}>{line.message}</p>}
      {problem && <p className="warn">{problem}</p>}
      {line.state !== "saved" && wine && held && line.bottles > Math.max(0, wine.qty - held.total) && (
        <p className="rs-warn">
          <Icon name="lock" /> {line.bottles - Math.max(0, wine.qty - held.total) === 1 ? "1 bottle" : `${line.bottles - Math.max(0, wine.qty - held.total)} bottles`} reserved for {heldText(held)}. Selling takes {line.bottles - Math.max(0, wine.qty - held.total) === 1 ? "it" : "them"} off.
        </p>
      )}
      {line.state !== "saved" && (
        <>
          {places.length > 1 ? (
            <div className="seg">
              {places.map((l) => (
                <button
                  key={l}
                  type="button"
                  disabled={locked}
                  className={l === line.from ? "on" : ""}
                  onClick={() => onChange({ from: l, spot: null, bottles: Math.min(line.bottles, Math.max(1, stock(wine, l))) })}
                >
                  {placeName(l)} ({stock(wine, l)})
                </button>
              ))}
            </div>
          ) : (
            <p className="muted small">From {line.from} ({bottles(stock(wine, line.from))})</p>
          )}
          {wine && <LineSpot wine={wine} loc={line.from} value={line.spot ?? null} disabled={locked} onChange={(spot) => onChange({ spot })} />}
          <div className="row-2 line-qty">
            <Label text="Bottles">
              <Stepper value={Math.min(line.bottles, max)} min={1} max={max} onChange={(n) => onChange({ bottles: n })} />
            </Label>
            <Label text="Sold for, per bottle (S$)">
              <input value={line.price} inputMode="decimal" placeholder="e.g. 180" disabled={locked} aria-invalid={!!problem && num(line.price) === null} onChange={(e) => onChange({ price: e.target.value, askedFrom: undefined })} />
              {line.askedFrom && <span className="muted small">Asking price, from {line.askedFrom}</span>}
            </Label>
          </div>
          <div className="row-2">
            <Label text="Paid, per bottle (S$)">
              <input value={line.paid} inputMode="decimal" placeholder="unknown" disabled={locked} onChange={(e) => onChange({ paid: e.target.value })} />
            </Label>
            <Label text="Year bought">
              <input value={line.year} inputMode="numeric" maxLength={4} placeholder="e.g. 2016" disabled={locked} onChange={(e) => onChange({ year: e.target.value.replace(/\D/g, "") })} />
            </Label>
          </div>
        </>
      )}
      {m && (
        <p className="muted small line-total">
          {bottles(line.bottles)} × {money(num(line.price) ?? 0)} = <strong>{money(m.revenue)}</strong>
          {m.gain !== null && <> · {m.gain >= 0 ? "gain" : "loss"} {money(Math.abs(m.gain))} ({formatPct(m.pct)})</>}
        </p>
      )}
    </section>
  );
}

/** Search your cellar for a wine with bottles in stock (Sell, Open bottles). */
export function WinePicker({ exclude, onPick, placeholder = "Add a wine to this sale: search your cellar…" }: { exclude: Set<string>; onPick: (w: Wine) => void; placeholder?: string }) {
  const { data } = useWorkbook();
  const [q, setQ] = useState("");
  const tokens = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const results = tokens.length
    ? data.wines
        .filter((w) => sellable(w) && !exclude.has(w.wineId ?? ""))
        .filter((w) => {
          const hay = [w.wineId, w.producer, w.name, w.vintage, w.region, w.location].join(" ").toLocaleLowerCase();
          return tokens.every((t) => hay.includes(t));
        })
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 8)
    : [];
  return (
    <div className="wine-picker sell-picker">
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      {tokens.length > 0 && (
        <div className="choice-list">
          {results.map((w) => (
            <button
              key={w.wineId}
              type="button"
              className="choice pick"
              onClick={() => {
                onPick(w);
                setQ("");
              }}
            >
              <span>
                <TypeDot type={w.type} /> <strong>{w.producer}</strong> {shortName(w)} <span className="muted">{w.vintage}</span>
              </span>
              <span className="pick-detail cellar">{bottles(w.qty)} · {stockedAt(w).map((l) => `${placeName(l)} ${stock(w, l)}`).join(" · ")}</span>
            </button>
          ))}
          {results.length === 0 && <p className="muted small">No wines with bottles in stock match.</p>}
        </div>
      )}
    </div>
  );
}

function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="field">
      <span>{text}</span>
      {children}
    </div>
  );
}

function spotOptions(wine: Wine, loc: Location): (string | null)[] {
  const p = placementOf(wine, loc);
  return [...p.spots.map((s) => s.spot), ...(p.unplaced > 0 ? [null] : [])];
}

/** The spot a line takes bottles from first: the one chosen, else the first listed. */
function lineSpot(wine: Wine | undefined, loc: Location, value: string | null | undefined): string | null {
  if (!wine) return null;
  const xs = spotOptions(wine, loc);
  return value !== undefined && xs.includes(value) ? value : xs[0] ?? null;
}

/** "From which box?" when the bottles at this location are in more than one spot. */
function LineSpot({ wine, loc, value, disabled, onChange }: { wine: Wine; loc: Location; value: string | null; disabled: boolean; onChange: (s: string | null) => void }) {
  const p = placementOf(wine, loc);
  const xs = spotOptions(wine, loc);
  if (xs.length < 2) return null;
  const current = lineSpot(wine, loc, value);
  return (
    <Label text={`From which ${loc === "Home" ? "rack" : "box"} first`}>
      <select value={current ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
        {xs.map((s) => (
          <option key={s ?? ""} value={s ?? ""}>
            {spotName(s)} ({s === null ? p.unplaced : p.spots.find((x) => x.spot === s)?.n})
          </option>
        ))}
      </select>
    </Label>
  );
}