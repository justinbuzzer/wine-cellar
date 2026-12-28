// Where bottles are kept: the storage layout (Settings) and each wine's spots.
// Pure (type-only imports), so it can be unit-tested without a browser.
//
// Spots are written on the wine's own Inventory row, one cell per location:
//   K Cellars Box  "A2 (2), B3 (1)"   or just "A2" when every bottle there is in A2
//   Home Rack      "Rack 2"
// Bottles not covered by the list are "not placed". The bottle counts (Qty K
// Cellars / Qty Home) stay the source of truth; the spot list only says where.

import { placeName } from "./locations";
import type { Cell, Wine } from "./data";
import type { Location } from "./locations";

// ---- Layout -----------------------------------------------------------------------

export interface Layout {
  kcCols: number;
  kcRows: number;
  /** Which end of the stack row 1 is (only changes how the grid is drawn). */
  kcRow1: "Top" | "Bottom";
  /** An overflow spot on top of each column ("A top"). */
  kcOverflow: boolean;
  /** Loose cardboard boxes L1, L2, … (the highest number; see looseGone). */
  kcLoose: number;
  /** Loose boxes you've thrown away. The others keep their numbers; the next new box reuses the lowest of these. */
  looseGone: number[];
  homeRacks: number;
  /** A spot for bottles that don't fit on a rack. */
  homeOverflow: boolean;
  /** Names you've given loose boxes, e.g. { L3: "Burgundy 2019" } (rows "Box name L3" in the settings table). */
  names: Record<string, string>;
  /** Your boxes' colours, e.g. { C2: "burgundy" } (one "K Cellars box colours" row). Loose boxes are brown unless set. */
  colours: Record<string, BoxColour>;
  /** How many Bordeaux-size bottles a K Cellars box usually holds (0 = not set). See space.ts. */
  boxSize: number;
  /** The same for a loose box. */
  looseSize: number;
  /** The same for a Home rack. */
  rackSize: number;
  /** Boxes and racks that hold a different number, e.g. { "Rack 8": 18 }: set by hand, or learned when you mark one full. */
  sizes: Record<string, number>;
}

/** The colours your K Cellars boxes come in. */
export type BoxColour = "black" | "green" | "burgundy" | "brown";
export const BOX_COLOURS: { key: BoxColour; label: string }[] = [
  { key: "black", label: "Black" },
  { key: "green", label: "Dark green" },
  { key: "burgundy", label: "Burgundy" },
  { key: "brown", label: "Brown" },
];
const COLOURS_KEY = "K Cellars box colours";
const SIZES_KEY = "Box and rack sizes";
const GONE_KEY = "K Cellars loose boxes removed";

/** "Rack 8: 18, A1: 13.5" → { "Rack 8": 18, A1: 13.5 }. */
function parseSizes(v: Cell | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of String(v ?? "").split(/[,;\n]+/)) {
    const m = /^\s*(.+?)\s*[:=]\s*([\d.]+)\s*$/.exec(part);
    const n = m ? Number(m[2]) : NaN;
    if (m && n > 0) out[normSpot(m[1])] = Math.round(n * 10) / 10;
  }
  return out;
}
const formatSizes = (s: Record<string, number>) =>
  Object.entries(s)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([k, n]) => `${k}: ${n}`)
    .join(", ");

/** "A1: Black, C2: Burgundy" (as it reads in the settings sheet) → { A1: "black", C2: "burgundy" }. */
function parseColours(v: Cell | undefined): Record<string, BoxColour> {
  const out: Record<string, BoxColour> = {};
  for (const part of String(v ?? "").split(/[,;\n]+/)) {
    const m = /^\s*(.+?)\s*[:=]\s*(.+?)\s*$/.exec(part);
    if (!m) continue;
    const name = m[2].toLowerCase();
    const c = BOX_COLOURS.find((x) => x.key === name || x.label.toLowerCase() === name);
    if (c) out[m[1].toUpperCase()] = c.key;
  }
  return out;
}

const formatColours = (c: Record<string, BoxColour>) =>
  Object.entries(c)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([s, k]) => `${s}: ${BOX_COLOURS.find((x) => x.key === k)?.label ?? k}`)
    .join(", ");

/** A box's colour: as you set it, else brown for loose boxes; null when it has none (racks, top spots). */
export function boxColour(l: Pick<Layout, "colours">, spot: string | null): BoxColour | null {
  if (!spot) return null;
  return l.colours?.[spot] ?? (/^L\d+$/.test(spot) ? "brown" : null);
}
export const colourLabel = (c: BoxColour | null) => (c ? BOX_COLOURS.find((x) => x.key === c)?.label ?? "" : "");

