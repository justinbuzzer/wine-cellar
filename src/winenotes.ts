// Tasting notes for a wine: this exact wine, and other vintages of it. Pure, for unit testing.

import { norm, type Tasting, type Wine } from "./data";
import { newestFirst } from "./notesearch";

export interface WineNotes {
  /** Notes linked to this wine, newest first. */
  linked: Tasting[];
  /** Not linked, but the same wine and vintage (and disgorgement), newest first. */
  likely: Tasting[];
  /** linked and likely together, newest first. */
  these: Tasting[];
  /** The same wine in other vintages (or other disgorgements), newest vintage first. */
  otherVintages: Tasting[];
  /** Average score of `these`, to one decimal, or null when none are scored. */
  average: number | null;
  /** Average score of otherVintages (whole number), or null. */
  otherAverage: number | null;
}

const avg1 = (ts: Tasting[]) => {
  const scored = ts.filter((t) => t.score !== null);
  return scored.length ? Math.round((scored.reduce((s, t) => s + (t.score ?? 0), 0) / scored.length) * 10) / 10 : null;
};

/**
 * A cellar wine's notes: linked ones, unlinked ones on the same wine and vintage, and other
 * vintages. The same matching as the wine page's drop-downs (relatedNotes), so the wine page,
 * the Wine list sheet and a note's page always agree.
 */
