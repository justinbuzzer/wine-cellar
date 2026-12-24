// Tastings: one record for each tasting, planned or done (Notes tab › Tastings).
// A planned one holds bottles back (reserved); a done one keeps what was poured,
// each glass with its note and score, blind guesses included, whether the wine
// came from the cellar or not. Also here: the 🔒 Reserve sheet on a wine's page,
// the tags that show what's held, the guard that keeps reservations within the
// bottles you have, and the one-time move of tastings to their own sheet.

import { Icon } from "../icons";
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { shortName, type Cell, type Wine } from "../data";
import { LOCATIONS, placeName } from "../locations";
import { LogoDialog, useLogos } from "../logos";
import { bottleShape } from "../space";
import {
  localToday, newTastingId, occasionsOf, reservedByWine, tastingDay, tastingTitle, trimChanges, withHeaders,
  type Cut, type Held, type Occasion, type RsRow,
} from "../reservemodel";
import { legacyLinks, lineResults, pourOf, summarise, type LineResult } from "../lineupmodel";
import { changeReserves, moveTastings, restoreReserved, rowCells } from "../reserves";
import { isBlindTasting, useOccasions, useSaveOccasion } from "../occasions";
import { blindOrder, isBlind } from "../reveal";
import { go, href } from "../router";
import { placementOf, spotName } from "../spots";
import { isNya } from "../stocktakemodel";
import { describeError, useSyncInfo, useWorkbook } from "../store";
import { bottles, Fold, Modal, TypeDot, useToast } from "../ui";
import { TYPE_ORDER, typeLabel } from "../winelist";
import BlindNight from "./BlindNight";
import { NotesModes } from "./Notes";
import { spotHref } from "./Storage";
import { NoteButton, NotesActions, PastSummary, ScoreBox } from "./LineUp";
import OpenLineUp from "./OpenLineUp";
import PullList from "./PullList";
import TastingReveal from "./TastingReveal";
import type { Bottle3D } from "./Bottles3D";

// The 3D line-up (three.js) loads only when a tasting is opened.
const Bottles3DView = lazy(() => import("./Bottles3D"));

