// How full each box and rack is. Bottles take different room (a Champagne or
// Burgundy bottle is wider than a Bordeaux one), so room is counted in
// "Bordeaux bottles": each wine's bottle shape is worked out from its type,
// region, grape and name. A box holds the usual number for its kind (Settings ›
// Storage) unless it has its own size: set by hand, or learned when you tap
// "Full" on it (its size becomes what's in it now). Pure, for testing.

import type { Wine } from "./data";
import type { Location } from "./locations";
import { countAt, HOME_OVERFLOW, isLooseSpot, onOrder, placementOf, type Layout } from "./spots";

export type Shape = "bordeaux" | "burgundy" | "champagne" | "flute";

/** Room a bottle takes, in Bordeaux bottles. */
export const SHAPE_ROOM: Record<Shape, number> = { bordeaux: 1, burgundy: 1.2, champagne: 1.4, flute: 1 };
export const SHAPE_LABEL: Record<Shape, string> = { bordeaux: "Bordeaux", burgundy: "Burgundy", champagne: "Champagne", flute: "Riesling flute" };

type WineText = Pick<Wine, "type" | "country" | "region" | "location" | "varietal" | "name">;

const SPARKLING = /\b(champagne|cr[eé]mant|cava|corpinnat|prosecco|franciacorta|trentodoc|sekt|sparkling|p[eé]tillant|p[eé]t[- ]nat)\b/i;
const FLUTE_PLACE = /\b(alsace|mosel|saar|ruwer|rheingau|rheinhessen|nahe|pfalz|franken|baden|w[uü]rttemberg|ahr|mittelrhein)\b/i;
const FLUTE_GRAPE = /^(riesling|gew[uü]rztraminer|sylvaner|silvaner|m[uü]ller[- ]thurgau|scheurebe|kerner)\b/i;
const BURGUNDY_PLACE = /\b(burgundy|bourgogne|beaujolais|rh[oô]ne|jura|savoie|chablis|piedmont|piemonte|barolo|barbaresco|langhe)\b/i;
const BURGUNDY_GRAPE = /^(pinot noir|chardonnay|gamay|syrah|shiraz|grenache|garnacha|nebbiolo|viognier|marsanne|roussanne|mourv[eè]dre|pinot meunier|meunier|savagnin|trousseau|poulsard)\b/i;

/** The shape of a wine's bottle, from what's known about it. */
export function bottleShape(w: WineText): Shape {
  const place = [w.country, w.region, w.location].filter(Boolean).join(" ");
  const grape = (w.varietal ?? "").replace(/^[\d.,\s%]+/, "").trim();
  if (/sparkling/i.test(w.type ?? "") || SPARKLING.test(`${place} ${w.name ?? ""}`)) return "champagne";
  if (FLUTE_GRAPE.test(grape) || FLUTE_PLACE.test(place) || /^germany$/i.test((w.country ?? "").trim())) return "flute";
  if (BURGUNDY_PLACE.test(place) || BURGUNDY_GRAPE.test(grape)) return "burgundy";
  return "bordeaux";
}

/** Magnums take two places, half bottles a bit over half. */
export function bottleFormat(name: string | null): number {
  const n = name ?? "";
  if (/\b(jeroboam|double magnum|3\s*l(itre)?s?)\b/i.test(n)) return 4;
  if (/\b(magnum|1[.,]5\s*l(itre)?s?|150\s*cl)\b/i.test(n)) return 2;
  if (/\b(half|demi|375\s*ml|37[.,]5\s*cl)\b/i.test(n)) return 0.6;
  if (/\b(500\s*ml|50\s*cl)\b/i.test(n)) return 0.75;
  return 1;
}

export const roomOf = (w: WineText): number => SHAPE_ROOM[bottleShape(w)] * bottleFormat(w.name);

export interface Used {
  bottles: number;
  /** In Bordeaux bottles. */
  room: number;
}

/** Bottles and room used in each box or rack at a location. */
export function usedBySpot(wines: Wine[], loc: Location): Map<string, Used> {
  const out = new Map<string, Used>();
  for (const w of wines) {
    if (onOrder(w) || countAt(w, loc) === 0) continue;
    const r = roomOf(w);
    for (const s of placementOf(w, loc).spots) {
      const u = out.get(s.spot) ?? { bottles: 0, room: 0 };
      out.set(s.spot, { bottles: u.bottles + s.n, room: u.room + s.n * r });
    }
  }
  return out;
}

/** How many Bordeaux bottles a box or rack holds; null when there's no limit (top and overflow spots) or none is set. */
export function sizeOf(l: Layout, spot: string): number | null {
  const own = l.sizes?.[spot];
  if (own && own > 0) return own;
  if (/ top$/.test(spot) || spot === HOME_OVERFLOW) return null;
  const usual = /^Rack \d+$/.test(spot) ? l.rackSize : isLooseSpot(spot) ? l.looseSize : l.boxSize;
  return usual > 0 ? usual : null;
}

export interface Space extends Used {
  size: number | null;
  /** About how many more Bordeaux bottles fit (null: no size known). */
  free: number | null;
  full: boolean;
  /** 0–1, for the fill bar. */
  fill: number;
  /** Has a size of its own (set by hand or by marking it full). */
  own: boolean;
}

export function spaceOf(l: Layout, used: Map<string, Used>, spot: string): Space {
  const u = used.get(spot) ?? { bottles: 0, room: 0 };
  const size = sizeOf(l, spot);
  const free = size === null ? null : Math.max(0, Math.floor(size - u.room + 0.25));
  return { ...u, size, free, full: free === 0, fill: size ? Math.min(1, u.room / size) : 0, own: !!l.sizes?.[spot] };
}

/** Bottles on their way into a box. */
export interface Going {
  w: WineText;
  n: number;
}

export interface Short {
  /** About how many of them fit, and how many there are. */
  fits: number;
  of: number;
  /** The size the box would need to hold them all. */
  holds: number;
}

/** Bottles that need more room than a box has left; null when they fit (or it has no size). */
export function shortOf(l: Layout, used: Map<string, Used>, spot: string, going: Going[]): Short | null {
  const { size, room } = spaceOf(l, used, spot);
  const of = going.reduce((s, g) => s + g.n, 0);
  if (size === null || of === 0) return null;
  const need = going.reduce((s, g) => s + g.n * roomOf(g.w), 0);
  const left = Math.max(0, size - room + 0.25);
  if (need <= left) return null;
  return { fits: Math.min(of - 1, Math.floor((left * of) / need)), of, holds: learnedSize({ bottles: 0, room: room + need }) };
}

/** Other boxes that would take them all, the emptiest first (loose boxes only when nothing else would). */
export function roomyFor(l: Layout, used: Map<string, Used>, spots: string[], going: Going[], avoid: (string | null)[] = []): string[] {
  const ok = spots.filter((s) => sizeOf(l, s) !== null && !avoid.includes(s) && !shortOf(l, used, s, going));
  const free = (s: string) => spaceOf(l, used, s).free ?? 0;
  const fixed = ok.filter((s) => !isLooseSpot(s));
  return (fixed.length ? fixed : ok).sort((a, b) => free(b) - free(a));
}

/** "3 free", "full", "empty", or "" with no size. */
export const freeLabel = (s: Space): string =>
  s.size === null ? "" : s.full ? "full" : s.bottles === 0 ? "empty" : `${s.free} free`;

/** The size a box learns when you mark it full: what's in it now. */
export const learnedSize = (u: Used): number => Math.round(u.room * 10) / 10;