export function notesForWine(wine: Wine, tastings: Tasting[], wines: Wine[]): WineNotes {
  const byId = new Map(wines.map((w) => [w.wineId ?? "", w] as const));
  const me = identOf(wine, wine.producer);
  const linked: Tasting[] = [];
  const likely: Tasting[] = [];
  const otherVintages: Tasting[] = [];
  for (const t of tastings) {
    if (wine.wineId && t.wineId === wine.wineId) linked.push(t);
    else {
      const o = noteIdent(t, byId);
      if (o.vintage === me.vintage ? !t.wineId && (sameWine(me, o) || o.name === me.name) : sameWine(me, o)) {
        (o.vintage === me.vintage ? likely : otherVintages).push(t);
      }
    }
  }
  const scored = otherVintages.filter((t) => t.score !== null);
  const these = [...linked, ...likely].sort(newestFirst);
  return {
    linked: linked.sort(newestFirst),
    likely: likely.sort(newestFirst),
    these,
    otherVintages: otherVintages.sort(byVintage),
    average: avg1(these),
    otherAverage: scored.length ? Math.round(scored.reduce((s, t) => s + (t.score ?? 0), 0) / scored.length) : null,
  };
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

interface Ident {
  /** Producer, ignoring Domaine/Chateau… ("" when there's none). */
  pk: string;
  /** The wine, any vintage. */
  key: string;
  /** Vintage and disgorgement year. */
  vintage: string;
  /** The whole name, for notes without a producer. */
  name: string;
}

function identOf(src: Pick<Tasting, "name" | "vintage">, producer: string | null | undefined): Ident {
  return {
    pk: producerMatchKey(producer),
    key: wineMatchKey(src.name, producer),
    vintage: `${src.vintage ?? ""}|${disgorged(src.name) ?? ""}`,
    name: norm(src.name),
  };
}

/** What a note is about, from its cellar wine when it's linked. */
function noteIdent(t: Tasting, byId: Map<string, Wine>): Ident {
  const linked = t.wineId ? byId.get(t.wineId) : undefined;
  return identOf(linked ?? t, linked?.producer ?? t.producer);
}

/** The same wine (any vintage): the same producer and wine; without a producer, the same name. */
function sameWine(a: Ident, b: Ident): boolean {
  return a.pk && b.pk ? a.pk === b.pk && a.key === b.key : !!a.name && a.name === b.name;
}

/** Every note you've written on the same wine as `t`, across vintages (the wine page's matching). */
export function notesLikeNote(t: Tasting, tastings: Tasting[], wines: Wine[]): NoteFamily {
  const byId = new Map(wines.map((w) => [w.wineId ?? "", w] as const));
  const me = noteIdent(t, byId);
  const ids = new Map(tastings.map((x) => [x, noteIdent(x, byId)] as const));
  const same = (x: Tasting) => (!!t.wineId && x.wineId === t.wineId) || sameWine(me, ids.get(x)!);
  const vintageOf = (x: Tasting) => ids.get(x)?.vintage ?? me.vintage;
  const family = tastings.filter(same);
  const others = family.filter((x) => x.tastingId !== t.tastingId);
  const thisVintage = others.filter((x) => vintageOf(x) === me.vintage).sort(newestFirst);
  const otherVintages = others.filter((x) => vintageOf(x) !== me.vintage).sort(byVintage);
  const all = family.some((x) => x.tastingId === t.tastingId) ? family : [t, ...family];
  return { thisVintage, otherVintages, all, vintages: new Set(all.map(vintageOf)).size, average: avg1(all) };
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
  if (cut >= 0 && !producerRun(raw.slice(0, cut), new Set(pw))) cut = -1;
  const rest = (cut >= 0 ? raw.slice(cut + 1) : raw).join(" ").replace(/^[\s,–—:/-]+/, "");
  return rest || String(name ?? "");
}

/**
 * Whether the words in front of the producer's last word are still the producer: its own
 * words, Domaine/Chateau…, articles, and up to two first names ("Domaine Jean-Claude Ramonet").
 * Not when a wine's own word comes before an article ("Plantiers de Haut Brion" is a wine).
 */
function producerRun(before: string[], pw: Set<string>): boolean {
  let names = 0;
  let afterArticle = false;
  for (let i = before.length - 1; i >= 0; i--) {
    const ws = words(before[i]);
    if (!ws.length) continue;
    if (ws.every((w) => pw.has(w) || PRODUCER_PREFIX.has(w))) afterArticle = false;
    else if (ws.every((w) => ARTICLES.has(w))) afterArticle = true;
    else if (afterArticle || ++names > 2) return false;
  }
  return true;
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
    // Years (and two-digit years) don't make it another wine; numbered cuvées (890, 904) do.
    .filter((w) => !drop.has(w) && !NOT_THE_WINE.has(w) && !/^(\d{2}|(19|20)\d{2})$/.test(w));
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
  /** The producer's other wines, best score first; each wine's notes newest vintage first. */
  sameProducer: ProducerWine[];
}

const vintageOrder = (t: Pick<Tasting, "vintage" | "name">) => (typeof t.vintage === "number" ? t.vintage : -1) * 10000 + (disgorged(t.name) ?? 0);
/** Newest vintage (then disgorgement) first, then newest note. */
const byVintage = (a: Tasting, b: Tasting) => vintageOrder(b) - vintageOrder(a) || newestFirst(a, b);

/**
 * The producer's other wines you've noted (this wine, any vintage, is left out: see
 * notesForWine). A note linked to a cellar wine is matched by that wine's producer and name.
 */
export function relatedNotes(wine: Wine, tastings: Tasting[], wines: Wine[]): RelatedNotes {
  const pk = producerMatchKey(wine.producer);
  if (!pk) return { sameProducer: [] };
  const byId = new Map(wines.map((w) => [w.wineId ?? "", w] as const));
  const myKey = wineMatchKey(wine.name, wine.producer);
  const groups = new Map<string, ProducerWine>();
  for (const t of tastings) {
    if (t.wineId && t.wineId === wine.wineId) continue;
    const linked = t.wineId ? byId.get(t.wineId) : undefined;
    const producer = linked?.producer ?? t.producer;
    if (producerMatchKey(producer) !== pk) continue;
    const src = linked ?? t;
    const key = wineMatchKey(src.name, producer);
    if (key === myKey) continue;
    const g = groups.get(key) ?? { name: nameAfterProducer(src.name, producer), type: null, notes: [], best: null };
    g.notes.push(t);
    if (!g.type) g.type = linked?.type ?? t.type ?? null;
    if (t.score !== null && (g.best === null || t.score > g.best)) g.best = t.score;
    groups.set(key, g);
  }
  const sameProducer = [...groups.values()]
    .map((g) => ({ ...g, notes: g.notes.sort(byVintage) }))
    .sort((a, b) => (b.best ?? -1) - (a.best ?? -1) || a.name.localeCompare(b.name));
  return { sameProducer };
}
