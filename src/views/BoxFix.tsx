import { useMemo, useState } from "react";
import { fixBox, fixText, foundChoices, missingChoices, undoFixBox, type Answer, type Fix, type Place } from "../boxfix";
import type { RemoveReason } from "../corrections";
import { arriveGroupBuyWines, newlyArrived, unarriveGroupBuyRows } from "../groupbuys";
import { markArrived, undoArrived } from "../inventory";
import { activeLocations, placeName, type Location } from "../locations";
import { go } from "../router";
import { comingOf, spotName, winesIn } from "../spots";
import { describeError, useWorkbook } from "../store";
import { wineLabel } from "../stocktakemodel";
import { Modal, Stepper, useToast } from "../ui";
import { BoxSheet, type BoxRow } from "./BoxCount";
import { needsBox, SpotSelect, type BoxPick } from "./SpotPicker";
import { spotHref, spotRoute } from "./Storage";

/** Saves what happened to a box's bottles, says so after `lead`, and offers Undo. Throws if nothing could be saved. */
export function useBoxFix() {
  const { data, putWine, putOpening, removeOpening, putGroupBuys } = useWorkbook();
  const toast = useToast();
  const itemId = data.file.id;
  return async (at: Place, fixes: Fix[], lead: string): Promise<void> => {
    const arrivals = fixes.filter((f) => f.what === "arrived");
    const rest = fixes.filter((f) => f.what !== "arrived");
    const saved: Fix[] = [];
    const undo: (() => Promise<void>)[] = [];
    let trouble = "";
    if (rest.length) {
      const res = await fixBox(itemId, at, rest);
      res.wines.forEach(putWine);
      res.openings.forEach(putOpening);
      saved.push(...rest);
      if (res.logError) trouble = ` It couldn't all be recorded: ${describeError(res.logError)}`;
      undo.push(async () => {
        (await undoFixBox(itemId, at, rest, res)).forEach(putWine);
        res.openings.forEach((o) => removeOpening(o.openId));
      });
    }
    const came: { wineId: string; n: number; left: number }[] = [];
    for (const f of arrivals) {
      const before = data.wines.find((w) => w.wineId === f.wineId)!;
      try {
        const w = await markArrived(itemId, f.wineId, at.loc, at.spot, f.n);
        putWine(w);
        saved.push(f);
        came.push({ wineId: f.wineId, n: f.n, left: comingOf(w) });
        undo.push(async () => putWine(await undoArrived(itemId, before)));
      } catch (e) {
        if (!saved.length) throw e;
        trouble += ` ${wineLabel(before, f.wineId)} couldn't be marked as arrived: ${describeError(e)}`;
      }
    }
    if (came.length) {
      // Their Group Buy lines (if you bought them in one) have arrived too.
      const rows = await arriveGroupBuyWines(itemId, came).catch(() => null);
      if (rows) {
        const ticked = newlyArrived(data.groupBuys, rows);
        putGroupBuys(rows);
        if (ticked.length) undo.push(async () => putGroupBuys(await unarriveGroupBuyRows(itemId, ticked)));
      }
    }
    toast({
      text: `${lead}: ${fixText(at, saved)}.${trouble}`,
      error: !!trouble,
      action: {
        label: "Undo",
        run: async () => {
          try {
            for (const u of [...undo].reverse()) await u();
            toast({ text: "Undone." });
          } catch (e) {
            toast({ text: describeError(e), error: true });
          }
        },
      },
    });
  };
}

/**
 * Counting one box on its own: change only what's different, say what happened to it
 * (or leave it as "can't find it"), and it's saved. No stocktake, no review.
 */
