// Tasting notes for a wine: this exact wine, and other vintages of it. Pure, for unit testing.

import { norm, shortName, type Tasting, type Wine } from "./data";
import { newestFirst } from "./notesearch";

export interface WineNotes {
  /** Notes on this wine and vintage, newest first. */
  these: Tasting[];
  /** Notes on other vintages of the same producer + name, newest vintage first. */
  otherVintages: Tasting[];
  /** Average score of `these`, to one decimal, or null when none are scored. */
  average: number | null;
}

export function notesForWine(wine: Wine, tastings: Tasting[]): WineNotes {
  const sameName = (t: Tasting) =>
    norm(t.name) === norm(wine.name) && (!t.producer || !wine.producer || norm(t.producer) === norm(wine.producer));
  const sameVintage = (t: Tasting) => String(t.vintage ?? "") === String(wine.vintage ?? "");
  // Linked by WineID, or (for notes without one) the same wine and vintage by name.
  const isThis = (t: Tasting) => (t.wineId ? t.wineId === wine.wineId : sameName(t) && sameVintage(t));

  const these = tastings.filter(isThis).sort(newestFirst);
  const otherVintages = tastings
    .filter((t) => !isThis(t) && sameName(t) && !sameVintage(t))
    .sort((a, b) => vintageNum(b) - vintageNum(a) || newestFirst(a, b));
  const scored = these.filter((t) => t.score !== null);
  const average = scored.length
    ? Math.round((scored.reduce((s, t) => s + (t.score ?? 0), 0) / scored.length) * 10) / 10
    : null;
  return { these, otherVintages, average };
}

const vintageNum = (t: Tasting) => (typeof t.vintage === "number" ? t.vintage : -1);

/** Same producer (or one of them blank) and the same wine name, whatever the vintage. */
export function sameWineAnyVintage(a: Pick<Tasting, "producer" | "name">, b: Pick<Tasting, "producer" | "name">): boolean {
  if (a.producer && b.producer && norm(a.producer) !== norm(b.producer)) return false;
  const na = norm(a.name);
  const nb = norm(b.name);
  if (na && na === nb) return true;
  const sa = norm(shortName(a));
  return !!sa && sa === norm(shortName(b));
}

export interface NoteFamily {
  /** Other notes on this vintage, newest first. */
  thisVintage: Tasting[];
  /** Notes on other vintages, newest vintage first (then newest note). */
  otherVintages: Tasting[];
  /** All notes on the wine, this one included. */
  all: Tasting[];
  vintages: number;
  /** Average score of all notes on the wine, to one decimal. */
  average: number | null;
}

/** Every note you've written on the same wine as `t`, across vintages. */
export function notesLikeNote(t: Tasting, tastings: Tasting[]): NoteFamily {
  const sameVintage = (x: Tasting) => String(x.vintage ?? "") === String(t.vintage ?? "");
  const family = tastings.filter((x) => (t.wineId && x.wineId === t.wineId) || sameWineAnyVintage(t, x));
  const others = family.filter((x) => x.tastingId !== t.tastingId);
  const thisVintage = others.filter(sameVintage).sort(newestFirst);
  const otherVintages = others.filter((x) => !sameVintage(x)).sort((a, b) => vintageNum(b) - vintageNum(a) || newestFirst(a, b));
  const all = family.some((x) => x.tastingId === t.tastingId) ? family : [t, ...family];
  const scored = all.filter((x) => x.score !== null);
  return {
    thisVintage,
    otherVintages,
    all,
    vintages: new Set(all.map((x) => String(x.vintage ?? ""))).size,
    average: scored.length ? Math.round((scored.reduce((s, x) => s + (x.score ?? 0), 0) / scored.length) * 10) / 10 : null,
  };
}

// ---- Related notes on a wine's page: other vintages, and the producer's other wines ----