export const DEFAULT_LAYOUT: Layout = {
  kcCols: 0, kcRows: 0, kcRow1: "Top", kcOverflow: true, kcLoose: 0, looseGone: [], homeRacks: 0, homeOverflow: true, names: {}, colours: {},
  boxSize: 12, looseSize: 12, rackSize: 0, sizes: {},
};

/** The settings row that holds a box's name. */
export const boxNameKey = (spot: string) => `Box name ${spot}`;

/** Columns A–K: "L" is kept for loose boxes. */
export const MAX_COLS = 11;
export const MAX_ROWS = 20;
export const MAX_LOOSE = 60;
export const MAX_RACKS = 20;

const KEYS: Record<Exclude<keyof Layout, "names" | "colours" | "sizes" | "looseGone">, string> = {
  kcCols: "K Cellars columns",
  kcRows: "K Cellars rows",
  kcRow1: "K Cellars row 1 is at the",
  kcOverflow: "K Cellars overflow on top",
  kcLoose: "K Cellars loose boxes",
  homeRacks: "Home fridge racks",
  homeOverflow: "Home fridge overflow",
  boxSize: "K Cellars bottles per box",
  looseSize: "K Cellars bottles per loose box",
  rackSize: "Home bottles per rack",
};

const yes = (v: Cell | undefined) => /^(yes|y|true|1|on)$/i.test(String(v ?? "").trim());
const int = (v: Cell | undefined, max: number) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

/** Layout from the Settings table's rows (Setting / Value). Missing values use the defaults. */
export function layoutFromRows(rows: Record<string, Cell>[]): Layout {
  const v = new Map(rows.map((r) => [String(r["Setting"] ?? "").trim().toLowerCase(), r["Value"]]));
  const get = (k: keyof typeof KEYS) => v.get(KEYS[k].toLowerCase());
  const has = (k: keyof typeof KEYS) => v.has(KEYS[k].toLowerCase());
  const kcLoose = int(get("kcLoose"), MAX_LOOSE);
  return {
    kcCols: int(get("kcCols"), MAX_COLS),
    kcRows: int(get("kcRows"), MAX_ROWS),
    kcRow1: /^bottom$/i.test(String(get("kcRow1") ?? "").trim()) ? "Bottom" : "Top",
    kcOverflow: has("kcOverflow") ? yes(get("kcOverflow")) : DEFAULT_LAYOUT.kcOverflow,
    kcLoose,
    looseGone: [...new Set(String(v.get(GONE_KEY.toLowerCase()) ?? "").match(/\d+/g)?.map(Number) ?? [])]
      .filter((n) => n > 0 && n < kcLoose)
      .sort((a, b) => a - b),
    homeRacks: int(get("homeRacks"), MAX_RACKS),
    homeOverflow: has("homeOverflow") ? yes(get("homeOverflow")) : DEFAULT_LAYOUT.homeOverflow,
    names: Object.fromEntries(
      rows
        .map((r) => [/^box name\s+(.+)$/i.exec(String(r["Setting"] ?? "").trim())?.[1]?.trim(), String(r["Value"] ?? "").trim()] as const)
        .filter((x): x is [string, string] => !!x[0] && !!x[1]),
    ),
    colours: parseColours(v.get(COLOURS_KEY.toLowerCase())),
    boxSize: has("boxSize") ? int(get("boxSize"), 200) : DEFAULT_LAYOUT.boxSize,
    looseSize: has("looseSize") ? int(get("looseSize"), 200) : DEFAULT_LAYOUT.looseSize,
    rackSize: has("rackSize") ? int(get("rackSize"), 500) : DEFAULT_LAYOUT.rackSize,
    sizes: parseSizes(v.get(SIZES_KEY.toLowerCase())),
  };
}

/** Rows to write to the Settings table. */
export function layoutRows(l: Layout): [string, Cell][] {
  return [
    [KEYS.kcCols, l.kcCols],
    [KEYS.kcRows, l.kcRows],
    [KEYS.kcRow1, l.kcRow1],
    [KEYS.kcOverflow, l.kcOverflow ? "Yes" : "No"],
    [KEYS.kcLoose, l.kcLoose],
    [KEYS.homeRacks, l.homeRacks],
    [KEYS.homeOverflow, l.homeOverflow ? "Yes" : "No"],
    [COLOURS_KEY, formatColours(l.colours ?? {})],
    [KEYS.boxSize, l.boxSize],
    [KEYS.looseSize, l.looseSize],
    [KEYS.rackSize, l.rackSize],
    [SIZES_KEY, formatSizes(l.sizes ?? {})],
    [GONE_KEY, (l.looseGone ?? []).join(", ")],
  ];
}

