import { Icon } from "../icons";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { config } from "../config";
import { formatPrice, shortName, type Tasting, type Wine } from "../data";
import { adjustBottles, markArrived, setComing, undoArrived } from "../inventory";
import { arriveGroupBuyWines, newlyArrived, unarriveGroupBuyRows } from "../groupbuys";
import { openBottle, undoOpen } from "../history";
import { newestOpenings, noteFor } from "../historymodel";
import { todayIso } from "../notesmodel";
import { activeLocations, isActive, LOCATIONS, placeName, type Location } from "../locations";
import { go, href } from "../router";
import { describeError, useWorkbook } from "../store";
import { bottles, celebrate, FoldCard, metaLine, Modal, ScoreBadge, Stepper, TypeDot, typeColour, typeName, useToast } from "../ui";
import { LogoDialog, ProducerLogo, useLogos } from "../logos";
import { formatHeld, formatPct, heldYears, newestSales, saleMoney } from "../salesmodel";
import { boxColour, colourLabel, comingOf, isSetUp, onOrder, ownedOf, placementOf, sourceKey, sourcesOf, spotName } from "../spots";
import BoxMap from "./BoxMap";
import { NotHere, useBoxFix } from "./BoxFix";
import { MoveSheet, needsBox, NEW_LOOSE, NOTHING_LEARNED, SpotSelect, useFits, useResolveSpot, WhichBox, type BoxPick, type Learned } from "./SpotPicker";
import type { Place } from "../boxfix";
import { lastPurchaseOf, removeBottles, REMOVE_REASONS, undoRemove, type RemoveReason, type RemoveRequest } from "../corrections";
import type { Purchase } from "../purchasemodel";
import { spotHref } from "./Storage";
import { cutText, ReservedTags, ReserveSheet, useHeld } from "./Tastings";
import { freeOf, heldText, type Cut, type Held, type OpenMark, type RsRow } from "../reservemodel";
import { markOpened, restoreReserved, trimReserved, unmarkOpened } from "../reserves";
import { notesForWine, relatedNotes, vintageLabel } from "../winenotes";

type Dialog = null | "open" | "adjust" | "arrived" | "reserve";

/** The wine's remarks under the vintage: up to four lines, then More to read the rest. */
function HeroRemarks({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const p = ref.current;
    if (!p) return;
    // Only measured while folded: that's when the text can run past four lines.
    const check = () => {
      if (!p.classList.contains("open")) setLong(p.scrollHeight > p.clientHeight + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(p);
    return () => ro.disconnect();
  }, [text]);
  return (
    <div className="wd-remarks">
      <p ref={ref} className={open ? "open" : undefined}>{text}</p>
      {(long || open) && (
        <button type="button" className="link wd-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Less ▴" : "More ▾"}
        </button>
      )}
    </div>
  );
}

const money = (n: number | null) => formatPrice(n === null ? null : Math.round(n * 100) / 100, config.currency);

/** Boxes/racks a location's bottles could come from (null = not placed); empty when there's no choice. */
function spotChoices(w: Wine, loc: Location): (string | null)[] {
  const p = placementOf(w, loc);
  const xs: (string | null)[] = [...p.spots.map((s) => s.spot), ...(p.unplaced > 0 ? [null] : [])];
  return xs.length > 1 ? xs : [];
}

/** Where bottles come from unless you choose: the first box/rack listed (also when it's the only one). */
export const firstSpot = (w: Wine, loc: Location): string | null => placementOf(w, loc).spots[0]?.spot ?? null;

export function FromSpot({ w, loc, value, onChange }: { w: Wine; loc: Location; value: string | null; onChange: (s: string | null) => void }) {
  const xs = spotChoices(w, loc);
  if (!xs.length) return null;
  const p = placementOf(w, loc);
  return (
    <label className="field">
      <span>From which {loc === "Home" ? "rack" : "box"}?</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        {xs.map((s) => (
          <option key={s ?? ""} value={s ?? ""}>
            {spotName(s)} ({s === null ? p.unplaced : p.spots.find((x) => x.spot === s)?.n})
          </option>
        ))}
      </select>
    </label>
  );
}

