import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { shortName, type Wine } from "../data";
import { moveBottles, type Move } from "../inventory";
import { activeLocations, placeName, type Location } from "../locations";
import { href } from "../router";
import { removeLooseBoxes, saveLayoutChange, setBoxSizes } from "../settings";
import {
  columnLetters, drawnRows, hasGrid, HOME_OVERFLOW, isLooseSpot, isSetUp, looseSpot, looseSpots, MAX_LOOSE, nextLooseNumber, rackSpot, sourceKey,
  sourceLabel, sourcesOf, spotName, spotTotals, spotsFor, topSpot, withLooseAdded, type Layout, type Source,
} from "../spots";
import { freeLabel, roomyFor, shortOf, sizeOf, spaceOf, usedBySpot, type Going } from "../space";
import { describeError, useWorkbook } from "../store";
import { bottles, FillBar, Modal, useToast } from "../ui";

/** Picker value meaning "a new loose box" (L + next number), created on save. */
export const NEW_LOOSE = "__new_loose__";
const NOT_PLACED = "__not_placed__";

/** What's picked: a box or rack, null for "Not placed", undefined while nothing has been chosen. */
export type BoxPick = string | null | undefined;

/** No box chosen yet, at a place that has them: ask before saving. */
export const needsBox = (l: Layout, loc: Location, pick: BoxPick): boolean => pick === undefined && isSetUp(l, loc);
export const chooseText = (loc: Location) => `Choose a ${loc === "Home" ? "rack" : "box"}`;

/** Beside Save when no box was chosen: leaving them out of one is a tap, not an accident. */
export function WhichBox({ loc, busy, onSkip }: { loc: Location; busy?: boolean; onSkip: () => void }) {
  return (
    <div className="which-box" role="alert">
      <span>Which {loc === "Home" ? "rack" : "box"}?</span>
      <button type="button" className="chip-btn" disabled={busy} onClick={onSkip}>Leave not placed</button>
    </div>
  );
}

interface Into {
  loc: Location;
  spot: BoxPick;
  going: Going[];
}
/** What learning a box's size did: words for the message, and how to put it back. */
export interface Learned {
  note: string;
  undo: () => Promise<void>;
}
export const NOTHING_LEARNED: Learned = { note: "", undo: async () => {} };

/**
 * "They fit": the app's idea of a box's space was wrong. Kept while you choose; `learn` sets
 * those boxes to hold this many once the bottles are in (as Full does on a box's page).
 */
export function useFits() {
  const { data, putLayout } = useWorkbook();
  const [said, setSaid] = useState<string[]>([]);
  const l = data.layout;
  const nameOf = (spot: BoxPick) => (spot === NEW_LOOSE ? looseSpot(nextLooseNumber(l)) : spot ?? null);
  return {
    said,
    toggle: (spot: string) => setSaid((s) => (s.includes(spot) ? s.filter((x) => x !== spot) : [...s, spot])),
    learn: async (into: Into[]): Promise<Learned> => {
      const sizes: Record<string, number> = {};
      for (const { loc, spot, going } of into) {
        const name = nameOf(spot);
        const short = name && said.includes(name) ? shortOf(l, usedBySpot(data.wines, loc), name, going) : null;
        if (name && short) sizes[name] = short.holds;
      }
      const spots = Object.keys(sizes);
      if (!spots.length) return NOTHING_LEARNED;
      const before = Object.fromEntries(spots.map((s) => [s, l.sizes?.[s] ?? null]));
      const names = spots.join(" and ");
      // The bottles are in either way, so a size that won't save is only mentioned.
      try {
        putLayout(await setBoxSizes(data.file.id, sizes));
      } catch {
        return { ...NOTHING_LEARNED, note: ` The size of ${names} couldn't be saved.` };
      }
      setSaid([]);
      return {
        note: ` ${names} now ${spots.length === 1 ? "counts" : "count"} as full at this many.`,
        undo: async () => putLayout(await setBoxSizes(data.file.id, before)),
      };
    },
  };
}
export type Fits = ReturnType<typeof useFits>;

