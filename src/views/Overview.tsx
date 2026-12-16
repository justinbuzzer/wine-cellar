import { Icon, type IconName } from "../icons";
import { useEffect, useMemo, useState } from "react";
import { config } from "../config";
import { formatPrice } from "../data";
import { activeLocations, placeName, type Location } from "../locations";
import { useLogos } from "../logos";
import { producerGroups } from "../producers";
import { todayIso } from "../notesmodel";
import { cellarStats, drinkingStats, MIN_NOTES, noteStats, regionLabel, topN, type Bar } from "../overview";
import { showInNotes } from "./Notes";
import { go, href } from "../router";
import { useWorkbook } from "../store";
import { readPastStocktakes, useStocktake } from "../stocktake";
import { isNya } from "../stocktakemodel";
import { localToday, reservations, tastingDay, tastingTitle } from "../reservemodel";
import { columnLetters, drawnRows, hasGrid } from "../spots";
import { monthsBetween } from "../prefs";

import { FoldCard, TypeDot, typeColour } from "../ui";
import { TYPE_ORDER, typeLabel } from "../winelist";
import { showInCellar } from "./Cellar";
import { Columns } from "../charts";
import { formatPct, salesByMonth, salesTotals } from "../salesmodel";
import { monthName, purchasesByMonth, purchaseTotals } from "../purchasemodel";
import type { MonthBar } from "../overview";

const money = (n: number) => formatPrice(n, config.currency);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** The bubble for a tapped month: "Oct 2026 · 3 bottles · S$420". */
const monthDetail = (verb: string) => (b: MonthBar | { key: string; value: number; money?: number }) =>
  `${monthName(b.key)} · ${b.value ? `${plural(b.value, "bottle")} ${verb}${b.money ? ` · ${money(Math.round(b.money))}` : ""}` : `nothing ${verb}`}`;

/** Date of your last stocktake ("YYYY-MM-DD"; null: none yet). Read once per visit. */
let lastStocktake: string | null | undefined;

const dayMs = 86_400_000;
const daysUntil = (iso: string, today: string) => Math.round((Date.parse(`${iso}T00:00:00`) - Date.parse(`${today}T00:00:00`)) / dayMs);

interface Todo {
  icon: IconName;
  text: string;
  go: string;
  to: string;
  /** Needs doing soon (shown in gold). */
  due?: boolean;
}

/**
 * What needs you, in one card: wines on their way, a tasting coming up (its pull list),
 * draft notes, a stocktake due or under way, boxes without a colour, producers without a
 * logo. Each line shows only when it applies; the card hides when there's nothing to do.
 */
function ToDo() {
  const { data } = useWorkbook();
  const st = useStocktake();
  const logos = useLogos();
  // The to-do counts producers in the cellar only (Producer logos lists ones only tasted too).
  const groups = useMemo(() => producerGroups(data.wines), [data.wines]);
  const [last, setLast] = useState(lastStocktake);
  useEffect(() => {
    if (last !== undefined) return;
    readPastStocktakes(data.file.id)
      .then((past) => setLast((lastStocktake = past.find((p) => p.date)?.date ?? null)))
      .catch(() => {});
  }, [last, data.file.id]);

  const today = localToday();
  const items: Todo[] = [];
  const onTheWay = data.wines.filter((w) => w.wineId && isNya(w) && w.qty > 0).length;
  if (onTheWay) items.push({ icon: "box", text: `${onTheWay} wine${onTheWay === 1 ? "" : "s"} on the way`, go: "Arrivals", to: "arrivals" });

  // The next tasting within two weeks that still has bottles to fetch.
  const next = !data.prefs.features.reserving ? undefined : reservations(data.reserved)
    .filter((t) => !t.past && t.date && t.date >= today && t.held > 0 && daysUntil(t.date, today) <= 14)
    .sort((x, y) => (x.date ?? "").localeCompare(y.date ?? ""))[0];
  if (next) {
    items.push({
      icon: "glass",
      text: `${tastingTitle(next)}, ${tastingDay(next.date, today)} · ${next.held} bottle${next.held === 1 ? "" : "s"} to pull`,
      go: "Pull list",
      to: `tastings/${encodeURIComponent(next.id)}/pull`,
      due: daysUntil(next.date!, today) <= 2,
    });
  }

  const drafts = data.drafts.length;
  if (drafts) items.push({ icon: "pen", text: `${drafts} draft note${drafts === 1 ? "" : "s"} to finish`, go: "Drafts", to: "notes" });

  const every = data.prefs?.stocktakeMonths ?? 0;
  const since = last ? monthsBetween(last, todayIso()) : null;
  if (!data.prefs.features.stocktake) {
    // Stocktakes are switched off.
  } else if (st) {
    const counted = Object.keys(st.counts).length;
    items.push({ icon: "clipboard", text: `Stocktake under way · ${counted} wine${counted === 1 ? "" : "s"} counted`, go: "Carry on", to: "stocktake" });
  } else if (every > 0 && since !== null && since >= every) {
    items.push({ icon: "clipboard", text: `Stocktake due (last one ${since} month${since === 1 ? "" : "s"} ago)`, go: "Start", to: "stocktake", due: true });
  }

  const l = data.layout;
  const uncoloured = hasGrid(l) ? columnLetters(l.kcCols).flatMap((c) => drawnRows(l).map((r) => `${c}${r}`)).filter((x) => !l.colours?.[x]).length : 0;
  if (uncoloured) items.push({ icon: "palette", text: `${uncoloured} box${uncoloured === 1 ? "" : "es"} without a colour`, go: "Edit layout", to: "settings/storage" });

  const noLogo = logos.status === "loading" ? 0 : groups.filter((g) => !logos.get(g.name)).length;
  if (noLogo) items.push({ icon: "tag", text: `${noLogo} producer${noLogo === 1 ? "" : "s"} without a logo`, go: "Logos", to: "producers" });

  if (!items.length) return null;
  return (
    <section className="card todo">
      <h2>To do</h2>
      {items.map((i) => (
        <a key={i.to} className={`todo-row${i.due ? " due" : ""}`} href={href(i.to)}>
          <span className="todo-icon" aria-hidden="true"><Icon name={i.icon} /></span>
          <span className="todo-text">{i.text}</span>
          <span className="todo-go">{i.go} →</span>
        </a>
      ))}
    </section>
  );
}