/** Each wine's reserved bottles (WineID → total and by tasting). */
export function useHeld(): Map<string, Held> {
  const { data } = useWorkbook();
  return useMemo(() => reservedByWine(data.reserved), [data.reserved]);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const wineTitle = (w: Pick<Wine, "producer" | "name" | "vintage"> & Partial<Wine>) =>
  [w.producer, shortName(w as Wine), w.vintage].filter(Boolean).join(" ");

// ---- routes -------------------------------------------------------------------------

/** #/tastings, #/tastings/new, #/tastings/<id>, …/<id>/pull, …/<id>/reveal. */
export default function Tastings({ arg, sub }: { arg?: string; sub?: string }) {
  if (!arg) return <Index />;
  if (arg === "new") return <Editor id={null} />;
  if (sub === "pull" || sub === "reveal") return <TastingSub id={arg} sub={sub} />;
  return <Editor id={arg} />;
}

/** "Tonight", "Sat 13 Dec" or "No date". */
const whenText = (date: string | null, today: string) => (date === today ? "Tonight" : date ? tastingDay(date, today) : "No date");

function TastingSub({ id, sub }: { id: string; sub: "pull" | "reveal" }) {
  const t = useOccasions().find((x) => x.id === id);
  if (!t) return <NotFound />;
  return sub === "pull" ? <PullList t={t} /> : <TastingReveal key={id} t={t} />;
}

function NotFound() {
  return (
    <section className="card">
      <p>That tasting wasn't found. It may have been deleted.</p>
      <a href={href("tastings")}>← Tastings</a>
    </section>
  );
}

function Index() {
  const list = useOccasions();
  const today = localToday();
  const planned = list.filter((t) => !t.past);
  const past = list.filter((t) => t.past);
  const link = (t: Occasion) => href(`tastings/${encodeURIComponent(t.id)}`);
  return (
    <>
      <NotesModes on="tastings" />
      <div className="card-head">
        <h2 className="st-title">Tastings</h2>
        <button className="primary small" onClick={() => go("tastings/new")}>+ New</button>
      </div>
      {list.length === 0 ? (
        <section className="card">
          <p>No tastings yet.</p>
        </section>
      ) : (
        <>
          {planned.length > 0 && <h3 className="rs-sub">Planned</h3>}
          {planned.map((t) => {
            const wines = new Set(t.rows.map((r) => r.wineId)).size;
            const notes = t.notes.length + t.drafts.length;
            const what = [
              wines ? plural(wines, "wine") : null,
              t.rows.length ? (t.opened ? `${t.opened} of ${t.opened + t.held} opened` : `${t.held} reserved`) : null,
              notes ? plural(notes, "note") : null,
              t.where || null,
            ].filter(Boolean).join(" · ");
            return (
              <a key={t.id} className="card gb-order gb-order-row" href={link(t)}>
                <span className="gb-order-text">
                  <strong><Icon name="lock" /> {tastingTitle(t)}</strong>
                  {what && <span className="muted small">{what}</span>}
                </span>
                <span className="small sl-when muted">{whenText(t.date, today)}</span>
              </a>
            );
          })}
          {past.length > 0 && <h3 className="rs-sub">Past</h3>}
          {past.map((t) => {
            const s = summarise(lineResults(t));
            const waiting = blindOrder(t.drafts).length;
            return (
              <a key={t.id} className="card gb-order gb-order-row" href={link(t)}>
                <span className="gb-order-text">
                  <strong><Icon name={isBlindTasting(t) ? "blind" : "glass"} /> {tastingTitle(t)}</strong>
                  <span className="muted small">
                    {[
                      s.wines ? plural(s.wines, "wine") : null,
                      s.avg !== null ? `avg ${s.avg}` : null,
                      s.guessed ? `${s.right} of ${s.guessed} guesses right` : null,
                      t.where || null,
                    ].filter(Boolean).join(" · ")}
                    {waiting > 0 && <> <span className="ws-tag"><Icon name="blind" /> {waiting} to reveal</span></>}
                    {t.held > 0 && <> <span className="ws-tag ws-held"><Icon name="lock" /> {t.held} left</span></>}
                  </span>
                </span>
                <span className="small sl-when muted">{t.date ? tastingDay(t.date, today) : ""}</span>
              </a>
            );
          })}
        </>
      )}
    </>
  );
}

// ---- one tasting ------------------------------------------------------------------

interface DLine {
  key: string;
  /** Saved row; none for wines added since the last save. */
  rowId?: string;
  wineId: string;
  bottles: number;
  /** Opened for the tasting (saved rows only). */
  opened: number;
}
interface Draft {
  name: string;
  date: string;
  where: string;
  lines: DLine[];
  /** Every glass's key, in pouring order (wines just added aren't in it yet: they follow the other reserved ones). */
  order: string[];
}

const draftOf = (t: Occasion | undefined): Draft => ({
  name: t?.name ?? "",
  date: t?.date ?? "",
  where: t?.where ?? "",
  lines: (t?.rows ?? []).map((r) => ({ key: r.rowId, rowId: r.rowId, wineId: r.wineId, bottles: r.bottles, opened: r.opened })),
  order: t ? lineResults(t).map((r) => r.key) : [],
});
const same = (a: Draft, b: Draft) =>
  a.name.trim() === b.name.trim() &&
  a.date === b.date &&
  a.where.trim() === b.where.trim() &&
  a.lines.length === b.lines.length &&
  a.lines.every((l, i) => l.rowId === b.lines[i].rowId && l.bottles === b.lines[i].bottles) &&
  a.order.join() === b.order.join();

/** Which of a tasting's cards you opened or closed, kept while the app is open (so coming back from a note finds them as they were). */
const foldsOf = new Map<string, { wines?: boolean; blind?: boolean }>();

let keyN = 0;
const newKey = () => `rs-${Date.now()}-${keyN++}`;

type Item = { kind: "line"; key: string; l: DLine } | { kind: "glass"; key: string; r: LineResult };

/** The changed notes or drafts, over the ones on screen. */
const merged = <T,>(all: T[], changed: T[], id: (x: T) => string | null): T[] => {
  const by = new Map(changed.map((x) => [id(x), x] as const));
  return all.map((x) => by.get(id(x)) ?? x);
};

function Editor({ id }: { id: string | null }) {
  const { data, putReserves } = useWorkbook();
  const logos = useLogos();
  const saveIt = useSaveOccasion();
  const toast = useToast();
  const held = useHeld();
  const ft = data.prefs.features;
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  const all = useOccasions();
  const tasting = useMemo(() => (id ? all.find((t) => t.id === id) : undefined), [all, id]);
  const base = useMemo(() => draftOf(tasting), [tasting]);
  const [draft, setDraft] = useState<Draft>(base);
  const [details, setDetails] = useState(!id);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The open line-up sheet: every bottle, or just one wine's row. */
  const [opening, setOpening] = useState<{ only?: string } | null>(null);
  const [best, setBest] = useState(true);
  const [, redraw] = useState(0);
  const folds = foldsOf.get(id ?? "") ?? {};
  const [dragKey, setDragKey] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const changed = !tasting || !same(draft, base);
  const results = useMemo(() => (tasting ? lineResults(tasting) : []), [tasting]);
  // Changes made elsewhere (a bottle opened, a stocktake…) show here unless you're editing.
  const lastBase = useRef(base);
  useEffect(() => {
    const prev = lastBase.current;
    lastBase.current = base;
    setDraft((d) => (same(d, prev) ? base : d));
  }, [base]);
  // Dragging a wine: followed on the whole page, since the lines move under the
  // pointer. Near the top or bottom of the screen the page scrolls along.
  useEffect(() => {
    if (!dragKey) return;
    let y: number | null = null;
    const place = () => {
      if (!listRef.current || y === null) return;
      const at = y;
      const others = [...listRef.current.querySelectorAll<HTMLElement>("[data-line]")].filter((el) => el.dataset.line !== dragKey);
      const to = others.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2 < at;
      }).length;
      const keys = others.map((el) => el.dataset.line ?? "");
      const order = [...keys.slice(0, to), dragKey, ...keys.slice(to)];
      setDraft((d) => (d.order.join() === order.join() ? d : { ...d, order }));
    };
    const move = (e: PointerEvent) => {
      y = e.clientY;
      place();
    };
    const scroll = window.setInterval(() => {
      if (y === null) return;
      const by = y < 90 ? -10 : y > window.innerHeight - 90 ? 10 : 0;
      if (!by) return;
      window.scrollBy(0, by);
      place();
    }, 16);
    const up = () => setDragKey(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.clearInterval(scroll);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [dragKey]);

  if (id && !tasting && !busy) return <NotFound />;
  const past = tasting?.past ?? false;
  const today = localToday();
  const resultOf = (rowId?: string) => results.find((r) => r.row && r.row.rowId === rowId);
  const { best: topScore, wines: poured } = summarise(results);
  // Every glass in the order being set: the reserved wines, and the notes and drafts written at it.
  const others = results.filter((r) => !r.row);
  const placed = new Map(draft.order.map((key, i) => [key, i] as const));
  const lastLine = Math.max(-1, ...draft.lines.map((l) => placed.get(l.key) ?? -1));
  const placeOf = (it: Item) => placed.get(it.key) ?? (it.kind === "line" ? lastLine + 0.5 : 9999);
  const items = [
    ...draft.lines.map((l): Item => ({ kind: "line", key: l.key, l })),
    ...others.map((r): Item => ({ kind: "glass", key: r.key, r })),
  ].sort((a, b) => placeOf(a) - placeOf(b));
  const glassOf = new Map(items.map((it, i) => [it.key, i + 1] as const));
  const scoreOf = (it: Item) => (it.kind === "line" ? resultOf(it.l.rowId)?.score : it.r.score) ?? -1;
  // (With one wine tasted there's no Best first / Pour order choice.)
  const byScore = past && best && poured > 1;
  const shown = byScore ? [...items].sort((a, b) => scoreOf(b) - scoreOf(a)) : items;
  const canDrag = !byScore && items.length > 1;
  const night = (tasting?.opened ?? 0) > 0;
  const fold = (which: "wines" | "blind", open: boolean) => {
    foldsOf.set(id ?? "", { ...folds, [which]: open });
    redraw((n) => n + 1);
  };
  // The wines start open while a tasting is being planned or poured, and folded once it's past.
  const winesOpen = folds.wines ?? !past;
  const tastingHref = (path: string) => `${path}/${encodeURIComponent(tasting?.id ?? "")}`;

  // Pouring order: press a wine's handle and drag it (see the effect above).
  const onGripDown = (e: RPointerEvent<HTMLElement>, key: string) => {
    e.preventDefault();
    setDragKey(key);
  };

  const grip = (key: string) =>
    canDrag && (
      <span
        className="rs-grip"
        role="button"
        aria-label="Drag to change the pouring order"
        title="Drag to change the pouring order"
        onPointerDown={(e) => onGripDown(e, key)}
      >
        ⋮⋮
      </span>
    );

  /** Bottles of this wine held by other tastings. */
  const elsewhere = (wineId: string) => (held.get(wineId)?.by ?? []).filter((b) => b.id !== id).reduce((s, b) => s + b.bottles, 0);
  const maxFor = (wineId: string) => Math.max(0, (wineById.get(wineId)?.qty ?? 0) - elsewhere(wineId));
  const setLine = (key: string, n: number) => setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, bottles: n } : l)) }));
  const total = draft.lines.reduce((s, l) => s + l.bottles, 0);

  async function save() {
    const name = draft.name.trim();
    if (!name) {
      setDetails(true);
      toast({ text: "Give the tasting a name.", error: true });
      return;
    }
    const tastingId = id ?? newTastingId();
    const date = draft.date || null;
    const where = draft.where.trim();
    const today = localToday();
    const saved = new Map((tasting?.rows ?? []).map((r) => [r.rowId, r] as const));
    const set: { rowId: string; cells: Record<string, Cell> }[] = [];
    const add: Record<string, Cell>[] = [];
    for (const l of draft.lines) {
      const r = l.rowId ? saved.get(l.rowId) : undefined;
      // A wine already opened for the tasting can have none left held.
      const n = Math.max(l.opened > 0 ? 0 : 1, Math.min(l.bottles, maxFor(l.wineId) || l.bottles));
      const pour = glassOf.get(l.key)!;
      if (r) {
        const cells: Record<string, Cell> = {};
        if (r.bottles !== n) cells.Bottles = n;
        if (r.pour !== pour) cells.Pour = pour;
        if (Object.keys(cells).length) set.push({ rowId: r.rowId, cells });
      } else {
        const w = wineById.get(l.wineId);
        add.push(rowCells({ tastingId, wineId: l.wineId, producer: w?.producer ?? null, name: w?.name ?? null, vintage: w?.vintage ?? null, bottles: n, pour }, today));
      }
    }
    const remove = (tasting?.rows ?? []).filter((r) => !draft.lines.some((l) => l.rowId === r.rowId)).map((r) => r.rowId);
    // Notes and drafts get a place too once they're anywhere but after the reserved wines in the order written.
    const asWritten = items.slice(draft.lines.length).map((it) => it.key).join() === others.map((r) => r.key).join();
    const move = !asWritten || others.some((r) => pourOf(r) !== null) ? others.filter((r) => pourOf(r) !== glassOf.get(r.key)) : [];
    const order = {
      notes: move.flatMap((r) => (r.note?.tastingId ? [{ id: r.note.tastingId, pour: glassOf.get(r.key)! }] : [])),
      drafts: move.flatMap((r) => (r.draft ? [{ id: r.draft.draftId, pour: glassOf.get(r.key)! }] : [])),
    };
    const header = !tasting || name !== tasting.name || date !== tasting.date || where !== tasting.where ? { id: tastingId, name, date, where } : undefined;
    setBusy(true);
    try {
      const r = await saveIt({ header, rows: set.length || add.length || remove.length ? { set, add, remove } : undefined, order: move.length ? order : undefined });
      toast({ text: tasting ? "Tasting saved." : add.length ? `${name}: ${bottles(total)} reserved.` : `${name} added to your tastings.` });
      setDetails(false);
      if (!id) go(`tastings/${encodeURIComponent(tastingId)}`);
      else {
        const now = occasionsOf({ events: r.events, reserved: withHeaders(r.rows, r.events), tastings: merged(data.tastings, r.notes, (n) => n.tastingId), drafts: merged(data.drafts, r.drafts, (d) => d.draftId) });
        setDraft(draftOf(now.find((t) => t.id === tastingId)));
      }
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  /** A past tasting's leftover bottles: free again (Undo puts them back). */
  async function freeLeft() {
    if (!tasting) return;
    const left = tasting.rows.filter((r) => r.bottles > 0);
    const cuts: Cut[] = left.map((r) => ({ row: r, bottles: r.bottles }));
    setBusy(true);
    try {
      putReserves(await changeReserves(data.file.id, {
        set: left.filter((r) => r.opened > 0).map((r) => ({ rowId: r.rowId, cells: { Bottles: 0 } })),
        remove: left.filter((r) => r.opened === 0).map((r) => r.rowId),
      }));
      toast({
        text: `${bottles(cuts.reduce((s, c) => s + c.bottles, 0))} free again.`,
        action: {
          label: "Undo",
          run: async () => {
            try {
              putReserves(await restoreReserved(data.file.id, cuts));
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  /** A note or draft written here, taken off the tasting (it stays in Notes). */
  async function unlink(r: LineResult) {
    if (!tasting) return;
    const notes = r.note?.tastingId ? [r.note.tastingId] : [];
    const drafts = r.draft ? [r.draft.draftId] : [];
    const to = tasting.id;
    const pour = pourOf(r);
    const order = pour === null ? undefined : { notes: notes.map((id) => ({ id, pour })), drafts: drafts.map((id) => ({ id, pour })) };
    setBusy(true);
    try {
      await saveIt({ link: { notes, drafts, to: "" } });
      toast({
        text: `Off ${tastingTitle(tasting)}. The ${r.note ? "note" : "draft"} stays in Notes.`,
        action: {
          label: "Undo",
          run: async () => {
            try {
              await saveIt({ link: { notes, drafts, to }, order });
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function deleteTasting() {
    if (!tasting) return;
    const ask = `Delete “${tastingTitle(tasting)}”?${tasting.held ? " Its bottles are free again." : ""}${tasting.notes.length || tasting.drafts.length ? " Its notes stay in Notes." : ""}`;
    if (!confirm(ask)) return;
    setBusy(true);
    try {
      await saveIt({
        rows: tasting.rows.length ? { remove: tasting.rows.map((r) => r.rowId) } : undefined,
        link: { notes: tasting.notes.map((n) => n.tastingId ?? "").filter(Boolean), drafts: tasting.drafts.map((d) => d.draftId), to: "" },
        drop: tasting.id,
      });
      toast({ text: tasting.held ? "Tasting deleted. Its bottles are free again." : "Tasting deleted." });
      go("tastings");
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }

  const openedTotal = draft.lines.reduce((s, l) => s + l.opened, 0);

  // The line-up as bottles, in pouring order: logo (or producer) and vintage, score once tasted.
  const logoOf = (producer: string | null | undefined) => logos.get(producer)?.src ?? null;
  const isTop = (score: number | null) => score !== null && score === topScore;
  const shelf: Bottle3D[] = items.map((it, i): Bottle3D => {
    if (it.kind === "line") {
      const w = wineById.get(it.l.wineId);
      const row = tasting?.rows.find((r) => r.rowId === it.l.rowId);
      const res = resultOf(it.l.rowId);
      const score = res?.score ?? null;
      const producer = w?.producer ?? row?.producer ?? "";
      return {
        key: it.l.key,
        glass: i + 1,
        producer,
        vintage: String(w?.vintage ?? row?.vintage ?? ""),
        type: w?.type ?? res?.note?.type ?? null,
        shape: bottleShape(w ?? { type: null, country: null, region: null, location: null, varietal: null, name: row?.name ?? null }),
        score,
        top: isTop(score),
        mystery: null,
        logo: logoOf(producer),
        cuvee: w ? shortName(w) : row ? shortName(row) : "",
        title: w ? wineTitle(w) : row ? wineTitle(row) : it.l.wineId,
        to: res?.note ? `note/${res.note.tastingId}` : res?.draft ? `note/draft/${res.draft.draftId}` : `wine/${it.l.wineId}`,
      };
    }
    const r = it.r;
    const n = r.note ?? r.draft?.note ?? null;
    // A blind glass not revealed yet gives nothing away: a plain sleeved bottle.
    const waiting = !!r.draft && isBlind(r.draft);
    return {
      key: r.key,
      glass: i + 1,
      producer: n?.producer ?? "",
      vintage: n?.vintage === null || n?.vintage === undefined ? "" : String(n.vintage),
      type: waiting ? null : n?.type ?? null,
      shape: waiting || !n ? "bordeaux" : bottleShape(n),
      score: r.score,
      top: isTop(r.score),
      mystery: waiting ? n?.name || "Blind" : null,
      logo: waiting ? null : logoOf(n?.producer),
      cuvee: waiting || !n ? "" : shortName(n),
      title: n ? wineTitle(n) : "",
      to: r.note ? `note/${r.note.tastingId}` : `note/draft/${r.draft?.draftId}`,
    };
  });

  const line = (l: DLine) => {
    const w = wineById.get(l.wineId);
    const row = tasting?.rows.find((r) => r.rowId === l.rowId);
    const res = resultOf(l.rowId);
    const max = maxFor(l.wineId);
    const opened = l.opened > 0;
    return (
      <div key={l.key} data-line={l.key} className={`sl-line${dragKey === l.key ? " rs-dragging" : ""}`}>
        <div className="sl-line-top">
          {grip(l.key)}
          {(night || past) && <span className="rs-glass" title="Pouring order">{glassOf.get(l.key)}</span>}
          <TypeDot type={w?.type ?? null} />
          <span className="sl-wine">
            {w ? <a href={href(`wine/${w.wineId}`)}><strong>{w.producer}</strong> {shortName(w)} <span className="muted">{w.vintage ?? ""}</span></a> : <>{row ? wineTitle(row) : l.wineId} <span className="warn small">· no longer in the cellar</span></>}
          </span>
          {past && topScore !== null && res?.score === topScore && <span className="rs-star" title="Top score">⭐</span>}
          {!opened && !past && (
            <button type="button" className="link" aria-label="Take off this tasting" onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((x) => x.key !== l.key) }))}>✕</button>
          )}
        </div>
        <div className="sl-line-row">
          {opened && <span className="ws-tag rs-opened"><Icon name="glass" /> Opened{l.opened > 1 ? ` ×${l.opened}` : ""}</span>}
          {res?.note?.blind && <span className="ws-tag"><Icon name="blind" /> Blind</span>}
          {l.bottles > 0 && (past || night) && <span className="ws-tag ws-held"><Icon name="lock" /> {l.bottles} still reserved</span>}
          {l.bottles > 0 && !past && !night && w && <WhereTags wine={w} />}
          {opened && res && tasting && (
            <span className="rs-note-tools">
              <ScoreBox t={tasting} res={res} wine={w} />
              <NoteButton t={tasting} res={res} />
            </span>
          )}
          {!past && night && l.bottles > 0 && !changed && w && !isNya(w) && (
            <button type="button" className="small rs-open-one" onClick={() => setOpening({ only: l.rowId })}><Icon name="glass" /> Open</button>
          )}
          {!past && !night && (
            <span className="rs-step-wrap">
              <div className="st-step">
                <button type="button" disabled={l.bottles <= (opened ? 0 : 1)} onClick={() => setLine(l.key, l.bottles - 1)} aria-label="Fewer">−</button>
                <b>{l.bottles}</b>
                <button type="button" disabled={l.bottles >= max} onClick={() => setLine(l.key, l.bottles + 1)} aria-label="More">+</button>
              </div>
            </span>
          )}
        </div>
        {w && !past && l.bottles > max && <p className="warn small">Only {bottles(max)} left to reserve.</p>}
      </div>
    );
  };

  /** A glass that wasn't reserved: a note or draft written at the tasting. */
  const glassLine = (r: LineResult) => {
    const n = r.note ?? r.draft?.note ?? null;
    const waiting = !!r.draft && isBlind(r.draft);
    const to = r.note ? `note/${r.note.tastingId}` : `note/draft/${r.draft?.draftId}`;
    return (
      <div key={r.key} data-line={r.key} className={`sl-line${dragKey === r.key ? " rs-dragging" : ""}`}>
        <div className="sl-line-top">
          {grip(r.key)}
          {(night || past) && <span className="rs-glass" title="Pouring order">{glassOf.get(r.key)}</span>}
          <TypeDot type={n?.type ?? null} />
          <span className="sl-wine">
            <a href={href(to)}>
              {waiting ? <strong>{n?.name || "Blind"}</strong> : <><strong>{n?.producer}</strong> {n ? shortName(n) : ""} <span className="muted">{n?.vintage ?? ""}</span></>}
            </a>
          </span>
          {past && topScore !== null && r.score === topScore && <span className="rs-star" title="Top score">⭐</span>}
          <button type="button" className="link" aria-label="Take off this tasting" title="Take off this tasting" disabled={busy} onClick={() => void unlink(r)}>✕</button>
        </div>
        <div className="sl-line-row">
          {n?.blind && <span className="ws-tag"><Icon name="blind" /> {waiting ? "Not revealed" : "Blind"}</span>}
          {r.draft && !waiting && <span className="ws-tag">Draft</span>}
          {tasting && (
            <span className="rs-note-tools">
              <ScoreBox t={tasting} res={r} wine={undefined} />
              <NoteButton t={tasting} res={r} />
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <a className="back" href={href("tastings")}>← Tastings</a>
      {details ? (
        <section className="card note-section">
          <label className="field">
            <span>Tasting</span>
            <input value={draft.name} autoFocus={!id} placeholder="e.g. Burgundy 2015 night" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <div className="row-2">
            <label className="field">
              <span>Date (optional)</span>
              <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            </label>
            <label className="field">
              <span>Who / where (optional)</span>
              <input value={draft.where} placeholder="e.g. at Mark's" onChange={(e) => setDraft({ ...draft, where: e.target.value })} />
            </label>
          </div>
        </section>
      ) : (
        <div className="card-head rs-head">
          <div>
            <h2 className="st-title"><Icon name={past ? (tasting && isBlindTasting(tasting) ? "blind" : "glass") : "lock"} /> {draft.name || "Tasting"}</h2>
            <span className="muted small">
              {[
                whenText(draft.date || null, today),
                draft.where.trim(),
                openedTotal ? (past ? null : `${openedTotal} of ${openedTotal + total} opened`) : total ? bottles(total) : null,
              ].filter(Boolean).join(" · ")}
            </span>
          </div>
          <button type="button" className="link" onClick={() => setDetails(true)} aria-label="Edit name, date and who or where" title="Edit name, date and who or where"><Icon name="edit" /></button>
        </div>
      )}

      {items.length > 0 && <Shelf bottles={shelf} />}

      {tasting && (
        <>
          {!past && tasting.held > 0 && (
            <div className="rs-actions">
              <button type="button" disabled={changed} title={changed ? "Save your changes first" : undefined} onClick={() => go(tastingHref("tastings") + "/pull")}><Icon name="box" /> Pull list</button>
              <button type="button" className="primary" disabled={changed} title={changed ? "Save your changes first" : undefined} onClick={() => setOpening({})}><Icon name="glass" /> Open line-up</button>
            </div>
          )}
          <NotesActions t={tasting} results={results} wineById={wineById} />
          {past && (
            <PastSummary
              t={tasting}
              results={results}
              busy={busy}
              onOpen={() => setOpening({})}
              onFree={() => void freeLeft()}
              onMoveDate={() => setDetails(true)}
            />
          )}
        </>
      )}

      <Fold title="Wines" summary={items.length ? plural(items.length, "wine") : "None yet"} open={winesOpen} onToggle={() => fold("wines", !winesOpen)}>
        {past && poured > 1 && (
          <div className="rs-sort" role="radiogroup" aria-label="Order">
            <button type="button" role="radio" aria-checked={best} className={best ? "on" : ""} onClick={() => setBest(true)}>Best first</button>
            <button type="button" role="radio" aria-checked={!best} className={best ? "" : "on"} onClick={() => setBest(false)}>Pour order</button>
          </div>
        )}
        {items.length === 0 && <p className="muted">No wines yet.</p>}
        <div ref={listRef}>{shown.map((it) => (it.kind === "line" ? line(it.l) : glassLine(it.r)))}</div>
        {!past && (ft.reserving || draft.lines.length > 0) && <button type="button" className="primary rs-add" onClick={() => setAdding(true)}>+ Add wines</button>}
      </Fold>
      {tasting && <BlindNight results={results} open={!!folds.blind} onToggle={() => fold("blind", !folds.blind)} />}
      {tasting && !changed && (
        <div className="rs-actions rs-note-row">
          <button type="button" onClick={() => go(tastingHref("note/new/at"))}><Icon name="pen" /> Note</button>
          {ft.blind && <button type="button" onClick={() => go(`${tastingHref("note/new/at")}/blind`)}><Icon name="blind" /> Blind note</button>}
        </div>
      )}

      {opening && tasting && <OpenLineUp t={tasting} only={opening.only} onClose={() => setOpening(null)} />}

      {tasting && (
        <div className="sl-actions">
          <button type="button" className="link danger" disabled={busy} onClick={() => void deleteTasting()}>Delete tasting</button>
        </div>
      )}

      {adding && (
        <AddWines
          tastingId={id}
          have={new Set(draft.lines.map((l) => l.wineId))}
          lineUp={draft.lines.map((l) => wineById.get(l.wineId)).filter((w): w is Wine => !!w)}
          onClose={() => setAdding(false)}
          onAdd={(ws) => {
            setDraft((d) => ({ ...d, lines: [...d.lines, ...ws.map((w) => ({ key: newKey(), wineId: w.wineId ?? "", bottles: 1, opened: 0 }))] }));
            setAdding(false);
          }}
        />
      )}

      {changed && (
        <div className="save-bar">
          <button className="primary" disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : tasting ? "Save tasting" : draft.lines.length ? <><Icon name="lock" /> Reserve</> : "Save tasting"}
          </button>
          {tasting ? (
            <button className="link" disabled={busy} onClick={() => { setDraft(base); setDetails(false); }}>Undo changes</button>
          ) : (
            <button className="link danger" disabled={busy} onClick={() => go("tastings")}>Discard</button>
          )}
        </div>
      )}
    </>
  );
}

/** The 3D line-up; if it can't load (offline before it was saved, no WebGL), the list below is all there is. */
function Shelf({ bottles }: { bottles: Bottle3D[] }) {
  const sig = JSON.stringify(bottles);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const same = useMemo(() => bottles, [sig]);
  // A bottle with no logo: add one from here (the bottle reprints with it).
  const [logoFor, setLogoFor] = useState<string | null>(null);
  return (
    <>
      <Quiet>
        <Suspense fallback={<div className="b3d" aria-hidden />}>
          <Bottles3DView bottles={same} onAddLogo={setLogoFor} />
        </Suspense>
      </Quiet>
      {logoFor && <LogoDialog producer={logoFor} onClose={() => setLogoFor(null)} />}
    </>
  );
}

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Where a wine's bottles are: K Cellars boxes and Home racks, with counts (each opens that box). */
function WhereTags({ wine }: { wine: Wine }) {
  if (isNya(wine)) return <span className="ws-tag"><Icon name="truck" /> Not arrived yet</span>;
  return (
    <span className="ws-tags rs-where">
      {LOCATIONS.flatMap((loc) => {
        const p = placementOf(wine, loc);
        const icon = <Icon name={loc === "Home" ? "home" : "box"} />;
        const label = (spot: string) => (loc === "Home" ? spot : `${placeName(loc)} ${spotName(spot)}`);
        return [
          ...p.spots.map((s) => (
            <a key={`${loc}-${s.spot}`} className="ws-tag ws-where" href={spotHref(loc, s.spot)}>{icon} {label(s.spot)} ×{s.n}</a>
          )),
          ...(p.unplaced > 0 ? [<span key={`${loc}-none`} className="ws-tag ws-where">{icon} {placeName(loc)} ×{p.unplaced}</span>] : []),
        ];
      })}
    </span>
  );
}

// ---- add wines from the cellar ------------------------------------------------------

type ChipKind = "type" | "region" | "vintage";
interface Chip {
  kind: ChipKind;
  value: string;
}

const LIMIT = 60;

/** Search the cellar (with quick filters) and pick several wines to add. */
function AddWines({
  tastingId, have, lineUp, onClose, onAdd,
}: {
  tastingId: string | null;
  have: Set<string>;
  lineUp: Wine[];
  onClose: () => void;
  onAdd: (wines: Wine[]) => void;
}) {
  const { data } = useWorkbook();
  const held = useHeld();
  const [q, setQ] = useState("");
  const [on, setOn] = useState<Chip[]>([]);
  const [picked, setPicked] = useState<string[]>([]);

  const inCellar = useMemo(() => data.wines.filter((w) => w.wineId && w.qty > 0), [data.wines]);
  const others = (w: Wine) => (held.get(w.wineId ?? "")?.by ?? []).filter((b) => b.id !== tastingId);
  const avail = (w: Wine) => Math.max(0, w.qty - others(w).reduce((s, b) => s + b.bottles, 0));

  // Quick filters: the types in the cellar, and the regions and vintages the line-up already has.
  const chips = useMemo(() => {
    const common = (xs: (string | null)[]) => {
      const c = new Map<string, number>();
      for (const x of xs) if (x) c.set(x, (c.get(x) ?? 0) + 1);
      return [...c].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([v]) => v);
    };
    const types = [...new Set(inCellar.map((w) => w.type).filter((t): t is string => !!t))].sort(
      (a, b) => (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99),
    );
    return [
      ...common(lineUp.map((w) => w.region)).map((value) => ({ kind: "region" as const, value })),
      ...common(lineUp.map((w) => (w.vintage === null ? null : String(w.vintage)))).map((value) => ({ kind: "vintage" as const, value })),
      ...types.map((value) => ({ kind: "type" as const, value })),
    ];
  }, [inCellar, lineUp]);

  const isOn = (c: Chip) => on.some((x) => x.kind === c.kind && x.value === c.value);
  const toggleChip = (c: Chip) => setOn((xs) => (isOn(c) ? xs.filter((x) => !(x.kind === c.kind && x.value === c.value)) : [...xs, c]));
  const matchesChip = (w: Wine, c: Chip) =>
    c.kind === "type" ? w.type === c.value : c.kind === "vintage" ? String(w.vintage) === c.value : w.region === c.value || w.location === c.value;

  const tokens = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const results = inCellar
    .filter((w) => (["type", "region", "vintage"] as ChipKind[]).every((k) => {
      const want = on.filter((c) => c.kind === k);
      return !want.length || want.some((c) => matchesChip(w, c));
    }))
    .filter((w) => {
      if (!tokens.length) return true;
      const hay = [w.wineId, w.producer, w.name, w.vintage, w.region, w.location, w.country, w.varietal, w.type].join(" ").toLocaleLowerCase();
      return tokens.every((t) => hay.includes(t));
    })
    .sort((a, b) => (a.producer ?? "").localeCompare(b.producer ?? "") || (a.name ?? "").localeCompare(b.name ?? "") || String(a.vintage).localeCompare(String(b.vintage)));
  const shown = results.slice(0, LIMIT);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const filtering = tokens.length > 0 || on.length > 0;

  return (
    <Modal title="Add wines" onClose={onClose}>
      <input className="search" type="search" value={q} autoFocus onChange={(e) => setQ(e.target.value)} placeholder="Search your cellar…" aria-label="Search your cellar" />
      <div className="chips rs-chips" role="group" aria-label="Quick filters">
        {chips.map((c) => (
          <button key={`${c.kind}-${c.value}`} type="button" className={isOn(c) ? "chip-btn on" : "chip-btn"} aria-pressed={isOn(c)} onClick={() => toggleChip(c)}>
            {c.kind === "type" ? typeLabel(c.value) : c.value}
          </button>
        ))}
      </div>
      {filtering ? (
        <div className="rs-results">
          {shown.length === 0 && <p className="muted small">No wines in your cellar match.</p>}
          {shown.map((w) => {
            const id = w.wineId ?? "";
            const there = have.has(id);
            const n = avail(w);
            const off = there || n === 0;
            const sel = picked.includes(id);
            return (
              <button key={id} type="button" className={`rs-pick${sel ? " on" : ""}`} disabled={off} aria-pressed={sel} onClick={() => toggle(id)}>
                <span className="rs-pick-text">
                  <span><TypeDot type={w.type} /> <strong>{w.producer}</strong> {shortName(w)} <span className="muted">{w.vintage}</span></span>
                  <span className="pick-detail">
                    {there ? "In this line-up" : n === 0 ? `All reserved · ${others(w).map((b) => b.name).join(", ")}` : `${n} free${isNya(w) ? " · not arrived yet" : ""}`}
                  </span>
                </span>
                <span className={`rs-check${sel ? " on" : ""}`} aria-hidden>{sel ? "✓" : ""}</span>
              </button>
            );
          })}
          {results.length > shown.length && <p className="muted small">{results.length - shown.length} more: search to narrow it down.</p>}
        </div>
      ) : (
        <p className="muted small">{plural(inCellar.length, "wine")} in your cellar.</p>
      )}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={!picked.length}
          onClick={() => onAdd(picked.map((id) => data.wines.find((w) => w.wineId === id)).filter((w): w is Wine => !!w))}
        >
          {picked.length ? `Add ${plural(picked.length, "wine")}` : "Pick wines to add"}
        </button>
      </div>
    </Modal>
  );
}

// ---- on a wine's page ------------------------------------------------------------------

/** 🔒 Reserved ×2 · Burgundy 2015 night (each opens its tasting, unless `link` is off). */
export function ReservedTags({ wine, link = true }: { wine: Wine; link?: boolean }) {
  const h = useHeld().get(wine.wineId ?? "");
  if (!h) return null;
  return (
    <>
      {h.by.map((b) => {
        const text = <><Icon name="lock" /> Reserved ×{b.bottles} · {b.name}</>;
        return link ? (
          <a key={b.id} className="ws-tag ws-held" href={href(`tastings/${encodeURIComponent(b.id)}`)}>{text}</a>
        ) : (
          <span key={b.id} className="ws-tag ws-held">{text}</span>
        );
      })}
    </>
  );
}

/** Reserve bottles of one wine for a tasting (or change how many it holds). */
export function ReserveSheet({ wine, onClose }: { wine: Wine; onClose: () => void }) {
  const saveIt = useSaveOccasion();
  const toast = useToast();
  const held = useHeld().get(wine.wineId ?? "");
  const list = useOccasions();
  const today = localToday();
  const upcoming = list.filter((t) => !t.past);
  const holding = held?.by[0]?.id;
  const [pick, setPick] = useState<string>(holding ?? upcoming[0]?.id ?? "new");
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const chosen = list.find((t) => t.id === pick);
  const rows = chosen?.rows.filter((r) => r.wineId === wine.wineId) ?? [];
  const current = rows.reduce((s, r) => s + r.bottles, 0);
  const max = Math.max(0, wine.qty - ((held?.total ?? 0) - current));
  const [n, setN] = useState(() => Math.max(1, current));
  const count = Math.min(n, max);
  const [busy, setBusy] = useState(false);
  const shownTastings = [...upcoming, ...list.filter((t) => !upcoming.includes(t) && t.id === holding)];

  const choose = (id: string) => {
    setPick(id);
    const t = list.find((x) => x.id === id);
    const c = t?.rows.filter((r) => r.wineId === wine.wineId).reduce((s, r) => s + r.bottles, 0) ?? 0;
    setN(Math.max(1, c));
  };

  async function save() {
    const title = pick === "new" ? name.trim() : chosen ? tastingTitle(chosen) : "";
    if (!title) {
      toast({ text: "Give the tasting a name.", error: true });
      return;
    }
    const tastingId = pick === "new" ? newTastingId() : pick;
    const set: { rowId: string; cells: Record<string, Cell> }[] = [];
    const add: Record<string, Cell>[] = [];
    const remove: string[] = [];
    // A row with bottles already opened for the tasting stays (its line-up), with none held.
    const drop = (r: RsRow) => (r.opened > 0 ? (r.bottles ? set.push({ rowId: r.rowId, cells: { Bottles: 0 } }) : 0) : remove.push(r.rowId));
    if (rows.length) {
      if (count === 0) rows.forEach(drop);
      else {
        if (rows[0].bottles !== count) set.push({ rowId: rows[0].rowId, cells: { Bottles: count } });
        rows.slice(1).forEach(drop);
      }
    } else {
      add.push(rowCells({ tastingId, wineId: wine.wineId ?? "", producer: wine.producer, name: wine.name, vintage: wine.vintage, bottles: count }, today));
    }
    setBusy(true);
    try {
      await saveIt({
        header: pick === "new" ? { id: tastingId, name: title, date: date || null, where: "" } : undefined,
        rows: { set, add, remove },
      });
      onClose();
      toast({
        text: count === 0 ? `Off ${title}: the bottles are free again.` : `${bottles(count)} reserved for ${title}.`,
        action: count === 0 ? undefined : { label: "View", run: () => go(`tastings/${encodeURIComponent(tastingId)}`) },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="Reserve for a tasting" onClose={onClose}>
      <p className="muted small rs-sheet-wine">
        <strong>{wineTitle(wine)}</strong>
        <br />
        {bottles(wine.qty)}
        {held ? ` · ${held.total} reserved` : ""} · {Math.max(0, wine.qty - (held?.total ?? 0))} free
      </p>
      <div className="chips" role="radiogroup" aria-label="Tasting">
        {shownTastings.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={pick === t.id} className={pick === t.id ? "chip-btn on" : "chip-btn"} onClick={() => choose(t.id)}>
            {tastingTitle(t)}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={pick === "new"} className={pick === "new" ? "chip-btn on" : "chip-btn"} onClick={() => choose("new")}>+ New</button>
      </div>
      {pick === "new" && (
        <div className="row-2">
          <label className="field">
            <span>Tasting</span>
            <input value={name} autoFocus placeholder="e.g. Burgundy 2015 night" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Date (optional)</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
      )}
      {max === 0 && current === 0 ? (
        <p className="warn small">Every bottle is reserved already{held ? ` (${held.by.map((b) => b.name).join(", ")})` : ""}.</p>
      ) : (
        <div className="rs-count">
          <span className="muted">Bottles</span>
          <div className="st-step">
            <button type="button" disabled={count <= (current ? 0 : 1)} onClick={() => setN(count - 1)} aria-label="Fewer">−</button>
            <b>{count}</b>
            <button type="button" disabled={count >= max} onClick={() => setN(count + 1)} aria-label="More">+</button>
          </div>
          {current > 0 && <span className="muted small">{current} reserved now</span>}
        </div>
      )}
      <div className="actions">
        <button type="button" className="primary" disabled={busy || (max === 0 && current === 0) || (current > 0 && count === current)} onClick={() => void save()}>
          {busy ? "Saving…" : current && count === 0 ? "Free them" : <><Icon name="lock" /> Reserve {count}</>}
        </button>
      </div>
    </Modal>
  );
}

// ---- keeping reservations within the bottles you have ------------------------------------

/** "Burgundy 2015 night now holds 1 bottle of Roumier Chambolle-Musigny 2015", per tasting that gave some up. */
export function cutText(cuts: Cut[], before: RsRow[], wine: Wine): string[] {
  return [...new Set(cuts.map((c) => c.row.tastingId))].map((tid) => {
    const name = cuts.find((c) => c.row.tastingId === tid)?.row.tasting || "Tasting";
    const had = before.filter((r) => r.wineId === wine.wineId && r.tastingId === tid).reduce((s, r) => s + r.bottles, 0);
    const left = had - cuts.filter((c) => c.row.tastingId === tid).reduce((s, c) => s + c.bottles, 0);
    return left > 0 ? `${name} now holds ${bottles(left)} of ${wineTitle(wine)}` : `${wineTitle(wine)} is off ${name}`;
  });
}

/**
 * When a wine has fewer bottles than its tastings hold (opened anyway, sold,
 * removed, a stocktake, a change in Excel), the tastings give up the difference:
 * past tastings first, then ones with no date, then the furthest away. It waits
 * a few seconds so the change's own Undo can still put things back.
 */
export function ReserveGuard() {
  const { data, putReserves } = useWorkbook();
  const { syncedAt, syncing } = useSyncInfo();
  const toast = useToast();
  const running = useRef(false);
  const failed = useRef("");
  // The latest of these, without restarting the wait each time the app re-renders.
  const put = useRef(putReserves);
  put.current = putReserves;
  const say = useRef(toast);
  say.current = toast;

  useEffect(() => {
    if (!data.reserved.length || syncedAt === null || syncing) return;
    const timer = window.setTimeout(() => {
      if (running.current) return;
      const byId = new Map(data.wines.map((w) => [w.wineId ?? "", w]));
      const over = [...reservedByWine(data.reserved)]
        .map(([wineId, h]) => ({ wine: byId.get(wineId), h }))
        .filter((x): x is { wine: Wine; h: Held } => !!x.wine && x.h.total > x.wine.qty);
      if (!over.length) return;
      const sig = JSON.stringify(over.map((x) => [x.wine.wineId, x.wine.qty, x.h.total]));
      if (failed.current === sig) return;
      const set: { rowId: string; cells: Record<string, Cell> }[] = [];
      const remove: string[] = [];
      const lines: string[] = [];
      for (const { wine } of over) {
        const c = trimChanges(data.reserved, wine.wineId!, wine.qty);
        set.push(...c.set);
        remove.push(...c.remove);
        lines.push(...cutText(c.cuts, data.reserved, wine));
      }
      running.current = true;
      changeReserves(data.file.id, { set, remove })
        .then((rows) => {
          put.current(rows);
          say.current({ text: lines.length <= 2 ? `${lines.join(". ")}.` : `Reserved bottles updated for ${over.length} wines you now have fewer of.` });
        })
        .catch((e) => {
          failed.current = sig;
          say.current({ text: `Couldn't update reserved bottles: ${describeError(e)}`, error: true });
        })
        .finally(() => {
          running.current = false;
        });
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [data.wines, data.reserved, data.file.id, syncedAt, syncing]);

  return null;
}

// ---- moving tastings to their own sheet (once) ------------------------------------------

/**
 * Once per workbook: tastings the first version kept on the Reserved sheet (their
 * name, date and note on every row) move to the Tastings sheet, each with the
 * notes and drafts written at it (see moveTastings).
 */
export function TastingsMove() {
  const { data, putEvents, putReserves, putTasting, putDraft } = useWorkbook();
  const { syncedAt, syncing } = useSyncInfo();
  const toast = useToast();
  const tried = useRef("");

  useEffect(() => {
    if (!data.reservedOld || syncedAt === null || syncing || tried.current === data.file.id) return;
    tried.current = data.file.id;
    moveTastings(data.file.id, legacyLinks(data.reserved, data))
      .then((r) => {
        putEvents(r.events, true);
        putReserves(r.rows);
        r.notes.forEach(putTasting);
        r.drafts.forEach(putDraft);
        const linked = r.notes.length ? `, with ${r.notes.length === 1 ? "1 note" : `${r.notes.length} notes`} put on them` : "";
        toast({ text: `Your tastings are on their own Tastings sheet now${linked}.` });
      })
      .catch((e) => toast({ text: `Couldn't move your tastings to the Tastings sheet: ${describeError(e)}`, error: true }));
  }, [data, syncedAt, syncing, putEvents, putReserves, putTasting, putDraft, toast]);

  return null;
}
