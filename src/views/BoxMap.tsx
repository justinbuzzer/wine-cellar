// A small map of your K Cellars boxes (in their colours) or Home racks, with the
// boxes you're after lit up: on a wine's page, and on a tasting's pull list
// (numbered to match the list). Colours are set on the Edit layout screen only.

import { placeName } from "../locations";
import type { Location } from "../locations";
import { boxColour, columnLetters, drawnRows, hasGrid, HOME_OVERFLOW, isSetUp, looseSpot, rackSpot, topSpot, type Layout } from "../spots";
import { spotHref } from "./Storage";

/** A box to light up, with an optional label (a number on the pull list). */
export interface Lit {
  spot: string;
  label?: string;
}

const cls = (layout: Layout, spot: string, on: boolean, pulse: boolean, extra = "") => {
  const c = boxColour(layout, spot);
  return `bmap-c${c ? ` bx-${c}` : ""}${on ? " lit" : ""}${on && pulse ? " pulse" : ""}${extra}`;
};

export default function BoxMap({ layout, loc, lit }: { layout: Layout; loc: Location; lit: Lit[] }) {
  if (!lit.length || !isSetUp(layout, loc)) return null;
  const on = new Map(lit.map((x) => [x.spot, x]));
  const pulse = lit.length <= 3;
  const cell = (spot: string, extra = "", text = "") => {
    const x = on.get(spot);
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
      <div className="bmap-racks" aria-label={`${placeName("Home")} racks`}>
        {racks.map((s) => cell(s, " rack", on.has(s) ? "" : s.replace("Rack ", "")))}
      </div>
    );
  }

  const cols = columnLetters(layout.kcCols);
  return (
    <div className="bmap-wrap" aria-label={`${placeName("K Cellars")} boxes`}>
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
      {layout.kcLoose > 0 && (
        <div className="bmap-loose">
          {Array.from({ length: layout.kcLoose }, (_, i) => looseSpot(i + 1)).map((s) => cell(s, " loose", on.has(s) ? "" : s))}
        </div>
      )}
    </div>
  );
}