const plain = (s: string) => s.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/['’`]/g, "");
const words = (s: string | null | undefined): string[] => plain(String(s ?? "")).split(/[^a-z0-9]+/).filter(Boolean);

/** Words in front of a producer's name that don't tell producers apart ("Domaine X" is X). */
const PRODUCER_PREFIX = new Set([
  "domaine", "domaines", "domain", "domane", "dom", "chateau", "maison", "champagne", "bodegas", "bodega", "weingut",
  "tenuta", "cantina", "azienda", "agricola", "celler", "cellier", "cave", "caves", "quinta", "fattoria",
]);
const ARTICLES = new Set(["de", "du", "des", "d", "la", "le", "les", "l"]);

/** A producer, ignoring a leading Domaine/Chateau/Weingut…, articles, accents and punctuation. */
export function producerMatchKey(p: string | null | undefined): string {
  const t = words(p);
  let i = 0;
  while (i < t.length - 1 && (PRODUCER_PREFIX.has(t[i]) || ARTICLES.has(t[i]))) i++;
  return t.slice(i).join(" ");
}

/**
 * The wine's name after the producer: "Domaine Jean-Claude Ramonet Chassagne 1er Boudriotte"
 * → "Chassagne 1er Boudriotte". Looks for the producer's last word near the start; else the
 * name as it is (less a leading Domaine/Chateau…).
 */
export function nameAfterProducer(name: string | null | undefined, producer: string | null | undefined): string {
  const raw = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  const pw = words(producer).filter((w) => !PRODUCER_PREFIX.has(w) && !ARTICLES.has(w));
  const last = pw[pw.length - 1];
  let cut = -1;
  if (last) {
    for (let i = 0; i < Math.min(raw.length - 1, 8); i++) if (words(raw[i]).includes(last)) cut = i;
  }
  const rest = (cut >= 0 ? raw.slice(cut + 1) : raw).join(" ").replace(/^[\s,–—:/-]+/, "");
  return rest || String(name ?? "");
}

/** Words that don't make it a different wine: bottle size, disgorgement, base year. */
const NOT_THE_WINE = new Set([...PRODUCER_PREFIX, ...ARTICLES, "et", "and", "the", "of", "half", "magnum", "nv", "bottle", "disgorged", "disgorge", "disgorgement", "disg", "base", "ml", "375ml", "cl", "50cl", "vo"]);
const SAME_WORD: Record<string, string> = {
  premier: "1er", st: "saint", ste: "sainte", vv: "vieilles vignes", grande: "grand", bdb: "blanc de blanc",
  lieux: "lieu", dits: "dit", vielles: "vieilles",
};
const singular = (w: string) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/** The wine itself (any vintage): its name after the producer, without size, disgorgement or years. */
export function wineMatchKey(name: string | null | undefined, producer: string | null | undefined): string {
  const drop = new Set(words(producer));
  const out = words(nameAfterProducer(name, producer))
    .flatMap((w) => (SAME_WORD[w] ?? w).split(" "))
    .map(singular)
    .filter((w) => w.length > 1 && !drop.has(w) && !NOT_THE_WINE.has(w) && !/^\d{2,4}$/.test(w));
  return [...new Set(out)].sort().join(" ");
}

/** The disgorgement year in a name ("Disgorged 2008", "Disgorged 08"), or null. */
export function disgorged(name: string | null | undefined): number | null {
  const m = /disgorg\w*\s*(?:in\s*)?'?(\d{2}|\d{4})\b/i.exec(String(name ?? ""));
  if (!m) return null;
  const n = Number(m[1]);
  return m[1].length === 2 ? 2000 + n : n;
}

/** "2016", "NV" or "NV · disg. 2008". */
export function vintageLabel(t: Pick<Tasting, "vintage" | "name">): string {
  const d = disgorged(t.name);
  return [t.vintage ?? "–", d ? `disg. ${d}` : null].filter(Boolean).join(" · ");
}

export interface ProducerWine {
  /** The wine's name after the producer. */
  name: string;
  /** Red, White, Sparkling… (from the cellar wine, else the notes), or null. */
  type: string | null;
  notes: Tasting[];
  best: number | null;
}

export interface RelatedNotes {
  /** Not linked, but the same wine, vintage (and disgorgement). */
  likely: Tasting[];
  /** The same wine in other vintages (or other disgorgements), newest first. */
  otherVintages: Tasting[];
  /** Average score of otherVintages (whole number), or null. */
  otherAverage: number | null;
  /** The producer's other wines, best score first; each wine's notes newest vintage first. */
  sameProducer: ProducerWine[];
}

const vintageOrder = (t: Pick<Tasting, "vintage" | "name">) => (typeof t.vintage === "number" ? t.vintage : -1) * 10000 + (disgorged(t.name) ?? 0);

/**
 * Notes related to a cellar wine. A note linked to a cellar wine is matched by that wine's
 * name and vintage (so differently worded notes still fall in place); others by their own.
 * For non-vintage wines the disgorgement year counts like a vintage. Notes linked to this
 * wine are left out (they're its own notes).
 */
export function relatedNotes(wine: Wine, tastings: Tasting[], wines: Wine[]): RelatedNotes {
  const empty: RelatedNotes = { likely: [], otherVintages: [], otherAverage: null, sameProducer: [] };
  const pk = producerMatchKey(wine.producer);
  if (!pk) return empty;
  const byId = new Map(wines.map((w) => [w.wineId ?? "", w] as const));
  const myKey = wineMatchKey(wine.name, wine.producer);
  const myVintage = `${wine.vintage ?? ""}|${disgorged(wine.name) ?? ""}`;
  const likely: Tasting[] = [];
  const other: Tasting[] = [];
  const groups = new Map<string, ProducerWine>();
  for (const t of tastings) {
    if (t.wineId && t.wineId === wine.wineId) continue;
    const linked = t.wineId ? byId.get(t.wineId) : undefined;
    const producer = linked?.producer ?? t.producer;
    if (producerMatchKey(producer) !== pk) continue;
    const src = linked ?? t;
    const key = wineMatchKey(src.name, producer);
    const vintage = `${src.vintage ?? ""}|${disgorged(src.name) ?? ""}`;
    if (key === myKey) {
      if (vintage === myVintage) {
        if (!t.wineId) likely.push(t);
      } else other.push(t);
      continue;
    }
    const g = groups.get(key) ?? { name: nameAfterProducer(src.name, producer), type: null, notes: [], best: null };
    g.notes.push(t);
    if (!g.type) g.type = linked?.type ?? t.type ?? null;
    if (t.score !== null && (g.best === null || t.score > g.best)) g.best = t.score;
    groups.set(key, g);
  }
  const byVintage = (a: Tasting, b: Tasting) => vintageOrder(b) - vintageOrder(a) || newestFirst(a, b);
  other.sort(byVintage);
  const scored = other.filter((t) => t.score !== null);
  const sameProducer = [...groups.values()]
    .map((g) => ({ ...g, notes: g.notes.sort(byVintage) }))
    .sort((a, b) => (b.best ?? -1) - (a.best ?? -1) || a.name.localeCompare(b.name));
  return {
    likely: likely.sort(newestFirst),
    otherVintages: other,
    otherAverage: scored.length ? Math.round(scored.reduce((s, t) => s + (t.score ?? 0), 0) / scored.length) : null,
    sameProducer,
  };
}