export function CountBox({ loc, spot }: { loc: Location; spot: string }) {
  const at: Place = { loc, spot };
  const toast = useToast();
  const fix = useBoxFix();
  const { data } = useWorkbook();
  const listed = useMemo(() => new Set(winesIn(data.wines, loc, spot).map((x) => x.wine.wineId!)), [data.wines, loc, spot]);
  const [items, setItems] = useState<Record<string, number>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  /** "In another box": which one. */
  const [boxes, setBoxes] = useState<Record<string, { loc: Location; spot?: BoxPick }>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choicesFor = (r: BoxRow): (Answer & { from?: Place })[] => (r.n < r.listed ? missingChoices(loc) : foundChoices(r.w, at, r.n - r.listed));
  const answerOf = (r: BoxRow) => {
    const xs = choicesFor(r);
    return xs.find((x) => x.key === answers[r.id]) ?? xs[0];
  };
  const boxOf = (r: BoxRow): { loc: Location; spot?: BoxPick } => boxes[r.id] ?? { loc };

  function fixOf(r: BoxRow): Fix {
    const base = { wineId: r.id, n: Math.abs(r.n - r.listed) };
    const { key, from } = answerOf(r);
    if (from) return { ...base, what: "from", from };
    if (key === "moved") return { ...base, what: "moved", to: { loc: boxOf(r).loc, spot: boxOf(r).spot ?? null } };
    if (key === "broken" || key === "gift") return { ...base, what: "removed", reason: key as RemoveReason };
    return { ...base, what: key as "lost" | "opened" | "arrived" | "extra" };
  }

  async function save(rows: BoxRow[], total: number) {
    const changed = rows.filter((r) => r.n !== r.listed);
    const unsaid = changed.find((r) => r.n < r.listed && answerOf(r).key === "moved" && (needsBox(data.layout, boxOf(r).loc, boxOf(r).spot) || (boxOf(r).loc === loc && boxOf(r).spot === spot)));
    if (unsaid) return setError(`Choose which ${boxOf(unsaid).loc === "Home" ? "rack" : "box"} ${wineLabel(unsaid.w, unsaid.id)} is in.`);
    setError(null);
    if (!changed.length) {
      toast({ text: total === 0 ? `${spotName(spot)} is empty, as listed.` : `${spotName(spot)}: ${total === 1 ? "the bottle is" : `all ${total} are`} here.` });
      return go(spotRoute(loc, spot));
    }
    setBusy(true);
    try {
      await fix(at, changed.map(fixOf), `${spotName(spot)} counted`);
      go(spotRoute(loc, spot));
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }

  const under = (r: BoxRow) => {
    if (r.n === r.listed) return null;
    const on = answerOf(r).key;
    const box = boxOf(r);
    return (
      <div className="st-why">
        <div className="chips" role="radiogroup" aria-label={r.n < r.listed ? "What happened to it" : "Where it came from"}>
          {choicesFor(r).map((x) => (
            <button key={x.key} type="button" role="radio" aria-checked={on === x.key} className={on === x.key ? "chip-btn on" : "chip-btn"} onClick={() => { setAnswers({ ...answers, [r.id]: x.key }); setError(null); }}>
              {x.label}
            </button>
          ))}
        </div>
        {r.n < r.listed && on === "moved" && (
          <>
            {activeLocations().length > 1 && (
              <div className="seg">
                {activeLocations().map((l) => (
                  <button key={l} type="button" className={box.loc === l ? "on" : ""} onClick={() => { setBoxes({ ...boxes, [r.id]: { loc: l } }); setError(null); }}>{placeName(l)}</button>
                ))}
              </div>
            )}
            <SpotSelect loc={box.loc} value={box.spot} allowNew={false} allowNone={box.loc !== loc} onChange={(s) => { setBoxes({ ...boxes, [r.id]: { loc: box.loc, spot: s } }); setError(null); }} />
          </>
        )}
      </div>
    );
  };

  return (
    <BoxSheet
      loc={loc}
      spot={spot}
      back={<a className="back" href={spotHref(loc, spot)}>← {spotName(spot)}</a>}
      status="counting"
      items={items}
      onItems={(counts) => {
        // A found bottle taken off again leaves the list.
        setItems(Object.fromEntries(Object.entries(counts).filter(([id, n]) => n > 0 || listed.has(id))));
        setError(null);
      }}
      under={under}
    >
      {(rows, total) => {
        const missing = rows.reduce((s, r) => s + Math.max(0, r.listed - r.n), 0);
        const found = rows.reduce((s, r) => s + Math.max(0, r.n - r.listed), 0);
        return (
          <div className="save-bar st-box-bar">
            {/* In the bar, so it's seen however far down the list you are. */}
            {error && <p className="form-errors" role="alert">{error}</p>}
            <button className="primary" disabled={busy} onClick={() => void save(rows, total)}>
              {busy ? "Saving…"
                : missing || found ? `Save · ${[missing ? `${missing} missing` : "", found ? `${found} found` : ""].filter(Boolean).join(", ")}`
                : total === 0 ? "Empty ✓"
                : total === 1 ? "It's here ✓"
                : `All ${total} here ✓`}
            </button>
          </div>
        );
      }}
    </BoxSheet>
  );
}

/** "Not here" beside a box on a wine's page: one tap says what happened to the bottle. */
export function NotHere({
  wineId, at, have, onClose, onMove, onOther,
}: {
  wineId: string;
  at: Place;
  /** How many the box is said to hold. */
  have: number;
  onClose: () => void;
  /** It's in another box: the Move sheet takes over. */
  onMove: (n: number) => void;
  /** Anything else: Adjust count takes over. */
  onOther: (n: number) => void;
}) {
  const fix = useBoxFix();
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function say(key: string) {
    if (key === "moved") return onMove(n);
    const f: Fix =
      key === "broken" || key === "gift" ? { wineId, n, what: "removed", reason: key as RemoveReason } : { wineId, n, what: key as "lost" | "opened" };
    setBusy(true);
    setError(null);
    try {
      await fix(at, [f], spotName(at.spot));
      onClose();
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }
  return (
    <Modal title={`Not in ${spotName(at.spot)}`} onClose={onClose}>
      {have > 1 && (
        <div className="adj-row">
          <span>How many of {have}</span>
          <Stepper value={n} min={1} max={have} onChange={setN} />
        </div>
      )}
      <div className="choice-list">
        {missingChoices(at.loc).map((x) => (
          <button key={x.key} type="button" className="choice" disabled={busy} onClick={() => void say(x.key)}>
            <span>{x.label}</span>
            {x.key === "lost" && <span className="muted small">stays in your count</span>}
          </button>
        ))}
        <button type="button" className="choice" disabled={busy} onClick={() => onOther(n)}><span>Something else…</span></button>
      </div>
      {error && <p className="form-errors" role="alert">{error}</p>}
    </Modal>
  );
}