/** Under a box: they won't all fit, with boxes that have the space. It never stops you: the space is an estimate. */
export function SpaceNote({
  loc, spot, going, fits, avoid = [], onPick,
}: { loc: Location; spot: BoxPick; going: Going[]; fits: Fits; avoid?: (string | null)[]; onPick?: (s: string) => void }) {
  const { data } = useWorkbook();
  const l = data.layout;
  const used = useMemo(() => usedBySpot(data.wines, loc), [data.wines, loc]);
  const name = spot === NEW_LOOSE ? looseSpot(nextLooseNumber(l)) : spot;
  const short = name ? shortOf(l, used, name, going) : null;
  if (!name || !short) return null;
  const said = fits.said.includes(name);
  const others = onPick && !said ? roomyFor(l, used, spotsFor(l, loc), going, [name, ...avoid]).slice(0, 2) : [];
  return (
    <div className="space-note" role="status">
      <p className={said ? "muted" : ""}>
        {said ? `${name} will be set to hold this many.`
          : spaceOf(l, used, name).full ? `${name} is full.`
          : short.fits === 0 ? `There isn't enough space in ${name}.`
          : `Only about ${short.fits} of the ${short.of} will fit in ${name}.`}
      </p>
      <div className="chips">
        {others.map((s) => (
          <button key={s} type="button" className="chip-btn" onClick={() => onPick!(s)}>{spotName(s)} · {freeLabel(spaceOf(l, used, s))}</button>
        ))}
        <button type="button" className={`chip-btn${said ? " on" : ""}`} aria-pressed={said} onClick={() => fits.toggle(name)}>
          {short.of === 1 ? "It fits" : "They fit"}
        </button>
      </div>
    </div>
  );
}

/** Turns NEW_LOOSE into a real box (reusing a thrown-away number first): adds it to the layout and returns its name. */
export function useResolveSpot() {
  const { data, putLayout } = useWorkbook();
  return async (spot: BoxPick): Promise<string | null> => {
    if (spot !== NEW_LOOSE) return spot ?? null;
    if (nextLooseNumber(data.layout) > MAX_LOOSE) throw new Error(`There can be up to ${MAX_LOOSE} loose boxes.`);
    const added = withLooseAdded(data.layout);
    await saveLayoutChange(data.file.id, data.layout, added.layout);
    putLayout(added.layout);
    return added.spot;
  };
}

/** Throws empty loose boxes away; the others keep their numbers. */
export function useRemoveLoose() {
  const { data, putLayout } = useWorkbook();
  const toast = useToast();
  return async (spots: string[]) => {
    try {
      putLayout(await removeLooseBoxes(data.file.id, spots));
      toast({ text: `${spots.join(" and ")} removed.` });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    }
  };
}