export const columnLetters = (n: number) => "ABCDEFGHIJK".slice(0, Math.max(0, Math.min(MAX_COLS, n))).split("");
export const topSpot = (col: string) => `${col} top`;
export const looseSpot = (i: number) => `L${i}`;
export const rackSpot = (i: number) => `Rack ${i}`;
export const HOME_OVERFLOW = "Overflow";

/** Row numbers in the order they're drawn, top of the stack first. */
export function drawnRows(l: Layout): number[] {
  const rows = Array.from({ length: l.kcRows }, (_, i) => i + 1);
  return l.kcRow1 === "Bottom" ? rows.reverse() : rows;
}

export const hasGrid = (l: Layout) => l.kcCols > 0 && l.kcRows > 0;

/** Whether a location has any spots set up. */
export function isSetUp(l: Layout, loc: Location): boolean {
  return loc === "Home" ? l.homeRacks > 0 : hasGrid(l) || looseSpots(l).length > 0;
}

/** The loose boxes you have, in order: L1, L2, L4… when L3 has been thrown away. */
export function looseSpots(l: Pick<Layout, "kcLoose" | "looseGone">): string[] {
  const gone = new Set(l.looseGone ?? []);
  const out: string[] = [];
  for (let i = 1; i <= l.kcLoose; i++) if (!gone.has(i)) out.push(looseSpot(i));
  return out;
}

/** The number the next new loose box gets: the lowest one thrown away, else one after the last. */
export const nextLooseNumber = (l: Pick<Layout, "kcLoose" | "looseGone">): number =>
  l.looseGone?.length ? Math.min(...l.looseGone) : l.kcLoose + 1;

/** A box's name, colour and own size, forgotten (when it's thrown away, or its number is reused). */
function forget(l: Layout, spot: string): Layout {
  const names = { ...l.names };
  const colours = { ...l.colours };
  const sizes = { ...l.sizes };
  delete names[spot];
  delete colours[spot];
  delete sizes[spot];
  return { ...l, names, colours, sizes };
}

/** Adds a loose box, reusing a thrown-away number first. It starts with no name, colour or size. */
export function withLooseAdded(l: Layout): { layout: Layout; spot: string } {
  const n = nextLooseNumber(l);
  const spot = looseSpot(n);
  return { spot, layout: forget({ ...l, kcLoose: Math.max(l.kcLoose, n), looseGone: (l.looseGone ?? []).filter((x) => x !== n) }, spot) };
}

/** Takes one loose box out of the layout. The others keep their numbers. */
export function withLooseRemoved(l: Layout, spot: string): Layout {
  const n = Number(/^L(\d+)$/.exec(spot)?.[1] ?? 0);
  if (!n || n > l.kcLoose) return l;
  let kcLoose = l.kcLoose;
  let gone = [...new Set([...(l.looseGone ?? []), n])];
  // Thrown away from the end: the list just gets shorter.
  while (kcLoose > 0 && gone.includes(kcLoose)) {
    gone = gone.filter((x) => x !== kcLoose);
    kcLoose--;
  }
  return forget({ ...l, kcLoose, looseGone: gone.sort((a, b) => a - b) }, spot);
}

/** Every spot in the layout, in drawing order. */
export function spotsFor(l: Layout, loc: Location): string[] {
  if (loc === "Home") {
    if (l.homeRacks === 0) return [];
    const racks = Array.from({ length: l.homeRacks }, (_, i) => rackSpot(i + 1));
    return l.homeOverflow ? [...racks, HOME_OVERFLOW] : racks;
  }
  const cols = columnLetters(l.kcCols);
  const out: string[] = [];
  if (hasGrid(l)) {
    if (l.kcOverflow) out.push(...cols.map(topSpot));
    for (const r of drawnRows(l)) out.push(...cols.map((c) => `${c}${r}`));
  }
  out.push(...looseSpots(l));
  return out;
}

