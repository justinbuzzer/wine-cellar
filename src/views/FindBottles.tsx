// Where a sale list's bottles are: a map of the boxes and racks with how many to take
// from each, and a list to tick off as you find them. Tap a box to see only its wines.
// The ticks (and any place you picked instead) are kept on this device only.

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { findList, pullText, type Need, type PullGroup } from "../lineupmodel";
import { placeName, type Location } from "../locations";
import { boxColour, isLooseSpot, isSetUp, sourceKey, spotName } from "../spots";
import { useWorkbook } from "../store";
import { bottles, useToast } from "../ui";
import BoxMap, { shortRack } from "./BoxMap";
import { PullRow, usePull } from "./PullList";

const keyOf = (g: PullGroup) => `${g.loc}|${g.spot ?? ""}`;
/** The heading a group goes under. */
const sectionOf = (g: PullGroup) => (g.loc === "nya" ? "Not arrived yet" : g.spot === null ? "Not placed" : placeName(g.loc));

export default function FindBottles({ id, title, needs }: { id: string | null; title: string; needs: Need[] }) {
  const { layout } = useWorkbook().data;
  const toast = useToast();
  const [state, update] = usePull(id);
  /** The box tapped on the map: "K Cellars|D9". */
  const [picked, setPicked] = useState<string | null>(null);
  const listRef = useRef<HTMLElement>(null);
  /** How far down the page you were when you tapped it. */
  const mapAt = useRef<number | null>(null);
  const groups = useMemo(() => findList(needs, state.picks), [needs, state.picks]);
  const ticked = new Set(state.ticks);
  const here = groups.filter((g) => g.loc !== "nya");
  const items = here.flatMap((g) => g.items);
  const count = (xs: typeof items) => xs.reduce((s, i) => s + i.n, 0);
  const found = items.filter((i) => ticked.has(i.key));
  const coming = count(groups.filter((g) => g.loc === "nya").flatMap((g) => g.items));
  const one = picked ? groups.find((g) => keyOf(g) === picked) : undefined;
  const shown = one ? [one] : groups;

  // The list is under the map: bring a tapped box's wines into view, and go back to the map after.
  useEffect(() => {
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (picked) listRef.current?.scrollIntoView({ behavior, block: "nearest" });
    else if (mapAt.current !== null) window.scrollTo({ top: mapAt.current, behavior });
  }, [picked]);

  if (!groups.length) {
    return (
      <section className="card">
        <p className="muted">No bottles to find.</p>
      </section>
    );
  }

  const toggle = (key: string) => update({ ...state, ticks: ticked.has(key) ? state.ticks.filter((k) => k !== key) : [...state.ticks, key] });

  async function copy() {
    try {
      await navigator.clipboard.writeText(pullText(title, groups));
      toast({ text: "List copied." });
    } catch {
      toast({ text: "Couldn't copy here. Try again from the app on your phone.", error: true });
    }
  }

  const nameOf = (g: PullGroup) => {
    const colour = g.loc === "K Cellars" ? boxColour(layout, g.spot) : null;
    return (
      <>
        {colour && <i className={`paint-dot bx-${colour}`} aria-hidden="true" />}
        <Icon name={g.loc === "Home" ? "home" : "box"} /> {g.spot === null ? placeName(g.loc as Location) : spotName(g.spot)}
      </>
    );
  };

  const map = (loc: Location) => {
    const at = here.filter((g) => g.loc === loc && g.spot !== null);
    if (!at.length || !isSetUp(layout, loc)) return null;
    return (
      <section key={loc} className="card">
        <h3 className="pl-loc fb-loc">{placeName(loc)}</h3>
        <BoxMap
          layout={layout}
          loc={loc}
          pick={{ spot: one?.loc === loc ? one.spot : null, onPick: (s) => {
            mapAt.current = window.scrollY;
            setPicked(s === null ? null : `${loc}|${s}`);
          } }}
          lit={at.map((g) => {
            const spot = g.spot!;
            const left = count(g.items.filter((i) => !ticked.has(i.key)));
            const n = left ? String(left) : "✓";
            // The grid's boxes are named by their row and column; loose boxes and racks carry their name.
            const named = loc === "Home" || isLooseSpot(spot);
            return { spot, label: named ? `${shortRack(spot)} · ${n}` : n, done: !left, aria: `${spotName(spot)}: ${left ? `${bottles(left)} to take` : "all found"}` };
          })}
        />
      </section>
    );
  };

  return (
    <>
      <div className="card-head">
        <h2 className="st-title">{title}</h2>
        <span className="muted small" aria-live="polite">
          {found.length ? `${count(found)} of ${count(items)} found` : bottles(count(items))}
          {coming > 0 && ` · ${coming} not arrived`}
        </span>
      </div>
      <div className="fb">
        <div>
          {map("K Cellars")}
          {map("Home")}
        </div>
        <section className="card pl-list fb-list" ref={listRef}>
          {one && (
            <div className="fb-one">
              <strong>{nameOf(one)}</strong>
              <button type="button" className="small" onClick={() => setPicked(null)}>All boxes</button>
            </div>
          )}
          {shown.map((g, k) => (
            <div key={keyOf(g)} className="pl-group">
              {!one && (k === 0 || sectionOf(shown[k - 1]) !== sectionOf(g)) && <h3 className="pl-loc">{sectionOf(g)}</h3>}
              {!one && g.loc !== "nya" && <div className="pl-box">{nameOf(g)}</div>}
              {g.items.map((i) => (
                <PullRow
                  key={i.key}
                  item={i}
                  on={ticked.has(i.key)}
                  onToggle={g.loc === "nya" ? undefined : () => toggle(i.key)}
                  others={i.others}
                  onTake={(s) => update({ ...state, picks: { ...state.picks, [i.wine.wineId ?? ""]: sourceKey(s) } })}
                />
              ))}
            </div>
          ))}
          <div className="actions rs-actions">
            <button type="button" onClick={() => void copy()}><Icon name="clipboard" /> Copy list</button>
            {found.length > 0 && <button type="button" className="link" onClick={() => update({ ...state, ticks: [] })}>Untick all</button>}
          </div>
        </section>
      </div>
    </>
  );
}