export default function Overview() {
  const { data } = useWorkbook();
  const today = todayIso();
  const c = useMemo(() => cellarStats(data.wines, TYPE_ORDER), [data.wines]);
  const d = useMemo(() => drinkingStats(data.history, today), [data.history, today]);
  const n = useMemo(() => noteStats(data.tastings, today), [data.tastings, today]);
  const year = today.slice(0, 4);

  const where: Bar[] = activeLocations().map((l) => ({ key: l, label: placeName(l), value: l === "Home" ? c.home : c.kc }));
  if (c.nyaBottles) where.push({ key: "nya", label: "Not yet arrived", value: c.nyaBottles });
  const types = c.byType.map((b) => ({ ...b, label: typeLabel(b.key === "Other" ? null : b.key) }));
  const mostVintage = [...c.byVintage].sort((a, b) => b.value - a.value)[0];

  const tiles = (
    <div className="stats">
      <Tile label="Bottles" value={c.bottles.toLocaleString()} sub={`${c.wines.toLocaleString()} wines`} />
      <Tile
        label="Cellar value"
        value={money(c.value)}
        sub={c.bottlesWithoutPrice ? `${c.bottlesWithoutPrice} bottles have no price` : "at purchase price"}
      />
      <Tile label={`Opened in ${year}`} value={String(d.thisYear)} sub={`${d.lastYear} last year`} />
      <Tile
        label="Tasting notes"
        value={n.notes.toLocaleString()}
        sub={n.average !== null ? `average score ${n.average}` : undefined}
      />
    </div>
  );

  // A new cellar: the tiles and what to do, not a page of empty charts.
  if (!data.wines.some((w) => w.wineId) && data.tastings.length === 0) {
    return (
      <>
        {tiles}
        <section className="card empty-card">
          <h2>Nothing to sum up yet</h2>
          <p className="muted">This fills in as you add wines and write notes: what you have, what you've opened, your best scores.</p>
          <div className="actions">
            <button className="primary" onClick={() => go("purchase")}>＋ Add wines</button>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {tiles}
      <CellarRing bars={types} />
      <ToDo />


      <div className="ov-grid">
        <FoldCard title="Where" summary={where.map((b) => `${b.label} ${b.value.toLocaleString()}`).join(" · ")}>
          <div className="set-fold-extra">
            <span />
            <a href={href("storage")}><Icon name="box" /> Boxes and racks →</a>
          </div>
          <Bars
            bars={where}
            unit="bottle"
            onPick={(b) => (b.key === "nya" ? showInCellar({ status: "nya" }) : showInCellar({ loc: b.key as Location }))}
          />
        </FoldCard>

        <FoldCard title="By country" summary={top3(c.byCountry)}>
          <Bars
            bars={topN(c.byCountry, 8)}
            unit="bottle"
            onPick={(b) => b.key !== "__other" && b.key !== "Unknown" && showInCellar({ country: b.key })}
          />
        </FoldCard>

        <FoldCard title="By vintage" summary={mostVintage ? `Most from ${mostVintage.label} · ${plural(mostVintage.value, "bottle")}` : undefined}>
          <Bars bars={c.byVintage} unit="bottle" onPick={(b) => showInCellar({ vintage: b.key })} />
        </FoldCard>

        <div className="ov-stack">
          <FoldCard
            title="Bottles opened"
            className="ov-half"
            summary={`${d.thisYear} in ${year}${d.thisYearValue > 0 ? ` · ${money(d.thisYearValue)}` : ""}`}
          >
            <div className="set-fold-extra">
              <span />
              <a href={href("history")}>History →</a>
            </div>
            {data.history.length === 0 ? (
              <p className="muted">
                Nothing opened yet.
              </p>
            ) : (
              <>
                <Columns bars={d.months} compact detail={(b) => monthDetail("opened")(b as MonthBar)} onOpen={(b) => go(`history/${b.key}`)} />
                <p className="muted small">
                  {d.thisYear} bottle{d.thisYear === 1 ? "" : "s"} in {year}
                  {d.thisYearValue > 0 && <>, worth {money(d.thisYearValue)} at purchase price</>}.
                </p>
              </>
            )}
          </FoldCard>
          <PurchasedCard today={today} />
          {data.prefs.features.selling && <SalesCard today={today} />}
        </div>

        <NotesCard n={n} year={year} />
      </div>
    </>
  );
}

/** Bottles by wine colour as a ring, the total counting up as it opens; a colour shows those wines in the Cellar. */
function CellarRing({ bars }: { bars: Bar[] }) {
  const total = bars.reduce((n, b) => n + b.value, 0);
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [k, setK] = useState(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 1100);
      setK(1 - Math.pow(1 - p, 3));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [still]);
  if (!total) return null;
  let at = 0;
  const stops = bars.map((b) => {
    const from = at;
    at += (b.value / total) * 360 * k;
    return `${typeColour(b.key) ?? "var(--muted)"} ${from}deg ${at}deg`;
  });
  return (
    <section className="card ring-card">
      <div className="ring" style={{ background: `conic-gradient(${stops.join(", ")}, var(--chip) ${at}deg 360deg)` }}>
        <div className="ring-hole">
          <span className="ring-n">{Math.round(total * k).toLocaleString()}</span>
          <span className="muted small">bottles</span>
        </div>
      </div>
      <ul className="ring-legend">
        {bars.map((b) => (
          <li key={b.key}>
            <button type="button" className="ring-row" onClick={() => showInCellar({ type: b.key === "Other" ? "" : b.key })}>
              <span className="ring-sw" style={{ background: typeColour(b.key) ?? "var(--muted)" }} />
              <span className="ring-name">{b.label}</span>
              <span className="muted">{b.value.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Red 412 · White 268 · Sparkling 151": the three biggest. */
function top3(bars: Bar[]): string {
  return [...bars]
    .filter((b) => b.key !== "__other")
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)
    .map((b) => `${b.label} ${b.value.toLocaleString()}`)
    .join(" · ");
}

/** Notes this year, and the best-scoring regions, grapes or blends (one list at a time). */
function NotesCard({ n, year }: { n: ReturnType<typeof noteStats>; year: string }) {
  const { data } = useWorkbook();
  const lists = [
    {
      key: "regions",
      label: "Regions",
      bars: n.topRegions,
      pick: (b: Bar) => {
        const t = data.tastings.find((x) => regionLabel(x) === b.key);
        if (t) showInNotes({ country: t.country ?? "", region: t.region ?? "" });
      },
    },
    { key: "grapes", label: "Grapes", bars: n.topSingles, pick: (b: Bar) => showInNotes({ varietal: b.key, kind: "single" }) },
    { key: "blends", label: "Blends", bars: n.topBlends, pick: (b: Bar) => showInNotes({ varietal: b.key, kind: "blend" }) },
  ].filter((l) => l.bars.length > 0);
  const [which, setWhich] = useState("regions");
  const cur = lists.find((l) => l.key === which) ?? lists[0];
  const best = n.topRegions[0];
  return (
    <FoldCard
      title="Tasting notes"
      summary={`${plural(n.thisYear, "note")} in ${year}${best ? ` · best region ${best.label} ${best.value}` : ""}`}
    >
      <p className="muted small">
        {n.thisYear} note{n.thisYear === 1 ? "" : "s"} in {year}.{" "}
        <a href={href("notes")}>Search notes →</a>
      </p>
      {cur && (
        <>
          <h3 className="ov-sub">Best-scoring</h3>
          {lists.length > 1 && (
            <div className="seg ov-best" role="tablist" aria-label="Best-scoring">
              {lists.map((l) => (
                <button key={l.key} type="button" role="tab" aria-selected={l.key === cur.key} className={l.key === cur.key ? "on" : ""} onClick={() => setWhich(l.key)}>
                  {l.label}
                </button>
              ))}
            </div>
          )}
          <Scores bars={cur.bars} onPick={cur.pick} />
        </>
      )}
      <p className="muted small">Averages need at least {MIN_NOTES} scored notes.</p>
    </FoldCard>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

/** Horizontal bars: label, bar, value. Tapping a bar opens the cellar filtered to it. */
function Bars({ bars, unit, dot, onPick }: { bars: Bar[]; unit: string; dot?: boolean; onPick?: (b: Bar) => void }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  if (bars.length === 0) return <p className="muted">No bottles.</p>;
  return (
    <ul className="bars">
      {bars.map((b) => {
        const title = `${b.label}: ${b.value} ${unit}${b.value === 1 ? "" : "s"}${b.sub ? ` · ${b.sub}` : ""}`;
        const body = (
          <>
            <span className="bar-label">
              {dot && <TypeDot type={b.key} />}
              {b.label}
            </span>
            <span className="bar-track">
              <span className={`bar-fill${dot ? ` t-${b.key.toLowerCase().replace(/[^a-z]/g, "")}` : ""}`} style={{ width: `${(b.value / max) * 100}%` }} />
            </span>
            <span className="bar-value">{b.value.toLocaleString()}</span>
          </>
        );
        return (
          <li key={b.key} title={title}>
            {onPick ? (
              <button className="bar-row" onClick={() => onPick(b)} aria-label={title}>{body}</button>
            ) : (
              <div className="bar-row">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Average scores, shown on an 80–100 scale. */
function Scores({ bars, onPick }: { bars: Bar[]; onPick: (b: Bar) => void }) {
  return (
    <ul className="bars">
      {bars.map((b) => {
        const title = `${b.label}: average ${b.value} from ${b.sub}`;
        return (
          <li key={b.key} title={title}>
            <button className="bar-row" onClick={() => onPick(b)} aria-label={`${title}. Show these notes`}>
              <span className="bar-label">
                {b.label} <span className="muted small">({b.sub})</span>
              </span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${Math.max(2, ((b.value - 80) / 20) * 100)}%` }} />
              </span>
              <span className="bar-value">{b.value}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Bottles bought this year (your own, from the Purchases log) and what they cost. */
function PurchasedCard({ today }: { today: string }) {
  const { data } = useWorkbook();
  const year = today.slice(0, 4);
  const months = useMemo(() => purchasesByMonth(data.purchases, today), [data.purchases, today]);
  const t = useMemo(() => purchaseTotals(data.purchases.filter((p) => p.date?.startsWith(year))), [data.purchases, year]);
  return (
    <FoldCard title="Purchased" className="ov-half" summary={`${plural(t.bottles, "bottle")} in ${year}${t.spend > 0 ? ` · ${money(t.spend)}` : ""}`}>
      {data.purchases.length === 0 ? (
        <p className="muted">Nothing bought yet.</p>
      ) : (
        <>
          <Columns bars={months} compact detail={(b) => monthDetail("bought")(b as MonthBar)} />
          <p className="muted small">
            {plural(t.bottles, "bottle")} bought in {year} for {money(t.spend)}
            {t.unpriced > 0 && <> + {t.unpriced} unpriced</>}
            {t.groupBottles > 0 && <> · {t.groupBottles} from Group Buys</>}.
          </p>
        </>
      )}
    </FoldCard>
  );
}

/** Sales this year: how many, what they brought in, and the gain over what you paid. */
function SalesCard({ today }: { today: string }) {
  const { data } = useWorkbook();
  const year = today.slice(0, 4);
  const months = useMemo(() => salesByMonth(data.sales, today), [data.sales, today]);
  const t = useMemo(() => salesTotals(data.sales.filter((s) => s.date?.startsWith(year))), [data.sales, year]);
  return (
    <FoldCard title="Sales" className="ov-half" summary={`${t.bottles} sold in ${year}${t.revenue > 0 ? ` · ${money(t.revenue)}` : ""}`}>
      <div className="set-fold-extra">
        <span />
        <a href={href("sales")}>Details →</a>
      </div>
      {data.sales.length === 0 ? (
        <p className="muted">Nothing sold yet.</p>
      ) : (
        <>
          <Columns
            bars={months}
            compact
            detail={(b) => monthDetail("sold")({ key: b.key, value: b.value, money: (b as (typeof months)[number]).revenue })}
            onOpen={(b) => go(`sales/${b.key}`)}
          />
          <p className="muted small">
            {t.bottles} sold in {year} for {money(t.revenue)}
            {t.cost > 0 && (
              <>
                {" "}· paid {money(t.cost)} · {t.gain >= 0 ? "gain" : "loss"} {money(Math.abs(t.gain))} ({formatPct(t.pct)})
              </>
            )}
            .
          </p>
        </>
      )}
    </FoldCard>
  );
}