/** Tidies a spot as typed (e.g. in Excel): "a2" → "A2", "r3" → "Rack 3", "C-top" → "C top". */
export function normSpot(raw: string): string {
  const s = raw.trim().replace(/\s+/g, " ");
  let m: RegExpExecArray | null;
  if ((m = /^([a-z])\s*-?\s*top$/i.exec(s))) return topSpot(m[1].toUpperCase());
  if ((m = /^r(?:ack)?\s*(\d+)$/i.exec(s))) return rackSpot(Number(m[1]));
  if (/^overflow$/i.test(s)) return HOME_OVERFLOW;
  if ((m = /^([a-z])\s*(\d+)$/i.exec(s))) return `${m[1].toUpperCase()}${Number(m[2])}`;
  return s;
}

// ---- A wine's spots ---------------------------------------------------------------

export interface SpotCount {
  spot: string;
  n: number;
}

export interface Placement {
  spots: SpotCount[];
  /** Bottles at the location not in any spot. */
  unplaced: number;
  /** Bottles the spot list mentions beyond the real count (typed in Excel); ignored. */
  over: number;
}

const ITEM = /^(.*?)\s*(?:\((\d+)\)|[×x]\s*(\d+))\s*$/i;

/**
 * Reads a spot list for a location holding `total` bottles. A spot without a
 * count holds whatever isn't listed elsewhere ("A2" alone = all of them there).
 */
export function parseSpots(text: Cell | undefined, total: number): Placement {
  const items: { spot: string; n: number | null }[] = [];
  for (const part of String(text ?? "").split(/[,;\n]/)) {
    const raw = part.trim();
    if (!raw) continue;
    const m = ITEM.exec(raw);
    const spot = normSpot(m ? m[1] : raw);
    if (!spot) continue;
    const n = m ? Number(m[2] ?? m[3]) : null;
    const same = items.find((i) => i.spot === spot);
    if (same) same.n = same.n === null && n === null ? null : (same.n ?? 1) + (n ?? 1);
    else items.push({ spot, n });
  }
  const counted = items.reduce((s, i) => s + (i.n ?? 0), 0);
  const open = items.filter((i) => i.n === null);
  if (open.length === 1) open[0].n = Math.max(0, total - counted);
  else for (const i of open) i.n = 1;
  let spots = items.map((i) => ({ spot: i.spot, n: i.n ?? 0 })).filter((s) => s.n > 0);
  let sum = spots.reduce((s, x) => s + x.n, 0);
  let over = 0;
  if (sum > total) {
    over = sum - total;
    for (let k = spots.length - 1; k >= 0 && sum > total; k--) {
      const cut = Math.min(spots[k].n, sum - total);
      spots[k].n -= cut;
      sum -= cut;
    }
    spots = spots.filter((s) => s.n > 0);
  }
  return { spots, unplaced: Math.max(0, total - sum), over };
}

/** The text to store: "A2" when one spot has every bottle, else "A2 (2), B3 (1)". */
export function formatSpots(spots: SpotCount[], total: number): string {
  const xs = spots.filter((s) => s.n > 0);
  if (xs.length === 1 && xs[0].n === total) return xs[0].spot;
  return xs.map((s) => `${s.spot} (${s.n})`).join(", ");
}

/**
 * Takes `n` bottles: from `spot` first (null or undefined = the not-placed ones),
 * then from not-placed bottles, then from the fullest spots.
 */
export function takeFrom(p: Placement, n: number, spot?: string | null): Placement {
  const spots = p.spots.map((s) => ({ ...s }));
  let unplaced = p.unplaced;
  let left = n;
  const from = (s: SpotCount) => {
    const k = Math.min(s.n, left);
    s.n -= k;
    left -= k;
  };
  if (spot) {
    const s = spots.find((x) => x.spot === spot);
    if (s) from(s);
  }
  const k = Math.min(unplaced, left);
  unplaced -= k;
  left -= k;
  for (const s of [...spots].sort((a, b) => b.n - a.n)) {
    if (left <= 0) break;
    from(s);
  }
  return { spots: spots.filter((s) => s.n > 0), unplaced, over: p.over };
}

/** Puts `n` bottles in `spot` (null = not placed). */
export function putIn(p: Placement, n: number, spot: string | null): Placement {
  if (!spot) return { ...p, unplaced: p.unplaced + n };
  const spots = p.spots.map((s) => ({ ...s }));
  const s = spots.find((x) => x.spot === spot);
  if (s) s.n += n;
  else spots.push({ spot, n });
  return { ...p, spots };
}

/**
 * The new spot list after a location's count changes from `before` to `after`:
 * removed bottles come out of `from` (else not-placed first), added ones go in `to`.
 */