/** A compact dropdown of a location's boxes or racks (for forms), saying when the bottles won't fit. */
export function SpotSelect({
  loc, value, onChange, allowNew = true, allowNone = true, label = "Box or rack", ask = false, going, fits,
}: {
  loc: Location;
  value: BoxPick;
  onChange: (s: BoxPick) => void;
  allowNew?: boolean;
  /** "Not placed" is one of the choices. */
  allowNone?: boolean;
  label?: string;
  /** You tried to save without choosing: show it, and bring it into view. */
  ask?: boolean;
  /** What's going in, to say when it won't fit. */
  going?: Going[];
  fits?: Fits;
}) {
  const { data } = useWorkbook();
  const l = data.layout;
  const used = useMemo(() => usedBySpot(data.wines, loc), [data.wines, loc]);
  const el = useRef<HTMLDivElement>(null);
  const asking = ask && value === undefined;
  useEffect(() => {
    if (asking) el.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [asking]);
  if (!isSetUp(l, loc)) return null;
  const cols = columnLetters(l.kcCols);
  // With sizes known: the boxes with space first ("B1 · 3 free"), then the full ones.
  const sized = spotsFor(l, loc).filter((s) => sizeOf(l, s) !== null);
  const text = (s: string) => {
    const fl = freeLabel(spaceOf(l, used, s));
    return fl ? `${spotName(s)} · ${fl}` : spotName(s);
  };
  const withSpace = sized.filter((s) => !spaceOf(l, used, s).full);
  const full = sized.filter((s) => spaceOf(l, used, s).full);
  return (
    <div className="spot-pick" ref={el}>
    <label className="field spot-select">
      <span>{loc === "Home" ? "Rack" : "Box"} at {placeName(loc)}</span>
      <select
        className={asking ? "ask" : undefined}
        value={value === null ? NOT_PLACED : value ?? ""}
        onChange={(e) => onChange(e.target.value === NOT_PLACED ? null : e.target.value || undefined)}
        aria-label={label}
      >
        <option value="">{chooseText(loc)}</option>
        {allowNone && <option value={NOT_PLACED}>Not placed</option>}
        {sized.length > 0 ? (
          <>
            {loc === "K Cellars" && hasGrid(l) && l.kcOverflow && (
              <optgroup label="Overflow on top">{cols.map((c) => <option key={c} value={topSpot(c)}>{topSpot(c)}</option>)}</optgroup>
            )}
            {withSpace.length > 0 && <optgroup label="With space">{withSpace.map((s) => <option key={s} value={s}>{text(s)}</option>)}</optgroup>}
            {full.length > 0 && <optgroup label="Full">{full.map((s) => <option key={s} value={s}>{text(s)}</option>)}</optgroup>}
            {loc === "Home" && l.homeOverflow && <option value={HOME_OVERFLOW}>{HOME_OVERFLOW}</option>}
            {loc === "K Cellars" && allowNew && <option value={NEW_LOOSE}>+ New loose box ({looseSpot(nextLooseNumber(l))})</option>}
          </>
        ) : loc === "Home" ? (
          <>
            {Array.from({ length: l.homeRacks }, (_, i) => <option key={i} value={rackSpot(i + 1)}>{rackSpot(i + 1)}</option>)}
            {l.homeOverflow && <option value={HOME_OVERFLOW}>{HOME_OVERFLOW}</option>}
          </>
        ) : (
          <>
            {hasGrid(l) && l.kcOverflow && (
              <optgroup label="Overflow on top">{cols.map((c) => <option key={c} value={topSpot(c)}>{topSpot(c)}</option>)}</optgroup>
            )}
            {hasGrid(l) &&
              drawnRows(l).map((r) => (
                <optgroup key={r} label={`Row ${r}`}>{cols.map((c) => <option key={c} value={`${c}${r}`}>{`${c}${r}`}</option>)}</optgroup>
              ))}
            {looseSpots(l).length > 0 && (
              <optgroup label="Loose boxes">
                {looseSpots(l).map((s) => <option key={s} value={s}>{spotName(s)}</option>)}
              </optgroup>
            )}
            {allowNew && <option value={NEW_LOOSE}>+ New loose box ({looseSpot(nextLooseNumber(l))})</option>}
          </>
        )}
      </select>
    </label>
    {going && fits && <SpaceNote loc={loc} spot={value} going={going} fits={fits} onPick={onChange} />}
    </div>
  );
}

/** Tap-to-pick map of a location's spots, with bottle counts (for moving). */
export function SpotGrid({
  loc, value, onChange, allowNew = true,
}: { loc: Location; value: BoxPick; onChange: (s: string | null) => void; allowNew?: boolean }) {
  const { data } = useWorkbook();
  const l = data.layout;
  const { bySpot } = useMemo(() => spotTotals(data.wines, loc), [data.wines, loc]);
  const used = useMemo(() => usedBySpot(data.wines, loc), [data.wines, loc]);
  const cell = (s: string, text = s, cls = "") => {
    const sp = spaceOf(l, used, s);
    return (
      <button key={s} type="button" className={`spot-cell${cls}${sp.full ? " full" : ""}${value === s ? " on" : ""}`} onClick={() => onChange(s)} aria-pressed={value === s} title={freeLabel(sp) || undefined}>
        <span>{text}</span>
        <small>{bySpot.get(s) ?? "·"}</small>
        <FillBar sp={sp} />
      </button>
    );
  };
  const notPlaced = (
    <button type="button" className={`chip-btn${value === null ? " on" : ""}`} onClick={() => onChange(null)}>Not placed</button>
  );
  if (!isSetUp(l, loc)) {
    return (
      <div className="spot-grid-wrap">
        <div className="chips">{notPlaced}</div>
        <p className="muted small">No {loc === "Home" ? "racks" : "boxes"} set up yet. <a href={href("settings/storage")}>Set them up in Settings</a>.</p>
      </div>
    );
  }
  if (loc === "Home") {
    return (
      <div className="spot-grid-wrap">
        <div className="spot-racks">
          {Array.from({ length: l.homeRacks }, (_, i) => cell(rackSpot(i + 1)))}
          {l.homeOverflow && cell(HOME_OVERFLOW, HOME_OVERFLOW, " top")}
        </div>
        <div className="chips">{notPlaced}</div>
      </div>
    );
  }
  const cols = columnLetters(l.kcCols);
  return (
    <div className="spot-grid-wrap">
      {hasGrid(l) && (
        <div className="spot-grid" style={{ gridTemplateColumns: `28px repeat(${cols.length}, minmax(0, 1fr))` }}>
          <span />
          {cols.map((c) => <span key={c} className="spot-head">{c}</span>)}
          {l.kcOverflow && (
            <>
              <span className="spot-head">top</span>
              {cols.map((c) => cell(topSpot(c), `${c} top`, " top"))}
            </>
          )}
          {drawnRows(l).map((r) => (
            <FragmentRow key={r} r={r}>{cols.map((c) => cell(`${c}${r}`))}</FragmentRow>
          ))}
        </div>
      )}
      <div className="chips">
        {looseSpots(l).map((s) => {
          return (
            <button key={s} type="button" className={`chip-btn${value === s ? " on" : ""}`} onClick={() => onChange(s)}>
              {spotName(s)} · {bySpot.get(s) ?? 0}
              {freeLabel(spaceOf(l, used, s)) && <span className="muted"> · {freeLabel(spaceOf(l, used, s))}</span>}
            </button>
          );
        })}
        {allowNew && (
          <button type="button" className={`chip-btn${value === NEW_LOOSE ? " on" : ""}`} onClick={() => onChange(NEW_LOOSE)}>
            + New loose box
          </button>
        )}
        {notPlaced}
      </div>
    </div>
  );
}

function FragmentRow({ r, children }: { r: number; children: ReactNode }) {
  return (
    <>
      <span className="spot-head">{r}</span>
      {children}
    </>
  );
}

const other = (l: Location): Location => (l === "Home" ? "K Cellars" : "Home");

/**
 * One sheet for every kind of move: between boxes/racks, between Home and K
 * Cellars, and placing bottles that aren't in a box yet. Several wines at once.
 */
export function MoveSheet({
  wines, from, to, n, onClose, title,
}: {
  wines: Wine[];
  /** Where the bottles come from, when known (e.g. moving out of a box). */
  from?: { loc: Location; spot: string | null };
  /** Where they're going, when known: usually the place, with the box left to choose. */
  to?: { loc: Location; spot?: string | null };
  /** How many to start with (a wine at a known place starts with all of them). */
  n?: number;
  onClose: () => void;
  title?: string;
}) {
  const { data, putWine } = useWorkbook();
  const toast = useToast();
  const resolve = useResolveSpot();
  const fits = useFits();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);

  const initial = useMemo(() => {
    const out: Record<string, { key: string; n: number }> = {};
    for (const w of wines) {
      const srcs = sourcesOf(w);
      const fixed = from && srcs.find((s) => sourceKey(s) === sourceKey(from));
      const avoid = to ? sourceKey({ loc: to.loc, spot: to.spot ?? null }) : "";
      const pick =
        fixed ??
        (to && srcs.find((s) => s.loc === to.loc && s.spot === null && sourceKey(s) !== avoid)) ??
        srcs.find((s) => sourceKey(s) !== avoid) ??
        srcs[0];
      if (pick) out[w.wineId!] = { key: sourceKey(pick), n: n ?? (fixed || (to && pick.spot === null) ? pick.n : 1) };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [items, setItems] = useState(initial);
  const firstFrom = wines.length ? sourcesOf(wines[0]).find((s) => sourceKey(s) === initial[wines[0].wineId!]?.key) : undefined;
  const [dest, setDest] = useState<{ loc: Location; spot?: string | null }>(
    to ?? { loc: firstFrom && firstFrom.spot === null && isSetUp(data.layout, firstFrom.loc) ? firstFrom.loc : firstFrom ? other(firstFrom.loc) : "Home" },
  );

  const rows = wines
    .map((w) => {
      const srcs = sourcesOf(w);
      const it = items[w.wineId!];
      const src = srcs.find((s) => sourceKey(s) === it?.key);
      return { w, srcs, it, src };
    })
    .filter((r) => r.it && r.src) as { w: Wine; srcs: Source[]; it: { key: string; n: number }; src: Source }[];
  const total = rows.reduce((s, r) => s + Math.min(r.it.n, r.src.n), 0);
  const alreadyIn = (spot: string | null) => rows.filter((r) => r.src.loc === dest.loc && r.src.spot === spot);
  const destName = dest.spot === NEW_LOOSE ? `new box ${looseSpot(nextLooseNumber(data.layout))}` : spotName(dest.spot ?? null);
  const going = rows.map((r) => ({ w: r.w, n: Math.min(r.it.n, r.src.n) }));
  const sources = rows.filter((r) => r.src.loc === dest.loc).map((r) => r.src.spot);
  const removeLoose = useRemoveLoose();
  const delta = (loc: Location) => rows.reduce((s, r) => s + (r.src.loc === loc && dest.loc !== loc ? -r.it.n : r.src.loc !== loc && dest.loc === loc ? r.it.n : 0), 0);

  /** `pick`: null when you said to leave them not placed. */
  async function submit(pick: BoxPick = dest.spot) {
    setError(null);
    if (total === 0) return setError("Nothing to move.");
    if (needsBox(data.layout, dest.loc, pick)) return setAsk(true);
    const same = alreadyIn(pick ?? null);
    if (same.length) return setError(`${same.length === 1 ? "That wine is" : "Some wines are"} already in ${placeName(dest.loc)} · ${spotName(pick ?? null)}.`);
    setBusy(true);
    try {
      const spot = await resolve(pick);
      const moves: Move[] = rows.map((r) => ({
        wineId: r.w.wineId!, from: { loc: r.src.loc, spot: r.src.spot }, to: { loc: dest.loc, spot }, n: Math.min(r.it.n, r.src.n),
      }));
      // Loose boxes this empties: offer to throw them away.
      const inBox = spotTotals(data.wines, "K Cellars").bySpot;
      const emptied = [...new Set(moves.filter((m) => m.from.loc === "K Cellars" && isLooseSpot(m.from.spot)).map((m) => m.from.spot!))].filter(
        (s) => (inBox.get(s) ?? 0) - moves.filter((m) => m.from.loc === "K Cellars" && m.from.spot === s).reduce((a, m) => a + m.n, 0) <= 0 && !(dest.loc === "K Cellars" && spot === s),
      );
      const updated = await moveBottles(data.file.id, moves);
      updated.forEach(putWine);
      const learned = await fits.learn([{ loc: dest.loc, spot: pick, going }]);
      onClose();
      toast({
        text: `Moved ${bottles(total)} to ${placeName(dest.loc)} · ${spotName(spot)}.${learned.note}${emptied.length ? ` ${emptied.join(" and ")} ${emptied.length === 1 ? "is" : "are"} empty now.` : ""}`,
        extra: emptied.length ? { label: emptied.length === 1 ? `Remove ${emptied[0]}` : "Remove them", run: () => removeLoose(emptied) } : undefined,
        action: {
          label: "Undo",
          run: async () => {
            try {
              const back = await moveBottles(data.file.id, moves.map((m) => ({ ...m, from: m.to, to: m.from })));
              back.forEach(putWine);
              await learned.undo();
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title ?? (wines.length === 1 ? "Move bottles" : `Move ${wines.length} wines`)} onClose={onClose}>
      <div className="move-items">
        {rows.map(({ w, srcs, it, src }) => (
          <div className="move-item" key={w.wineId}>
            <div className="move-name">
              <strong>{w.producer}</strong> {shortName(w)} {w.vintage ?? ""}
            </div>
            <div className="move-controls">
              {srcs.length > 1 ? (
                <select
                  value={it.key}
                  aria-label="From"
                  onChange={(e) => {
                    const s = srcs.find((x) => sourceKey(x) === e.target.value)!;
                    setItems({ ...items, [w.wineId!]: { key: e.target.value, n: Math.min(it.n, s.n) } });
                  }}
                >
                  {srcs.map((s) => <option key={sourceKey(s)} value={sourceKey(s)}>From {sourceLabel(s)} ({s.n})</option>)}
                </select>
              ) : (
                <span className="muted small">From {sourceLabel(src)} ({src.n})</span>
              )}
              <div className="st-step">
                <button type="button" disabled={it.n <= 1} onClick={() => setItems({ ...items, [w.wineId!]: { ...it, n: it.n - 1 } })} aria-label="Fewer">−</button>
                <b>{Math.min(it.n, src.n)}</b>
                <button type="button" disabled={it.n >= src.n} onClick={() => setItems({ ...items, [w.wineId!]: { ...it, n: it.n + 1 } })} aria-label="More">+</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <h3 className="move-to">To</h3>
      <div className="seg">
        {activeLocations().map((l) => (
          <button key={l} type="button" className={dest.loc === l ? "on" : ""} onClick={() => { setDest({ loc: l }); setAsk(false); }}>{placeName(l)}</button>
        ))}
      </div>
      <SpotGrid loc={dest.loc} value={dest.spot} onChange={(spot) => setDest({ ...dest, spot })} />
      <SpaceNote loc={dest.loc} spot={dest.spot} going={going} fits={fits} avoid={sources} onPick={(spot) => setDest({ ...dest, spot })} />
      {(delta("K Cellars") !== 0 || delta("Home") !== 0) && (
        <p className="muted small">
          {placeName("K Cellars")} {delta("K Cellars") > 0 ? "+" : ""}{delta("K Cellars")} · {placeName("Home")} {delta("Home") > 0 ? "+" : ""}{delta("Home")} bottles
        </p>
      )}
      {error && <p className="form-errors">{error}</p>}
      {ask && dest.spot === undefined && (
        // Not placed already, at this place: leaving them so isn't a move.
        alreadyIn(null).length ? <p className="which-box" role="alert">Which {dest.loc === "Home" ? "rack" : "box"}?</p> : <WhichBox loc={dest.loc} busy={busy} onSkip={() => void submit(null)} />
      )}
      <div className="actions">
        <button className="primary" disabled={busy || total === 0} onClick={() => void submit()}>
          {busy ? "Moving…" : `Move ${bottles(total)} to ${placeName(dest.loc)}${dest.spot === undefined ? "" : ` · ${destName}`}`}
        </button>
      </div>
    </Modal>
  );
}
