// Help keying in a wine. Typing an appellation fills in its country and region, and
// the suggestions for Country, Region, Appellation and Varietal mix your own wines
// (your spellings, most used first) with the reference lists in wineref.ts. Grape
// suggestions follow the wine's colour, and only single grapes are offered for a
// single-variety wine. Pure, apart from usePlaceFill.

import { useRef } from "react";
import { appellationIndex, appellationKey, appellationsOf } from "./appellations";
import { APPELLATIONS, COUNTRY_SPELLINGS, GRAPES, GRAPE_SPELLINGS, REGION_SPELLINGS, REGION_TYPOS } from "./wineref";

interface Row {
  country: string | null;
  region: string | null;
  location: string | null;
  varietal: string | null;
  type: string | null;
}

export interface Place {
  country: string;
  /** "" when the appellation spans regions (Vin de France). */
  region: string;
}

export interface WineHelp {
  /** Where an appellation is: from your wines first, then the reference list. */
  placeFor(location: string): Place | null;
  countries: string[];
  regions(country: string): string[];
  locations(country: string, region: string): string[];
  /** Varietal suggestions for the wine's type and blend, given what's typed so far. */
  grapes(o: { type: string; blend: string; typed: string }): string[];
}

const key = appellationKey;
const tidy = (v: string | null | undefined) => (v ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
const byName = (a: string, b: string) => a.localeCompare(b);

// ---- Spellings of the same country or region ----

const groupsOf = (groups: string[][]) => {
  const m = new Map<string, string>();
  for (const g of groups) for (const s of g) m.set(key(s), key(g[0]));
  return m;
};
const countryGroup = groupsOf(COUNTRY_SPELLINGS);
const countryKey = (c: string) => countryGroup.get(key(c)) ?? key(c);

const regionGroup = groupsOf(REGION_SPELLINGS);
for (const [typo, meant] of Object.entries(REGION_TYPOS)) regionGroup.set(key(typo), regionGroup.get(key(meant)) ?? key(meant));
const regionTypos = new Set(Object.keys(REGION_TYPOS).map(key));
const regionKey = (r: string) => regionGroup.get(key(r)) ?? key(r);
/** The usual name of a region group, for when none of your spellings will do. */
const regionUsual = new Map<string, string>();
for (const g of REGION_SPELLINGS) regionUsual.set(key(g[0]), g[0]);
for (const meant of Object.values(REGION_TYPOS)) if (!regionUsual.has(regionKey(meant))) regionUsual.set(regionKey(meant), meant);

// ---- The reference appellations ----

/** A place, with the keys it is matched by. */
interface Keyed {
  country: string;
  region: string;
  ck: string;
  rk: string;
}
interface RefPlace extends Keyed {
  name: string;
  k: string;
}
const keyed = (country: string, region: string): Keyed => ({
  country,
  region,
  ck: country ? countryKey(country) : "",
  rk: region ? regionKey(region) : "",
});
const REF: RefPlace[] = [];
const refByKey = new Map<string, RefPlace>();
for (const [country, regions] of Object.entries(APPELLATIONS)) {
  for (const [region, names] of Object.entries(regions)) {
    for (const name of names.split("|")) {
      const p = { ...keyed(country, region), name, k: key(name) };
      REF.push(p);
      if (!refByKey.has(p.k)) refByKey.set(p.k, p);
    }
  }
}
const REF_COUNTRIES = Object.keys(APPELLATIONS);
const refRegions = (ck: string) =>
  Object.entries(APPELLATIONS).flatMap(([c, regions]) => (!ck || countryKey(c) === ck ? Object.keys(regions).filter(Boolean) : []));

// ---- Grapes ----

type Colour = "white" | "red";
const grapeAlias = new Map<string, string>();
for (const [usual, ...others] of GRAPE_SPELLINGS) for (const o of others) grapeAlias.set(key(o), usual);
const REF_GRAPES: { name: string; colour: Colour }[] = (["white", "red"] as const).flatMap((colour) =>
  GRAPES[colour].split("|").map((name) => ({ name, colour })),
);
const refColour = new Map(REF_GRAPES.map((g) => [key(g.name), g.colour]));

/** The colour of grapes a wine type is made from (none for sweet, sparkling, fortified). */
export function colourOf(type: string): Colour | null {
  const t = key(type);
  if (t === "white" || t === "orange") return "white";
  if (t === "red" || t === "rose") return "red";
  return null;
}

/** "Port blend", "others": not grapes, so never suggested as one. */
const NOT_A_GRAPE = /\b(blend|blends|others?|various|varieties|mixed|unknown|etc)\b/i;

/** "62% Grenache Gris, 38% Grenache Blanc" → ["Grenache Gris", "Grenache Blanc"]. */
export function grapesIn(varietal: string): string[] {
  return tidy(varietal)
    .split(/\s*(?:,|;|&|\/|\+|\band\b)\s*/i)
    .map((p) =>
      p
        .replace(/\(?\s*\d+(?:[.,]\d+)?\s*%\s*\)?/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((p) => p && !/\d/.test(p) && p.length <= 40 && !NOT_A_GRAPE.test(p));
}

/** Counts of each spelling, grouped. */
class Tally {
  private m = new Map<string, { n: number; by: Map<string, number> }>();
  add(k: string, spelling: string) {
    const e = this.m.get(k) ?? { n: 0, by: new Map<string, number>() };
    e.n++;
    e.by.set(spelling, (e.by.get(spelling) ?? 0) + 1);
    this.m.set(k, e);
  }
  count = (k: string) => this.m.get(k)?.n ?? 0;
  has = (k: string) => this.m.has(k);
  /** The most used spelling that passes `ok`. */
  best(k: string, ok: (s: string) => boolean = () => true): string | undefined {
    const by = [...(this.m.get(k)?.by ?? [])].filter(([s]) => ok(s));
    by.sort((a, b) => b[1] - a[1] || byName(a[0], b[0]));
    return by[0]?.[0];
  }
  /** Keys, most used first. */
  keys = () => [...this.m].sort((a, b) => b[1].n - a[1].n).map(([k]) => k);
}

export function wineHelp(data: { wines: Row[]; tastings: Row[] }): WineHelp {
  const rows = [...data.wines, ...data.tastings];
  const appell = appellationsOf(data);

  const countries = new Tally();
  const regions = new Tally();
  /** Your wines' places, keyed once (suggestions are worked out on every key press). */
  const places: (Keyed & { location: string; lk: string })[] = [];
  const byLocation = new Map<string, Keyed[]>();
  for (const r of rows) {
    const p = { ...keyed(tidy(r.country), tidy(r.region)), location: tidy(r.location), lk: key(tidy(r.location)) };
    places.push(p);
    if (p.country) countries.add(p.ck, p.country);
    if (p.region) regions.add(p.rk, p.region);
    if (p.lk) byLocation.set(p.lk, [...(byLocation.get(p.lk) ?? []), p]);
  }
  const countryName = (ck: string, fallback: string) => countries.best(ck) ?? fallback;
  const regionName = (rk: string, fallback: string) =>
    regions.best(rk, (s) => !regionTypos.has(key(s))) ?? regionUsual.get(rk) ?? fallback;

  // Grapes: one spelling each (the most careful, then the most used, as for appellations).
  const grapeUse = new Tally();
  const votes = new Map<string, { white: number; red: number }>();
  const blends = new Tally();
  /** Grape or blend → wine type → how often. */
  const byType = new Map<string, Map<string, number>>();
  const countType = (k: string, t: string) => {
    const m = byType.get(k) ?? new Map<string, number>();
    m.set(t, (m.get(t) ?? 0) + 1);
    byType.set(k, m);
  };
  const spellings: string[] = REF_GRAPES.map((g) => g.name);
  const usual = (p: string) => grapeAlias.get(key(p)) ?? p;
  for (const r of rows) {
    const parts = grapesIn(r.varietal ?? "").map(usual);
    const t = key(r.type ?? "");
    const colour = colourOf(t);
    for (const p of parts) {
      const k = key(p);
      grapeUse.add(k, p);
      spellings.push(p);
      if (t) countType(k, t);
      if (colour) {
        const v = votes.get(k) ?? { white: 0, red: 0 };
        v[colour]++;
        votes.set(k, v);
      }
    }
    if (parts.length > 1) {
      const bk = `blend:${parts.map(key).join("|")}`;
      blends.add(bk, parts.join(", "));
      if (t) countType(bk, t);
    }
  }
  const grapeIdx = appellationIndex(spellings);
  const grapeColour = (k: string): Colour | null => {
    const ref = refColour.get(k);
    if (ref) return ref;
    const v = votes.get(k);
    return !v || v.white === v.red ? null : v.white > v.red ? "white" : "red";
  };
  /** Single grapes: yours (named twice or more, or on the reference list), most used first, then the rest of the list. */
  const singles = [
    ...grapeUse
      .keys()
      .filter((k) => grapeUse.count(k) >= 2 || refColour.has(k))
      .map((k) => ({ k, name: grapeIdx.canonical(grapeUse.best(k)!), colour: grapeColour(k) })),
    ...REF_GRAPES.filter((g) => !grapeUse.has(key(g.name)))
      .sort((a, b) => byName(a.name, b.name))
      .map((g) => ({ k: key(g.name), name: grapeIdx.canonical(g.name), colour: g.colour as Colour | null })),
  ];
  /** Blends you've had, in the grapes' usual spellings, most used first. */
  const pastBlends = blends.keys().map((k) => ({
    k,
    n: blends.count(k),
    name: k
      .slice("blend:".length)
      .split("|")
      .map((g) => grapeIdx.canonical(grapeUse.best(g) ?? g))
      .join(", "),
  }));

  return {
    placeFor(location) {
      const lk = key(tidy(location));
      if (!lk) return null;
      const ref = refByKey.get(lk);
      const mine = (byLocation.get(lk) ?? []).filter((p) => p.ck);
      if (mine.length) {
        const cs = new Tally();
        for (const p of mine) cs.add(p.ck, p.country);
        const ck = cs.keys()[0];
        const inCountry = mine.filter((p) => p.ck === ck && p.rk);
        const rs = new Tally();
        for (const p of inCountry) rs.add(p.rk, p.region);
        const rk = rs.keys()[0];
        // A region only when your wines mostly agree on it (Vin de France doesn't have one).
        const region =
          rk && rs.count(rk) * 3 >= inCountry.length * 2
            ? regionName(rk, rs.best(rk)!)
            : ref && ref.ck === ck && ref.rk
              ? regionName(ref.rk, ref.region)
              : "";
        return { country: countryName(ck, cs.best(ck)!), region };
      }
      if (!ref) return null;
      return { country: countryName(ref.ck, ref.country), region: ref.rk ? regionName(ref.rk, ref.region) : "" };
    },

    countries: [
      ...countries.keys().map((ck) => countryName(ck, ck)),
      ...REF_COUNTRIES.filter((c) => !countries.has(countryKey(c))).sort(byName),
    ],

    regions(country) {
      const ck = tidy(country) ? countryKey(tidy(country)) : "";
      const mine = new Tally();
      for (const p of places) if (p.rk && (!ck || p.ck === ck)) mine.add(p.rk, p.region);
      const out = mine.keys().map((rk) => regionName(rk, mine.best(rk)!));
      const seen = new Set(mine.keys());
      const more = refRegions(ck).filter((g) => !seen.has(regionKey(g)) && (seen.add(regionKey(g)), true));
      return [...out, ...more.map((g) => regionName(regionKey(g), g)).sort(byName)];
    },

    locations(country, region) {
      const ck = tidy(country) ? countryKey(tidy(country)) : "";
      const rk = tidy(region) ? regionKey(tidy(region)) : "";
      const fits = (p: Keyed) => (rk ? p.rk === rk : !ck || p.ck === ck);
      const mine = new Tally();
      for (const p of places) if (p.lk && fits(p)) mine.add(p.lk, p.location);
      const out = mine.keys().map((lk) => appell.canonical(mine.best(lk)!));
      const seen = new Set(mine.keys());
      const more = REF.filter((p) => fits(p) && !seen.has(p.k) && (seen.add(p.k), true));
      return [...new Set([...out, ...more.map((p) => p.name).sort(byName)])];
    },

    grapes({ type, blend, typed }) {
      const colour = colourOf(type);
      const tk = key(type);
      const fits = (c: Colour | null) => !colour || !c || c === colour;
      /** How often you've had it in this kind of wine: same colour, or the same type for sparkling, sweet and fortified. */
      const here = (k: string) => {
        let n = 0;
        for (const [t, c] of byType.get(k) ?? []) if (!tk || (colour ? colourOf(t) === colour : t === tk)) n += c;
        return n;
      };
      // Most had in this kind of wine first, then most had overall, then the rest of the list.
      const rank = <T extends { k: string; n: number }>(xs: T[]) =>
        xs.map((x) => ({ ...x, h: here(x.k) })).sort((a, b) => b.h - a.h || b.n - a.n);
      const one = rank(singles.filter((g) => fits(g.colour)).map((g) => ({ ...g, n: grapeUse.count(g.k) })));
      const comma = typed.lastIndexOf(",");
      if (comma >= 0) {
        // Adding to a list of grapes: offer what's typed plus one more.
        const head = typed.slice(0, comma).trim();
        const used = new Set(grapesIn(head).map((p) => key(usual(p))));
        return one.filter((g) => !used.has(g.k)).map((g) => `${head}, ${g.name}`);
      }
      if (/single/i.test(blend)) return one.map((g) => g.name);
      // Blends you've had in this kind of wine sit among the single grapes.
      const had = rank(pastBlends).filter((b) => b.h > 0);
      const mixed = rank([...one.filter((g) => g.n > 0), ...had]);
      return [...new Set([...mixed, ...one.filter((g) => g.n === 0)].map((x) => x.name))];
    },
  };
}

/**
 * Country and region for a newly typed appellation. Fills them when they're empty or
 * still hold what it filled last time, so anything you typed or a label gave stays.
 * Call it from the change handler with the form's current values, not inside a state updater.
 */
export function usePlaceFill(help: WineHelp) {
  const last = useRef<Place>({ country: "", region: "" });
  return (location: string, cur: Place): Partial<Place> => {
    const place = help.placeFor(location);
    if (!place) return {};
    const free = (v: string, auto: string) => !v.trim() || v === auto;
    const out: Partial<Place> = {};
    if (free(cur.country, last.current.country)) out.country = place.country;
    const country = out.country ?? cur.country;
    // A region typed for the country being replaced goes with it.
    const moved = out.country !== undefined && !!cur.country.trim() && countryKey(cur.country) !== countryKey(out.country);
    if (countryKey(country) === countryKey(place.country) && (moved || free(cur.region, last.current.region))) out.region = place.region;
    last.current = { country: out.country ?? last.current.country, region: out.region ?? last.current.region };
    return out;
  };
}