export default function WineDetail({ id }: { id: string }) {
  const { data, putWine, putOpening, removeOpening, putPurchases, putGroupBuys, putReserves } = useWorkbook();
  const toast = useToast();
  const resolveSpot = useResolveSpot();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [more, setMore] = useState(false);
  /** The Move sheet: from a particular spot, or (empty) let it choose. */
  const [moving, setMoving] = useState<{ from?: Place; place?: boolean; n?: number } | null>(null);
  /** "Not here": the box that doesn't have the bottles it's said to. */
  const [notHere, setNotHere] = useState<(Place & { n: number }) | null>(null);
  /** Adjust count opened from Not here: that many fewer, from that box. */
  const [fewer, setFewer] = useState<(Place & { n: number }) | null>(null);
  const fixBottles = useBoxFix();
  const [justOpened, setJustOpened] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  const logos = useLogos();
  const held = useHeld().get(id);

  const wine = data.wines.find((w) => w.wineId === id);
  // This wine's notes and other vintages (the same matching as the Wine list sheet and note pages),
  // and the producer's other wines. Worked out once per wine, not on every tap: it reads every note.
  const notes = useMemo(
    () => (wine ? { ...notesForWine(wine, data.tastings, data.wines), related: relatedNotes(wine, data.tastings, data.wines) } : null),
    [wine, data.tastings, data.wines],
  );
  const opened = useMemo(() => newestOpenings(data.history.filter((o) => o.wineId === id)), [data.history, id]);
  const sold = useMemo(() => newestSales(data.sales.filter((s) => s.wineId === id)), [data.sales, id]);
  if (!wine || !notes) {
    return (
      <section className="card">
        <p>Wine {id} wasn't found.</p>
        <a href={href("cellar")}>← Back to cellar</a>
      </section>
    );
  }

  const itemId = data.file.id;
  const hasLocations = wine.kc !== null && wine.home !== null;
  const at = (l: Location) => (l === "Home" ? wine.home ?? 0 : wine.kc ?? 0);
  const stocked = LOCATIONS.filter((l) => at(l) > 0);
  /** Bottles on the way, and whether nothing else is left: Mark arrived then takes Open's place. */
  const way = comingOf(wine);
  const allComing = way > 0 && ownedOf(wine) === way;
  /** Bottles not reserved for a tasting. */
  const free = freeOf(wine, held);

  /**
   * After bottles leave: tastings give up what's now more than you have, or (opened
   * for one) the bottle is noted on that tasting as opened. Returns the rows to show,
   * what changed (for Undo) and a sentence for the message.
   */
  async function trimFor(w: Wine, forId: string | null, openId: string | null = null): Promise<{ rows: RsRow[] | null; cuts: Cut[]; marked: OpenMark[]; text: string }> {
    const none = { rows: null, cuts: [] as Cut[], marked: [] as OpenMark[], text: "" };
    if (!held) return none;
    try {
      if (forId) {
        const m = await markOpened(itemId, [{ tastingId: forId, wineId: id, openId }]);
        return { ...none, rows: m.rows, marked: m.marked };
      }
      if (held.total <= w.qty) return none;
      const r = await trimReserved(itemId, [{ wineId: id, keep: w.qty }]);
      const lines = cutText(r.cuts, data.reserved, w);
      return { ...none, rows: r.rows, cuts: r.cuts, text: lines.length ? ` ${lines.join(". ")}.` : "" };
    } catch (e) {
      return { ...none, text: ` The reserved bottles couldn't be updated: ${describeError(e)}` };
    }
  }
  /** Undo: the bottles go back on their tastings. */
  const putBack = async (t: { cuts: Cut[]; marked: OpenMark[] }) => {
    if (t.cuts.length) putReserves(await restoreReserved(itemId, t.cuts));
    if (t.marked.length) putReserves(await unmarkOpened(itemId, t.marked));
  };

  /** Runs a write, updates the app, and offers Undo when possible. */
  async function act(op: () => Promise<Wine>, message: string | (() => string), undo?: () => Promise<Wine>) {
    setBusy(true);
    try {
      const w = await op();
      putWine(w);
      setDialog(null);
      toast({
        text: typeof message === "string" ? message : message(),
        action: undo && {
          label: "Undo",
          run: async () => {
            try {
              putWine(await undo());
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  /** Bottles that weren't opened or sold: off the count, into the adjustments log, with Undo. */
  const remove = async (r: RemoveRequest) => {
    setBusy(true);
    try {
      const res = await removeBottles(itemId, id, r);
      const t = await trimFor(res.wine, null);
      putWine(res.wine);
      if (t.rows) putReserves(t.rows);
      if (res.purchases) putPurchases(res.purchases);
      setDialog(null);
      const what = `Removed ${bottles(r.n)} from ${r.loc}`;
      toast({
        text: res.logError
          ? `${what}, but the change couldn't be recorded: ${describeError(res.logError)}`
          : `${what}${res.purchaseId ? " and from your purchases" : ""}.${t.text}`,
        error: !!res.logError,
        action: {
          label: "Undo",
          run: async () => {
            try {
              const u = await undoRemove(itemId, id, r, res);
              putWine(u.wine);
              if (u.purchases) putPurchases(u.purchases);
              await putBack(t);
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  const open = async (l: Location, date: string, occasion: string, spot: string | null, forId: string | null) => {
    setBusy(true);
    try {
      const res = await openBottle(itemId, id, l, { date, occasion, spot });
      const t = await trimFor(res.wine, forId, res.opening?.openId ?? null);
      const forName = forId ? held?.by.find((b) => b.id === forId)?.name : undefined;
      putWine(res.wine);
      if (t.rows) putReserves(t.rows);
      if (res.opening) putOpening(res.opening);
      setJustOpened(true);
      setDialog(null);
      celebrate("pour");
      const openId = res.opening?.openId ?? null;
      toast({
        text: res.logError
          ? `Opened a bottle from ${placeName(l)}, but it couldn't be added to the bottle history: ${describeError(res.logError)}`
          : `Opened a bottle from ${placeName(l)}${forName ? ` for ${forName}` : ""}. Enjoy!${t.text}`,
        error: !!res.logError,
        action: {
          label: "Undo",
          run: async () => {
            try {
              putWine(await undoOpen(itemId, id, l, openId, spot));
              if (openId) removeOpening(openId);
              await putBack(t);
              setJustOpened(false);
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  };


  const { linked, likely, otherVintages, otherAverage, related } = notes;
  const scores = [...linked, ...likely].map((t) => t.score).filter((x): x is number => x !== null);
  const best = scores.length ? { score: Math.max(...scores), of: scores.length } : null;
  const producerNotes = related.sameProducer.reduce((s, g) => s + g.notes.length, 0);

  const showWhere = hasLocations && wine.qty > 0 && !!(isSetUp(data.layout, "K Cellars") || isSetUp(data.layout, "Home") || wine.kcSpots || wine.homeSpots);

  /** Ordered on top of the ones here. */
  const wayRow = wine.status !== "NYA" && wine.coming > 0 && (
    <div className="where-row where-way">
      <span><Icon name="truck" /> On the way</span>
      <b>{wine.coming}</b>
      <button className="small" disabled={busy} onClick={() => setDialog("arrived")}>Arrived</button>
    </div>
  );

  return (
    <>
      <a className="back" href={href("cellar")}>← Cellar</a>

      <section
        className="card wd-hero"
        style={{ "--tc": typeColour(wine.type) ?? "var(--accent)", viewTransitionName: "wine-hero" } as CSSProperties}
      >
        <div className="detail-head">
          <button
            type="button"
            className="logo-button"
            onClick={() => setLogoOpen(true)}
            disabled={!wine.producer}
            aria-label={logos.get(wine.producer) ? "Change the producer's logo" : "Add a logo for this producer"}
            title={logos.get(wine.producer) ? "Change logo" : "Add logo"}
          >
            <ProducerLogo producer={wine.producer} size="large" type={wine.type} />
            {wine.producer && !logos.get(wine.producer) && <span className="logo-button-label">+ Logo</span>}
          </button>
          <div>
            <div className="wc-top">
              <TypeDot type={wine.type} />
              <span className="wc-producer">{wine.producer}</span>
            </div>
            <h2 className="detail-title">{shortName(wine)}</h2>
            <div className="wc-meta">{metaLine([typeName(wine.type), wine.location, wine.region, wine.country])}</div>
          </div>
        </div>
        <div className="wd-hero-foot">
          <span className="wd-vintage">{wine.vintage ?? "NV"}</span>
          {best && (
            <span className="wd-best">
              <ScoreBadge score={best.score} size="lg" label={`Best score ${best.score}`} />
              <span className="muted small">{best.of === 1 ? "your note" : `best of ${best.of}`}</span>
            </span>
          )}
        </div>
        {wine.status === "NYA" && <span className="badge">Not yet arrived</span>}
        {wine.remarks && <HeroRemarks key={id} text={wine.remarks} />}
      </section>

      {logoOpen && wine.producer && (
        <LogoDialog producer={wine.producer} onClose={() => setLogoOpen(false)} />
      )}

      {justOpened && (
        <a className="card prompt-card" href={href(`note/new/wine/${id}`)}>
          <strong><Icon name="pen" /> Write a tasting note</strong>
          <span className="muted">while it's in the glass →</span>
        </a>
      )}

      <section className="card">
        {/* With the boxes listed below, the count is said once, here; otherwise a tile per place that has bottles. */}
        <h2>{showWhere ? bottles(wine.qty) : "Bottles"}</h2>
        {showWhere ? null : hasLocations && wine.qty === 0 ? (
          wine.coming > 0 ? null : <p className="muted">Finished</p>
        ) : hasLocations ? (
          <div className="bottle-split">
            {activeLocations().filter((l, _, all) => at(l) > 0 || all.every((x) => at(x) === 0)).map((l) => (
              <div key={l} className="bottle-loc">
                <div className="stat-value">{at(l)}</div>
                <div className="muted">{placeName(l)}</div>
              </div>
            ))}
          </div>
        ) : (
          <p>
            {bottles(wine.qty)}. Add <strong>Qty K Cellars</strong> and <strong>Qty Home</strong> columns to the
            Inventory table to track bottles by location.
          </p>
        )}
        {held && (
          <div className="ws-tags held-tags">
            <ReservedTags wine={wine} />
            <span className="ws-tag">{free} free</span>
          </div>
        )}
        {showWhere && (
          <div className="where">
            {sourcesOf(wine).map((s) => (
              <div className="where-row" key={sourceKey(s)}>
                <a href={spotHref(s.loc, s.spot)}>
                  {placeName(s.loc)} ·{" "}
                  {s.loc === "K Cellars" && boxColour(data.layout, s.spot) && (
                    <i className={`paint-dot bx-${boxColour(data.layout, s.spot)}`} title={colourLabel(boxColour(data.layout, s.spot))} aria-hidden="true" />
                  )}{" "}
                  <strong>{spotName(s.spot)}</strong>
                </a>
                <b>{s.n}</b>
                {s.spot === null && isSetUp(data.layout, s.loc) ? (
                  <button className="small" disabled={busy} onClick={() => setMoving({ from: s, place: true })}>Place</button>
                ) : (
                  <>
                    {s.spot !== null && !onOrder(wine) && <button className="link small nh" disabled={busy} onClick={() => setNotHere(s)}>Not here</button>}
                    <button className="small" disabled={busy} onClick={() => setMoving({ from: s })}>Move</button>
                  </>
                )}
              </div>
            ))}
            {wayRow}
            {/* The map only when asked for: tap "Map" to see the box (or rack) lit up. */}
            {sourcesOf(wine).some((s) => s.spot !== null && isSetUp(data.layout, s.loc)) && (
              <details className="wd-map">
                <summary>Map</summary>
                {LOCATIONS.map((l) => (
                  <BoxMap key={l} layout={data.layout} loc={l} lit={sourcesOf(wine).filter((s) => s.loc === l && s.spot !== null).map((s) => ({ spot: s.spot! }))} />
                ))}
              </details>
            )}
          </div>
        )}
        {!showWhere && wayRow}
        {/* Kept at the bottom of the screen: the main action, Sell, and the rest under More. */}
        <div className="wine-bar">
          {/* Phones: this bar takes the tab dock's place, so it carries the way back. */}
          <a className="wine-bar-back" href={href("cellar")} aria-label="Back to the Cellar" title="Back to the Cellar">←</a>
          {/* Bottles that haven't arrived can be sold, but not drunk: Mark arrived takes Open's place. */}
          {allComing ? (
            <button className="primary" disabled={busy} onClick={() => setDialog("arrived")}>✓ Mark arrived</button>
          ) : (
            <button className="primary" disabled={!hasLocations || busy || stocked.length === 0} onClick={() => setDialog("open")}><Icon name="glass" /> Open a bottle</button>
          )}
          {data.prefs.features.selling && <button disabled={!hasLocations || busy || stocked.length === 0} onClick={() => go(`sell/${id}/wine`)}><Icon name="coin" /> Sell</button>}
          <div className="more-wrap">
            <button aria-expanded={more} aria-haspopup="menu" onClick={() => setMore((m) => !m)}>⋯ More</button>
            {more && (
              <div className="more-menu" role="menu" onClick={() => setMore(false)}>
                <button role="menuitem" disabled={busy} onClick={() => go(`purchase/wine/${id}`)}>＋ Add bottles</button>
                <button role="menuitem" disabled={!hasLocations || busy} onClick={() => { setFewer(null); setDialog("adjust"); }}>± Adjust count</button>
                <button role="menuitem" disabled={!hasLocations || busy || stocked.length === 0} onClick={() => setMoving({})}><Icon name="move" /> Move</button>
                {data.prefs.features.reserving && <button role="menuitem" disabled={busy || wine.qty === 0} onClick={() => setDialog("reserve")}><Icon name="lock" /> Reserve</button>}
                <button role="menuitem" onClick={() => go(`edit/${id}`)}><Icon name="edit" /> Edit details</button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Folded to one line, like Settings, so the notes come up sooner. */}
      <FoldCard
        title="Details"
        summary={[
          wine.varietal?.split(",")[0]?.trim(),
          wine.alcohol !== null ? `${wine.alcohol}%` : null,
          wine.price !== null ? formatPrice(wine.price, config.currency) : null,
          wine.source,
          wine.yearPurchased,
        ].filter(Boolean).join(" · ") || "Producer, wine, place, grape…"}
      >
        <div className="set-fold-extra">
          <span />
          <button className="link" onClick={() => go(`edit/${id}`)}>Edit</button>
        </div>
        <dl className="facts">
          <Fact label="Producer" value={wine.producer} />
          <Fact label="Wine" value={wine.name} />
          <Fact label="Vintage" value={wine.vintage} />
          <Fact label="Country" value={wine.country} />
          <Fact label="Region" value={wine.region} />
          <Fact label="Location" value={wine.location} />
          <Fact label="Varietal" value={wine.varietal} />
          <Fact label="Blend" value={wine.blend} />
          <Fact label="Alcohol" value={wine.alcohol !== null ? `${wine.alcohol}%` : null} />
          <Fact label="Price" value={formatPrice(wine.price, config.currency)} />
          <Fact label="Source" value={wine.source} />
          <Fact label="Year purchased" value={wine.yearPurchased} />
          <Fact label="Wine ID" value={wine.wineId} />
        </dl>
      </FoldCard>

      {opened.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Opened ({opened.length})</h2>
            <a href={href("history")}>All history →</a>
          </div>
          <ul className="history-mini">
            {opened.map((o) => {
              const note = noteFor(o, data.tastings);
              return (
                <li key={o.openId}>
                  <span>{formatDay(o.date)}</span>
                  <span className="muted">{[o.from, o.occasion].filter(Boolean).join(" · ")}</span>
                  {note && <a href={href(`note/${note.tastingId}`)}>Note{note.score ? ` · ${note.score}` : ""}</a>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {sold.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Sold ({sold.reduce((n, s) => n + s.bottles, 0)})</h2>
            <a href={href("sales")}>All sales →</a>
          </div>
          <ul className="history-mini">
            {sold.map((s) => {
              const m = saleMoney(s);
              return (
                <li key={s.saleId}>
                  <span>{formatDay(s.date)}</span>
                  <span>
                    {bottles(s.bottles)} at {money(s.salePrice)}
                    {m.pct !== null && <span className="muted"> ({formatPct(m.pct)})</span>}
                  </span>
                  <span className="muted">
                    {[s.buyer, heldYears(s) !== null ? `kept ${formatHeld(heldYears(s)).toLowerCase()}` : null].filter(Boolean).join(" · ")}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Tasting notes ({linked.length + likely.length})</h2>
          <button onClick={() => go(`note/new/wine/${id}`)}><Icon name="pen" /> Write a note</button>
        </div>
        {linked.length + likely.length === 0 && <p className="muted">No tasting notes for this wine yet.</p>}
        {linked.map((t) => (
          <TastingRow key={t.tastingId} t={t} />
        ))}
        {likely.length > 0 && (
          <>
            <p className="muted small">Probably this wine:</p>
            {likely.map((t) => (
              <TastingRow key={t.tastingId} t={t} />
            ))}
          </>
        )}
      </section>

      {(otherVintages.length > 0 || related.sameProducer.length > 0) && (
        <section className="card wd-related">
          {otherVintages.length > 0 && (
            <details className="wd-fold">
              <summary>
                <strong>Other vintages</strong>
                <span className="muted small">
                  {otherVintages.length} note{otherVintages.length === 1 ? "" : "s"}
                  {otherAverage !== null ? ` · avg ${otherAverage}` : ""}
                </span>
              </summary>
              <div className="wd-rel-list">
                {otherVintages.map((t) => (
                  <a key={t.tastingId} className="wd-rel-row" href={href(`note/${t.tastingId}`)}>
                    <span className="wd-rel-vintage">{vintageLabel(t)}</span>
                    <ScoreBadge score={t.score} size="sm" />
                    <span className="muted small">{t.dateTasted ?? t.yearTasted ?? ""}</span>
                  </a>
                ))}
              </div>
            </details>
          )}
          {related.sameProducer.length > 0 && (
            <details className="wd-fold">
              <summary>
                <strong>More from {wine.producer}</strong>
                <span className="muted small">{producerNotes} note{producerNotes === 1 ? "" : "s"}</span>
              </summary>
              <div className="wd-rel-list">
                {related.sameProducer.map((g) => (
                  <div key={`${g.name}-${g.notes[0]?.tastingId}`} className="wd-rel-group">
                    <span className="wd-rel-name"><TypeDot type={g.type} /> {g.name}</span>
                    <span className="wd-rel-chips">
                      {g.notes.map((t) => (
                        <a key={t.tastingId} className="chip-btn wd-rel-chip" href={href(`note/${t.tastingId}`)}>
                          {vintageLabel(t)} · <strong>{t.score ?? "–"}</strong>
                        </a>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      {dialog === "open" && (
        <OpenDialog
          wine={wine}
          stocked={stocked}
          at={at}
          busy={busy}
          firstTime={!data.hasHistory}
          held={held}
          free={free}
          onClose={() => setDialog(null)}
          onOpen={(l, date, occasion, spot, forId) => void open(l, date, occasion, spot, forId)}
        />
      )}

      {dialog === "reserve" && <ReserveSheet wine={wine} onClose={() => setDialog(null)} />}

      {dialog === "adjust" && (
        <AdjustDialog
          wine={wine}
          at={at}
          busy={busy}
          lastPurchase={lastPurchaseOf(data.purchases, id)}
          start={fewer}
          onClose={() => setDialog(null)}
          onRemove={(r) => void remove(r)}
          onSay={async (place, n, what, occasion) => {
            setBusy(true);
            try {
              await fixBottles(place, [{ wineId: id, n, what, occasion }], place.spot === null ? placeName(place.loc) : spotName(place.spot));
              setDialog(null);
            } catch (e) {
              toast({ text: describeError(e), error: true });
            } finally {
              setBusy(false);
            }
          }}
          onComing={(n) => {
            const was = wine.coming;
            void act(() => setComing(itemId, id, n), n ? `${n} on the way now.` : "None on the way now.", () => setComing(itemId, id, was));
          }}
          onFound={(l, n, chosen, learn) => {
            let spot: string | null = null;
            let learned = NOTHING_LEARNED;
            return act(
              async () => {
                spot = await resolveSpot(chosen);
                const w = await adjustBottles(itemId, id, { [l]: n }, { [l]: { to: spot } });
                learned = await learn();
                return w;
              },
              () => `Found ${bottles(n)} at ${placeName(l)}.${learned.note}`,
              async () => {
                const w = await adjustBottles(itemId, id, { [l]: -n }, { [l]: { from: spot } });
                await learned.undo();
                return w;
              },
            );
          }}
        />
      )}

      {notHere && (
        <NotHere
          wineId={id}
          at={{ loc: notHere.loc, spot: notHere.spot }}
          have={notHere.n}
          onClose={() => setNotHere(null)}
          onMove={(n) => {
            setMoving({ from: { loc: notHere.loc, spot: notHere.spot }, n });
            setNotHere(null);
          }}
          onOther={(n) => {
            setFewer({ ...notHere, n });
            setNotHere(null);
            setDialog("adjust");
          }}
        />
      )}

      {moving && (
        <MoveSheet
          wines={[wine]}
          from={moving.from}
          n={moving.n}
          // Found in another box: usually at the same place.
          to={(moving.place || moving.n) && moving.from ? { loc: moving.from.loc } : undefined}
          title={moving.place ? "Place bottles" : undefined}
          onClose={() => setMoving(null)}
        />
      )}

      {dialog === "arrived" && (
        <ArrivedDialog
          wine={wine}
          busy={busy}
          onClose={() => setDialog(null)}
          onSave={(l, chosen, n, learn) => {
            let learned = NOTHING_LEARNED;
            const before = { ...wine };
            const left = way - n;
            const gbBefore = data.groupBuys;
            let ticked: string[] = [];
            void act(
              async () => {
                const w = await markArrived(itemId, id, l, await resolveSpot(chosen), n);
                celebrate("arrive");
                // Its Group Buy line (if you bought it in one) has arrived too.
                await arriveGroupBuyWines(itemId, [{ wineId: id, n, left }]).then((rows) => {
                  if (!rows) return;
                  putGroupBuys(rows);
                  ticked = newlyArrived(gbBefore, rows);
                }, () => {});
                learned = await learn();
                return w;
              },
              () => (left > 0 ? `${bottles(n)} arrived at ${placeName(l)}. ${left} still on the way.` : `Marked as arrived at ${placeName(l)}.`) + learned.note,
              async () => {
                if (ticked.length) putGroupBuys(await unarriveGroupBuyRows(itemId, ticked));
                await learned.undo();
                return undoArrived(itemId, before);
              },
            );
          }}
        />
      )}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="fact-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function TastingRow({ t }: { t: Tasting }) {
  return (
    <a className="tasting-row note-link" href={href(`note/${t.tastingId}`)}>
      <div className="tasting-meta">
        <ScoreBadge score={t.score} size="sm" />
        <span className="muted">{t.dateTasted ?? t.yearTasted}</span>
        {t.source && <span className="muted">· {t.source}</span>}
      </div>
      {t.nose && <p className="tasting-text"><span className="muted">Nose:</span> {t.nose}</p>}
      {t.taste && t.taste !== t.nose && <p className="tasting-text"><span className="muted">Palate:</span> {t.taste}</p>}
      {t.note && <p className="tasting-text">{t.note}</p>}
    </a>
  );
}

function OpenDialog({
  wine,
  stocked,
  at,
  busy,
  firstTime,
  held,
  free,
  onClose,
  onOpen,
}: {
  wine: Wine;
  stocked: Location[];
  at: (l: Location) => number;
  busy: boolean;
  firstTime: boolean;
  held: Held | undefined;
  free: number;
  onClose: () => void;
  onOpen: (l: Location, date: string, occasion: string, spot: string | null, forId: string | null) => void;
}) {
  const [from, setFrom] = useState<Location>(stocked.includes("Home") ? "Home" : stocked[0]);
  const [spot, setSpot] = useState<string | null>(() => firstSpot(wine, from));
  const [date, setDate] = useState(todayIso());
  const [occasion, setOccasion] = useState("");
  /** Opening it for one of its tastings (that tasting gives up the bottle). */
  const [forId, setForId] = useState<string | null>(null);
  const allHeld = !!held && free === 0;
  /** The tasting's name goes in the occasion. */
  const occ = (name: string) => (occasion.trim() ? `${name} · ${occasion.trim()}` : name);
  const forName = held?.by.find((b) => b.id === forId)?.name;
  return (
    <Modal title="Open a bottle" onClose={onClose}>
      {stocked.length > 1 ? (
        <div className="seg">
          {stocked.map((l) => (
            <button
              key={l}
              className={l === from ? "on" : ""}
              onClick={() => {
                setFrom(l);
                setSpot(firstSpot(wine, l));
              }}
            >
              {placeName(l)} ({at(l)})
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">From {placeName(from)} ({bottles(at(from))})</p>
      )}
      <FromSpot w={wine} loc={from} value={spot} onChange={setSpot} />
      <label className="field">
        <span>Date</span>
        <input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value || todayIso())} />
      </label>
      <label className="field">
        <span>Occasion or company (optional)</span>
        <input
          type="text"
          value={occasion}
          placeholder="e.g. Dinner with friends, Anniversary"
          onChange={(e) => setOccasion(e.target.value)}
        />
      </label>
      {held && !allHeld && (
        <div className="field">
          <span>For a tasting</span>
          <div className="chips" role="radiogroup" aria-label="For a tasting">
            {held.by.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={forId === b.id} className={forId === b.id ? "chip-btn on" : "chip-btn"} onClick={() => setForId(forId === b.id ? null : b.id)}>
                <Icon name="lock" /> {b.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {allHeld && (
        <p className="rs-warn">
          <Icon name="lock" /> {wine.qty === 1 ? "This bottle is" : wine.qty === 2 ? "Both bottles are" : `All ${wine.qty} bottles are`} reserved for {heldText(held)}.
        </p>
      )}
      {firstTime && (
        <p className="muted small">This first bottle also adds an "Opened" sheet to your workbook to keep the history.</p>
      )}
      <div className="actions">
        {allHeld ? (
          <>
            {held.by.map((b, i) => (
              <button key={b.id} className={i === 0 ? "primary" : ""} disabled={busy} onClick={() => onOpen(from, date, occ(b.name), spot, b.id)}>
                {busy ? "Saving…" : <><Icon name="glass" /> Open for {b.name}</>}
              </button>
            ))}
            <button disabled={busy} onClick={() => onOpen(from, date, occasion, spot, null)}>Open anyway</button>
            <button className="link" disabled={busy} onClick={onClose}>Cancel</button>
          </>
        ) : (
          <button className="primary" disabled={busy} onClick={() => onOpen(from, date, forName ? occ(forName) : occasion, spot, forName ? forId : null)}>
            {busy ? "Saving…" : <><Icon name="glass" /> {forName ? `Open for ${forName}` : `Open from ${placeName(from)}`}</>}
          </button>
        )}
      </div>
    </Modal>
  );
}

export function formatDay(iso: string | null): string {
  if (!iso) return "No date";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Why there are fewer: the same answers as Not here, and the ones only a correction needs. None is picked for you. */
type Why = "lost" | "opened" | RemoveReason;
const whys = (from: string | null): { key: Why; label: string }[] => [
  // Already in no box: there's nothing to change.
  ...(from === null ? [] : [{ key: "lost" as const, label: "Can't find it" }]),
  { key: "opened", label: "Opened" },
  ...REMOVE_REASONS,
];

/**
 * ± Adjust count: the right number at K Cellars or Home. Fewer asks why (and can take a
 * mistake off its purchase); more is bottles found, not bought (+ Add bottles records a purchase).
 */
function AdjustDialog({
  wine, at, busy, lastPurchase, start, onClose, onRemove, onSay, onFound, onComing,
}: {
  wine: Wine;
  at: (l: Location) => number;
  busy: boolean;
  lastPurchase: Purchase | null;
  /** Opened from Not here: that many fewer, from that box. */
  start: (Place & { n: number }) | null;
  onClose: () => void;
  onRemove: (r: RemoveRequest) => void;
  /** Can't be found (stays counted, in no box) or opened. */
  onSay: (at: Place, n: number, what: "lost" | "opened", occasion: string) => void;
  onFound: (l: Location, n: number, spot: BoxPick, learn: () => Promise<Learned>) => void;
  /** The number on the way was wrong (an order came up short, or was cancelled). */
  onComing: (n: number) => void;
}) {
  const [way, setWay] = useState<number | null>(null);
  const [loc, setLoc] = useState<Location>(() => start?.loc ?? LOCATIONS.find((l) => at(l) > 0) ?? LOCATIONS[0]);
  const now = at(loc);
  const [target, setTarget] = useState(now - (start?.n ?? 0));
  const [from, setFrom] = useState<string | null>(() => (start ? start.spot : firstSpot(wine, loc)));
  const [to, setTo] = useState<BoxPick>(undefined);
  const [ask, setAsk] = useState(false);
  const fits = useFits();
  const { data } = useWorkbook();
  const [picked, setPicked] = useState<Why | null>(null);
  const [unsaid, setUnsaid] = useState(false);
  const [note, setNote] = useState("");
  const [fixPurchase, setFixPurchase] = useState(true);
  // Fewer: no more than the chosen box (or the not-placed bottles) holds.
  const p = placementOf(wine, loc);
  const holds = (sp: string | null) => (sp === null ? (p.spots.length && p.unplaced > 0 ? p.unplaced : now) : p.spots.find((x) => x.spot === sp)?.n ?? now);
  const min = Math.max(0, now - holds(from));
  const diff = target - now;
  const reasons = whys(from);
  const why = reasons.find((r) => r.key === picked)?.key ?? null;
  const going = [{ w: wine, n: diff }];
  const found = (pick: BoxPick) => {
    if (needsBox(data.layout, loc, pick)) return setAsk(true);
    onFound(loc, diff, pick, () => fits.learn([{ loc, spot: pick, going }]));
  };
  const save = () => {
    if (way !== null) return onComing(way);
    if (diff > 0) return found(to);
    if (why === null) return setUnsaid(true);
    if (why === "lost" || why === "opened") return onSay({ loc, spot: from }, -diff, why, note);
    onRemove({ loc, n: -diff, spot: from, reason: why, note, purchase: why === "mistake" && fixPurchase ? lastPurchase : null });
  };
  const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" });
  const pickLoc = (l: Location) => {
    setLoc(l);
    setTarget(at(l));
    setFrom(firstSpot(wine, l));
    setTo(undefined);
    setAsk(false);
  };
  const pickFrom = (sp: string | null) => {
    setFrom(sp);
    setTarget((t) => Math.max(t, now - holds(sp)));
  };
  return (
    <Modal title="Adjust count" onClose={onClose} top>
      <div className="seg">
        {activeLocations().map((l) => (
          <button key={l} className={way === null && l === loc ? "on" : ""} onClick={() => { setWay(null); pickLoc(l); }}>
            {placeName(l)} ({at(l)})
          </button>
        ))}
        {wine.coming > 0 && (
          <button className={way !== null ? "on" : ""} onClick={() => { pickLoc(loc); setWay(wine.coming); }}>On the way ({wine.coming})</button>
        )}
      </div>
      <div className="adj-row">
        <span>Should be</span>
        {way !== null ? <Stepper value={way} min={0} max={wine.coming + 48} onChange={setWay} /> : <Stepper value={target} min={min} max={now + 48} onChange={setTarget} />}
      </div>
      {diff < 0 && (
        <>
          <FromSpot w={wine} loc={loc} value={from} onChange={pickFrom} />
          <p className="muted small adj-why">{-diff} fewer, because:</p>
          <div className="seg rm-reasons" role="radiogroup" aria-label="Why">
            {reasons.map((r) => (
              <button key={r.key} type="button" role="radio" aria-checked={why === r.key} className={why === r.key ? "on" : ""} onClick={() => { setPicked(r.key); setUnsaid(false); }}>
                {r.label}
              </button>
            ))}
          </div>
          {unsaid && <p className="form-errors" role="alert">Say why first.</p>}
          {why === "mistake" && lastPurchase?.date && (
            <label className="switch rm-purchase">
              <input type="checkbox" checked={fixPurchase} onChange={(e) => setFixPurchase(e.target.checked)} /> Also take {diff === -1 ? "it" : "them"} off
              your purchase on {fmtDay(lastPurchase.date)}{lastPurchase.source ? ` (${lastPurchase.source})` : ""}
            </label>
          )}
          {why !== null && why !== "lost" && (
            <label className="field">
              <span>{why === "opened" ? "Occasion or company (optional)" : "Note (optional)"}</span>
              <input value={note} placeholder={why === "gift" ? "Who to" : why === "broken" ? "What happened" : ""} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
        </>
      )}
      {diff > 0 && (
        <>
          <p className="muted small adj-why">{diff} found (not a purchase)</p>
          <SpotSelect loc={loc} value={to} onChange={setTo} ask={ask} going={going} fits={fits} />
          {ask && to === undefined && <WhichBox loc={loc} busy={busy} onSkip={() => found(null)} />}
        </>
      )}
      <div className="actions">
        <button
          className="primary"
          disabled={busy || (way !== null ? way === wine.coming : diff === 0)}
          onClick={save}
        >
          {busy ? "Saving…"
            : diff < 0 && why === "lost" ? `Keep counting ${-diff === 1 ? "it" : "them"}, not placed`
            : diff < 0 ? `Take off ${bottles(-diff)}`
            : diff > 0 ? `Add ${bottles(diff)}`
            : "Save"}
        </button>
      </div>
    </Modal>
  );
}

function ArrivedDialog({
  wine, busy, onClose, onSave,
}: { wine: Wine; busy: boolean; onClose: () => void; onSave: (l: Location, spot: BoxPick, n: number, learn: () => Promise<Learned>) => void }) {
  const { data } = useWorkbook();
  const fits = useFits();
  const [ask, setAsk] = useState(false);
  const way = comingOf(wine);
  const [n, setN] = useState(way);
  const [loc, setLoc] = useState<Location>(isActive("K Cellars") && ((wine.kc ?? 0) > 0 || !isActive("Home")) ? "K Cellars" : "Home");
  const [spot, setSpot] = useState<BoxPick>(undefined);
  const going = [{ w: wine, n }];
  const save = (pick: BoxPick) => {
    if (needsBox(data.layout, loc, pick)) return setAsk(true);
    onSave(loc, pick, n, () => fits.learn([{ loc, spot: pick, going }]));
  };
  return (
    <Modal title="Where did the bottles go?" onClose={onClose}>
      {way > 1 && (
        <div className="adj-row">
          <span>How many came</span>
          <Stepper value={n} min={1} max={way} onChange={setN} />
        </div>
      )}
      <div className="seg">
        {activeLocations().map((l) => (
          <button
            key={l}
            className={l === loc ? "on" : ""}
            onClick={() => {
              setLoc(l);
              setSpot(undefined);
              setAsk(false);
            }}
          >
            {placeName(l)}
          </button>
        ))}
      </div>
      <SpotSelect loc={loc} value={spot} onChange={setSpot} ask={ask} going={going} fits={fits} />
      {ask && spot === undefined && <WhichBox loc={loc} busy={busy} onSkip={() => save(null)} />}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => save(spot)}>
          {busy ? "Saving…" : `✓ ${n < way ? `${n} of ${way} arrived` : "Arrived"} at ${placeName(loc)}${spot && spot !== NEW_LOOSE ? ` · ${spot}` : ""}`}
        </button>
      </div>
    </Modal>
  );
}
