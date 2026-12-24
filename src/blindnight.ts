// One tasting's blind results: each wine's guesses, how close the misses were, the
// calls you were sure of, the best and worst, and the grapes you missed set
// against your earlier notes. Pure (no React or Graph), so it can be unit-tested.

import {
  blindStats, grapeKeys, GUESS_LABELS, isHit, isMarked, scoreGuess, sureOf, type BlindNote, type GuessLabel, type GuessRow,
} from "./blindmodel";
import { appellationKey } from "./appellations";
import type { LineResult } from "./lineupmodel";
import type { Tasting } from "./data";
import { splitTerms } from "./notesmodel";

export interface NightGuess extends GuessRow {
  sure: boolean;
  /** Missed, but not by much: a vintage one year off, or the wrong region of the right country. */
  near: boolean;
}

export interface NightWine {
  glass: number;
  note: Tasting;
  guesses: NightGuess[];
  hits: number;
  marked: number;
  /** Your earlier notes on this grape and this region (null when it isn't known). */
  grapeSeen: number | null;
  regionSeen: number | null;
}

export interface Clue {
  /** As you wrote it: "Sour cherry", "High acid". */
  text: string;
  /** Share of your earlier notes on the real grape, and on the one you said, with it (0–100). */
  real: number;
  said: number;
}

export interface MissedGrape {
  glass: number;
  was: string;
  said: string;
  /** The grapes compared (the first of each). */
  wasGrape: string;
  saidGrape: string;
  /** 1 = the first time you've taken one for the other. */
  times: number;
  /** Your earlier notes on the real grape. */
  seen: number;
  /** What you wrote that fits one grape better than the other, the most misleading first; null when you have too few notes to tell. */
  clues: Clue[] | null;
}

interface Tally {
  hits: number;
  marked: number;
}

export interface BlindNight extends Tally {
  wines: NightWine[];
  /** Each category, with your usual score over your other blind wines (null when there are too few). */
  fields: Record<GuessLabel, Tally & { usual: number | null }>;
  misses: number;
  near: number;
  /** How the guesses you were sure of did, and the rest (null if none was marked sure). */
  sure: { sure: Tally; unsure: Tally } | null;
  best: NightWine | null;
  worst: NightWine | null;
  missed: MissedGrape[];
}

/** Notes needed on each grape before their clues are compared. */
const ENOUGH = 5;
/** Marked guesses needed in a category before there's a "usual". */
const USUAL = 3;
/** How much more often (in points) a clue must turn up in one grape than the other. */
const TELLS = 15;
const MAX_CLUES = 4;

const share = (t: Tally) => (t.marked ? t.hits / t.marked : 0);
export const percent = (t: Tally): number | null => (t.marked ? Math.round(share(t) * 100) : null);

/** A wine's main grape, as a key: the first one named (a "Bordeaux Blend" is itself). */
const mainGrape = (varietal: string | null | undefined): string => grapeKeys(varietal)[0] ?? "";
/** Its name as written, without any percentage. */
const mainName = (varietal: string) => varietal.split(/[,;/&+]|\band\b/i)[0].replace(/\d+(?:[.,]\d+)?\s*%/g, "").trim() || varietal;

const yearOf = (t: Tasting) => t.yearTasted ?? (t.dateTasted ? Number(t.dateTasted.slice(0, 4)) : null);

/** Whether note `t` was written before `at` (notes with only a year: that year or earlier). */
function before(t: Tasting, at: Tasting): boolean {
  if (t.dateTasted && at.dateTasted) return t.dateTasted.slice(0, 10) < at.dateTasted.slice(0, 10);
  const a = yearOf(t);
  const b = yearOf(at);
  return a !== null && b !== null && (t.dateTasted || at.dateTasted ? a <= b : a < b);
}

const level = (v: string | null) => (v && v.trim() !== "-" ? v.trim().toLowerCase() : "");
const LEVELS = [
  ["acid", "acid"],
  ["tannin", "tannin"],
  ["body", "body"],
] as const;
const aromas = (t: Tasting) => new Set([...splitTerms(t.nose), ...splitTerms(t.taste)].map((x) => x.toLowerCase()));
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What you wrote about this wine that turns up more with one grape than the other. */
function cluesOf(note: Tasting, real: Tasting[], said: Tasting[]): Clue[] | null {
  if (real.length < ENOUGH || said.length < ENOUGH) return null;
  const rate = (list: Tasting[], counts: (t: Tasting) => boolean | null): number | null => {
    const known = list.map(counts).filter((x): x is boolean => x !== null);
    return known.length >= ENOUGH ? Math.round((known.filter(Boolean).length / known.length) * 100) : null;
  };
  const tests: { text: string; counts: (t: Tasting) => boolean | null }[] = [];
  for (const [field, word] of LEVELS) {
    const wrote = level(note[field]);
    if (wrote) tests.push({ text: sentence(`${wrote} ${word}`), counts: (t) => (level(t[field]) ? level(t[field]) === wrote : null) });
  }
  const sets = new Map([...real, ...said].map((t) => [t, aromas(t)] as const));
  for (const term of aromas(note)) {
    tests.push({ text: sentence(term), counts: (t) => (sets.get(t)!.size ? sets.get(t)!.has(term) : null) });
  }
  const all = tests
    .map(({ text, counts }) => ({ text, real: rate(real, counts), said: rate(said, counts) }))
    .filter((c): c is Clue => c.real !== null && c.said !== null && Math.abs(c.real - c.said) >= TELLS);
  // The strongest either way, but always the most misleading one if there is one.
  const strong = [...all].sort((a, b) => Math.abs(b.said - b.real) - Math.abs(a.said - a.real)).slice(0, MAX_CLUES);
  const worst = [...all].sort((a, b) => b.said - b.real - (a.said - a.real))[0];
  if (worst && worst.said > worst.real && !strong.includes(worst)) strong[strong.length - 1] = worst;
  return strong.sort((a, b) => b.said - b.real - (a.said - a.real));
}

