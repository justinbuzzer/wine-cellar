// A small map of your K Cellars boxes (in their colours) or Home racks, with the
// boxes you're after lit up: on a wine's page, on a tasting's pull list (numbered to
// match the list), and on a sale list (bottles to take, and tapping a box picks it).
// Colours are set on the Edit layout screen only.

import { placeName } from "../locations";
import type { Location } from "../locations";
import { boxColour, columnLetters, drawnRows, hasGrid, HOME_OVERFLOW, isSetUp, looseSpots, rackSpot, topSpot, type Layout } from "../spots";
import { spotHref } from "./Storage";

/** A box to light up, with an optional label (a number on the pull list). */
export interface Lit {
  spot: string;
  label?: string;
  /** Read out instead of "Open D9". */
  aria?: string;
  /** Nothing left to take from it. */
  done?: boolean;
}

/** Tapping a lit box picks it (or, if it's the picked one, lets it go) rather than opening its page. */
export interface Pick {
  spot: string | null;
  onPick: (spot: string | null) => void;
}

/** "Rack 7" as "R7", where there's a count beside it. */
export const shortRack = (spot: string) => spot.replace(/^Rack /, "R");

const cls = (layout: Layout, spot: string, on: boolean, pulse: boolean, extra = "") => {
  const c = boxColour(layout, spot);
  return `bmap-c${c ? ` bx-${c}` : ""}${on ? " lit" : ""}${on && pulse ? " pulse" : ""}${extra}`;
};

export default function BoxMap({ layout, loc, lit, pick }: { layout: Layout; loc: Location; lit: Lit[]; pick?: Pick }) {
  if (!lit.length || !isSetUp(layout, loc)) return null;
  const on = new Map(lit.map((x) => [x.spot, x]));
  const pulse = !pick && lit.length <= 3;
  const cell = (spot: string, extra = "", text = "") => {
    const x = on.get(spot);
    if (x && pick) {
      const picked = pick.spot === spot;
      return (
        <button
          key={spot}
          type="button"
          className={cls(layout, spot, true, false, `${extra}${x.done ? " done" : ""}${picked ? " picked" : ""}`)}
          title={spot}
          aria-label={x.aria ?? spot}
          aria-pressed={picked}
          onClick={() => pick.onPick(picked ? null : spot)}
        >
          {x.label ?? ""}
        </button>
      );
    }
    return x ? (
      <a key={spot} className={cls(layout, spot, true, pulse, extra)} href={spotHref(loc, spot)} title={spot} aria-label={`Open ${spot}`}>
        {x.label ?? ""}
      </a>
    ) : (
      <span key={spot} className={cls(layout, spot, false, false, extra)} title={spot}>{text}</span>
    );
  };

  if (loc === "Home") {
    const racks = [...Array.from({ length: layout.homeRacks }, (_, i) => rackSpot(i + 1)), ...(layout.homeOverflow ? [HOME_OVERFLOW] : [])];
    return (
      <div className={pick ? "bmap-racks tap" : "bmap-racks"} aria-label={`${placeName("Home")} racks`}>
        {racks.map((s) => cell(s, " rack", on.has(s) ? "" : pick ? shortRack(s) : s.replace("Rack ", "")))}
      </div>
    );
  }

  const cols = columnLetters(layout.kcCols);
  return (
    <div className={pick ? "bmap-wrap tap" : "bmap-wrap"} aria-label={`${placeName("K Cellars")} boxes`}>
      {hasGrid(layout) && (
        <div className="bmap" style={{ gridTemplateColumns: `18px repeat(${cols.length}, minmax(0, 1fr))` }}>
          <span />
          {cols.map((c) => <span key={c} className="bmap-h">{c}</span>)}
          {layout.kcOverflow && (
            <>
              <span className="bmap-h">top</span>
              {cols.map((c) => cell(topSpot(c), " top"))}
            </>
          )}
          {drawnRows(layout).map((r) => [
            <span key={`h${r}`} className="bmap-h">{r}</span>,
            ...cols.map((c) => cell(`${c}${r}`)),
          ])}
        </div>
      )}
      {looseSpots(layout).length > 0 && (
        <div className="bmap-loose">
          {looseSpots(layout).map((s) => cell(s, " loose", on.has(s) ? "" : s))}
        </div>
      )}
    </div>
  );
}