export function changeSpots(text: Cell | undefined, before: number, after: number, opts: { from?: string | null; to?: string | null } = {}): string {
  let p = parseSpots(text, before);
  if (after < before) p = takeFrom(p, before - after, opts.from);
  else if (after > before) p = putIn(p, after - before, opts.to ?? null);
  return formatSpots(p.spots, after);
}

export const spotText = (w: Pick<Wine, "kcSpots" | "homeSpots">, loc: Location) => (loc === "Home" ? w.homeSpots : w.kcSpots);
export const countAt = (w: Pick<Wine, "kc" | "home">, loc: Location) => Math.max(0, (loc === "Home" ? w.home : w.kc) ?? 0);
export const onOrder = (w: Pick<Wine, "status">) => (w.status ?? "").trim().toUpperCase() === "NYA";

/** Bottles bought but not here yet: all of a Not yet arrived wine's, or the ones ordered on top of those you have. */
export const comingOf = (w: Pick<Wine, "status" | "qty" | "coming">): number => (onOrder(w) ? w.qty : 0) + w.coming;
/** Every bottle that's yours, here or on the way. */
export const ownedOf = (w: Pick<Wine, "qty" | "coming">): number => w.qty + w.coming;

export function placementOf(w: Wine, loc: Location): Placement {
  return parseSpots(spotText(w, loc), countAt(w, loc));
}

/** Where a wine's bottles can be taken from: each spot, and the not-placed ones. */
export interface Source {
  loc: Location;
  /** null = not placed */
  spot: string | null;
  n: number;
}

export function sourcesOf(w: Wine): Source[] {
  const out: Source[] = [];
  for (const loc of ["K Cellars", "Home"] as Location[]) {
    const p = placementOf(w, loc);
    for (const s of p.spots) out.push({ loc, spot: s.spot, n: s.n });
    if (p.unplaced > 0) out.push({ loc, spot: null, n: p.unplaced });
  }
  return out;
}

export const sourceKey = (s: { loc: Location; spot: string | null }) => `${s.loc}|${s.spot ?? ""}`;
/** Box names in use, so every label shows them (set from the workbook's layout as it loads). */
let BOX_NAMES: Record<string, string> = {};
export function setBoxNames(names: Record<string, string> | undefined): void {
  BOX_NAMES = names ?? {};
}
export const boxName = (spot: string | null): string => (spot ? BOX_NAMES[spot] ?? "" : "");
export const isLooseSpot = (spot: string | null): boolean => !!spot && /^L\d+$/.test(spot);
/** "L3 · Burgundy 2019" for a named box, else just "L3"; "not placed" for none. */
export const spotName = (spot: string | null) => (spot === null ? "not placed" : boxName(spot) ? `${spot} · ${boxName(spot)}` : spot);
export const sourceLabel = (s: { loc: Location; spot: string | null }) => `${placeName(s.loc)} · ${spotName(s.spot)}`;

/** Bottles per spot at a location (wines on order aren't there yet, so they're left out). */
export function spotTotals(wines: Wine[], loc: Location): { bySpot: Map<string, number>; unplaced: number; unplacedWines: number } {
  const bySpot = new Map<string, number>();
  let unplaced = 0;
  let unplacedWines = 0;
  for (const w of wines) {
    if (onOrder(w) || countAt(w, loc) === 0) continue;
    const p = placementOf(w, loc);
    for (const s of p.spots) bySpot.set(s.spot, (bySpot.get(s.spot) ?? 0) + s.n);
    if (p.unplaced > 0) {
      unplaced += p.unplaced;
      unplacedWines++;
    }
  }
  return { bySpot, unplaced, unplacedWines };
}

/** The wines in one spot (null = not placed), with how many bottles of each. */
export function winesIn(wines: Wine[], loc: Location, spot: string | null): { wine: Wine; n: number }[] {
  const out: { wine: Wine; n: number }[] = [];
  for (const w of wines) {
    if (onOrder(w) || countAt(w, loc) === 0) continue;
    const p = placementOf(w, loc);
    const n = spot === null ? p.unplaced : p.spots.find((s) => s.spot === spot)?.n ?? 0;
    if (n > 0) out.push({ wine: w, n });
  }
  return out;
}

/** Spots holding bottles that aren't in the layout (removed from it, or typed in Excel). */
export function strays(wines: Wine[], l: Layout, loc: Location): [string, number][] {
  const valid = new Set(spotsFor(l, loc));
  return [...spotTotals(wines, loc).bySpot].filter(([s, n]) => n > 0 && !valid.has(s)).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
}