const inOrder = (a: Tasting, b: Tasting) =>
  (a.dateTasted ?? "").localeCompare(b.dateTasted ?? "") || (a.tastingId ?? "").localeCompare(b.tastingId ?? "");

/** A tasting's blind results, from its glasses and all your notes; null when nothing guessed there can be marked yet. */
export function blindNight(results: LineResult[], all: Tasting[]): BlindNight | null {
  const glasses = results.filter((r): r is LineResult & { note: Tasting } => !!r.note && isMarked(r.note as BlindNote));
  if (!glasses.length) return null;
  const here = new Set(results.map((r) => r.note?.tastingId).filter(Boolean));
  const others = all.filter((t) => !here.has(t.tastingId));

  const wines = glasses.map(({ note, glass }): NightWine => {
    const sure = sureOf(note.guess!.sure);
    const rows = scoreGuess(note.guess!, note);
    const country = rows.find((r) => r.label === "Country")!.mark === "right";
    const guesses = rows.map((r) => ({
      ...r,
      sure: !!r.said && sure.includes(r.label),
      near: r.mark === "close" || (r.label === "Region" && r.mark === "wrong" && country),
    }));
    const marked = guesses.filter((g) => g.mark !== "none");
    const earlier = others.filter((t) => before(t, note));
    const grape = mainGrape(note.varietal);
    const region = appellationKey(note.region ?? note.location ?? "");
    return {
      glass,
      note,
      guesses,
      hits: marked.filter((g) => isHit(g.mark)).length,
      marked: marked.length,
      grapeSeen: grape ? earlier.filter((t) => mainGrape(t.varietal) === grape).length : null,
      regionSeen: region ? earlier.filter((t) => appellationKey(t.region ?? t.location ?? "") === region).length : null,
    };
  });

  const guesses = wines.flatMap((w) => w.guesses).filter((g) => g.mark !== "none");
  if (!guesses.length) return null;
  const tally = (gs: NightGuess[]): Tally => ({ hits: gs.filter((g) => isHit(g.mark)).length, marked: gs.length });
  const usual = blindStats(others as BlindNote[]).fields;
  const fields = Object.fromEntries(
    GUESS_LABELS.map((l) => [l, { ...tally(guesses.filter((g) => g.label === l)), usual: usual[l].marked >= USUAL ? percent(usual[l]) : null }]),
  ) as BlindNight["fields"];
  const misses = guesses.filter((g) => g.mark !== "right");

  // Best: the most right. Worst: the smallest share right, then the most missed.
  const scored = wines.filter((w) => w.marked > 0);
  const exact = (w: NightWine) => w.guesses.filter((g) => g.mark === "right").length;
  const missedBy = (w: NightWine) => w.marked - w.hits;
  const best = [...scored].sort((a, b) => b.hits - a.hits || share(b) - share(a) || exact(b) - exact(a) || a.glass - b.glass)[0];
  const worst = [...scored].sort((a, b) => share(a) - share(b) || missedBy(b) - missedBy(a) || exact(a) - exact(b) || a.glass - b.glass)[0];
  const apart = !!best && !!worst && share(best) > share(worst);

  // The same grape taken for the same other one, over every blind wine so far.
  const pairOf = (t: Tasting) => {
    const g = scoreGuess(t.guess!, t)[0];
    return g.mark === "wrong" ? `${mainGrape(g.was)}|${mainGrape(g.said)}` : null;
  };
  const mixed = all.filter((t) => isMarked(t as BlindNote)).sort(inOrder).map((t) => ({ id: t.tastingId, pair: pairOf(t) }));
  const missed = wines.flatMap((w): MissedGrape[] => {
    const g = w.guesses[0];
    const pair = pairOf(w.note);
    if (!pair) return [];
    const upTo = mixed.slice(0, mixed.findIndex((m) => m.id === w.note.tastingId) + 1);
    // Compared among wines of the same type (red with red): you could see that much.
    const earlier = others.filter((t) => t.type === w.note.type && before(t, w.note));
    const of = (varietal: string) => earlier.filter((t) => mainGrape(t.varietal) === mainGrape(varietal));
    return [{
      glass: w.glass,
      was: g.was,
      said: g.said,
      wasGrape: mainName(g.was),
      saidGrape: mainName(g.said),
      times: Math.max(1, upTo.filter((m) => m.pair === pair).length),
      seen: w.grapeSeen ?? 0,
      clues: cluesOf(w.note, of(g.was), of(g.said)),
    }];
  });

  return {
    wines,
    ...tally(guesses),
    fields,
    misses: misses.length,
    near: misses.filter((g) => g.near).length,
    sure: guesses.some((g) => g.sure) ? { sure: tally(guesses.filter((g) => g.sure)), unsure: tally(guesses.filter((g) => !g.sure)) } : null,
    best: apart ? best : null,
    worst: apart ? worst : null,
    missed,
  };
}
