// Producers and their logo files. Pure functions, no network.
// A logo belongs to a producer by name: "Torbreck.png" is used for every wine
// whose producer is "Torbreck" (ignoring capitals, accents and punctuation).

import { norm, type Tasting, type Wine } from "./data";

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
      bottles: g.wines.reduce((s, w) => s + w.qty, 0),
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
