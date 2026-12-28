// Producers and their logo files. Pure functions, no network.
// A logo belongs to a producer by name: "Torbreck.png" is used for every wine
// whose producer is "Torbreck" (ignoring capitals, accents and punctuation).

import { norm, type Tasting, type Wine } from "./data";
import { ownedOf } from "./spots";

export function producerKey(producer: string | null | undefined): string {
  return norm(producer);
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|avif)$/i;

/** The producer key a logo file belongs to, or null if it isn't a picture. */
export function logoKeyFromFileName(name: string): string | null {
  if (!IMAGE_EXT.test(name)) return null;
  return producerKey(name.replace(IMAGE_EXT, "")) || null;
}

/** A safe OneDrive file name for a producer's logo. */
export function logoFileName(producer: string, ext: string): string {
  const base = producer
    .replace(/["*:<>?/\\|#%]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  return `${base || "logo"}.${ext}`;
}

export interface Producer {
  key: string;
  /** The spelling used on most rows (the cellar's, if it has any). */
  name: string;
  wines: Wine[];
  bottles: number;
  /** Tasting notes for this producer. */
  notes: number;
}

/**
 * Every producer in the cellar and in your tasting notes: the cellar's first, most wines
 * first, then ones only tasted, most notes first.
 */
export function producerGroups(wines: Wine[], notes: Pick<Tasting, "producer">[] = []): Producer[] {
  type G = { wines: Wine[]; notes: number; spellings: Map<string, number>; noteSpellings: Map<string, number> };
  const map = new Map<string, G>();
  const add = (producer: string | null | undefined, to: (g: G) => Map<string, number>): G | null => {
    const key = producerKey(producer);
    if (!key) return null;
    let g = map.get(key);
    if (!g) map.set(key, (g = { wines: [], notes: 0, spellings: new Map(), noteSpellings: new Map() }));
    const p = String(producer).trim();
    const s = to(g);
    s.set(p, (s.get(p) ?? 0) + 1);
    return g;
  };
  for (const w of wines) add(w.producer, (g) => g.spellings)?.wines.push(w);
  for (const t of notes) {
    const g = add(t.producer, (g) => g.noteSpellings);
    if (g) g.notes++;
  }
  const commonest = (s: Map<string, number>) => [...s.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  return [...map.entries()]
    .map(([key, g]) => ({
      key,
      // The cellar's spelling wins.
      name: commonest(g.spellings.size ? g.spellings : g.noteSpellings),
      wines: g.wines,
      bottles: g.wines.reduce((s, w) => s + ownedOf(w), 0),
      notes: g.notes,
    }))
    .sort((a, b) => b.wines.length - a.wines.length || b.notes - a.notes || a.name.localeCompare(b.name));
}

/**
 * Producers whose names look like the same producer written two ways, e.g.
 * "Torbreck" and "Torbreck Vintners" or "Leflaive" and "Domaine Leflaive":
 * the shorter name (5+ letters) is the start or end of the longer one.
 */
export function similarProducers(groups: Producer[]): [Producer, Producer][] {
  const out: [Producer, Producer][] = [];
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const [a, b] = groups[i].key.length <= groups[j].key.length ? [groups[i], groups[j]] : [groups[j], groups[i]];
      if (a.key.length >= 5 && (b.key.startsWith(a.key) || b.key.endsWith(a.key))) out.push([a, b]);
    }
  }
  return out.sort((x, y) => x[0].name.localeCompare(y[0].name));
}

/** Words that don't tell producers apart ("Domaine", "et Fils"…). */
const COMMON = new Set(
  "domaine domaines dom chateau maison weingut bodega bodegas tenuta cantina cantine azienda agricola cave caves clos winery vineyard vineyards estate vintners champagne pere fils et and the de du des di da del della la le les l d y e von van".split(" "),
);

function nameWords(name: string): string[] {
  const all = name.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const own = all.filter((w) => !COMMON.has(w));
  return own.length ? own : all;
}

/** The same word, give or take a slip of the pen (a letter or two in longer words). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const slips = Math.min(a.length, b.length) >= 7 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0;
  if (Math.abs(a.length - b.length) > slips) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= slips;
}

/**
 * The ones whose names are closest to `name`, best first: at least half their words
 * in common, e.g. "Chateau Climens" for "Climens". Only for putting likely ones first in a list.
 */
export function closestNames<T>(name: string, list: T[], nameOf: (x: T) => string, max = 5): T[] {
  const words = nameWords(name);
  return list
    .map((x) => {
      const theirs = nameWords(nameOf(x));
      const hits = words.filter((w) => theirs.some((t) => sameWord(w, t))).length;
      return { x, score: (2 * hits) / (words.length + theirs.length || 1) };
    })
    .filter((s) => s.score >= 0.5)
    .sort((a, b) => b.score - a.score || nameOf(a.x).localeCompare(nameOf(b.x)))
    .slice(0, max)
    .map((s) => s.x);
}
