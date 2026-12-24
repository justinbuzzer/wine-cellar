// Reveal a tasting's blind wines, the one place to do it. When its wines were
// reserved, each Blind # is paired with one by tapping (in pouring order to start
// with), with your guesses marked straight away, and the line-up photo is there as
// a backup; when they weren't (friends' bottles, a restaurant), the photo it is.

import { Icon } from "../icons";
import { useMemo, useState } from "react";
import { shortName, type Wine } from "../data";
import { type Draft } from "../drafts";
import { saveRevealed, type Revealed } from "../lineup";
import { scoreGuess, hasGuess, type Mark } from "../blindmodel";
import { fromTasting, toCells, validate, wineFields, type NoteState } from "../noteState";
import { blindOrder } from "../reveal";
import { tastingTitle, type Occasion, type RsRow } from "../reservemodel";
import { go, href } from "../router";
import { describeError, useWorkbook } from "../store";
import { TypeDot, useToast } from "../ui";
import Reveal from "./Reveal";

const MARK: Record<Mark, string> = { right: "✓", close: "±", wrong: "✗", none: "" };

/** The note with the wine filled in (what you noted blind is kept). */
function filled(d: Draft, w: Wine | undefined, row: RsRow): NoteState {
  const base = fromTasting(d.note);
  const fields = wineFields(w ?? { wineId: row.wineId, producer: row.producer, name: row.name, vintage: row.vintage });
  return { ...base, ...wineFields({}), type: base.type, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) };
}

export default function TastingReveal({ t }: { t: Occasion }) {
  const blind = useMemo(() => blindOrder(t.drafts), [t.drafts]);
  // The wines poured: those opened for it (all of them if none are marked opened yet), in pouring order.
  const pool = useMemo(() => (t.rows.some((r) => r.opened > 0) ? t.rows.filter((r) => r.opened > 0) : t.rows), [t.rows]);
  const [photo, setPhoto] = useState(false);
  // No bottles to tap: the photo it is. It stays up once started, as filling the
  // drafts leaves none blind and saving them as notes comes after that.
  if (!photo && !pool.length && blind.length) setPhoto(true);
  const back = `tastings/${encodeURIComponent(t.id)}`;

  if (photo) {
    return (
      <>
        <a className="back" href={href(back)}>← {tastingTitle(t)}</a>
        <h2 className="st-title"><Icon name="blind" /> Reveal</h2>
        <Reveal drafts={blind} occasionId={t.id} onClose={() => (pool.length && blind.length ? setPhoto(false) : go(back))} />
      </>
    );
  }
  // Paired afresh when the blind drafts change (one added on another device).
  return <TapReveal key={blind.map((d) => d.draftId).join("|")} t={t} blind={blind} pool={pool} back={back} onPhoto={() => setPhoto(true)} />;
}

/** Each Blind # paired with a reserved bottle by tapping. */
function TapReveal({ t, blind, pool, back, onPhoto }: { t: Occasion; blind: Draft[]; pool: RsRow[]; back: string; onPhoto: () => void }) {
  const { data, putTasting, putDraft, removeDraft } = useWorkbook();
  const toast = useToast();
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  /** pair[i] = the row for blind[i], or null. */
  const [pair, setPair] = useState<(string | null)[]>(() => blind.map((_, i) => pool[i]?.rowId ?? null));
  const [active, setActive] = useState(() => Math.max(0, pair.findIndex((p) => p === null)));
  const [busy, setBusy] = useState(false);

  if (!blind.length) {
    return (
      <>
        <a className="back" href={href(back)}>← {tastingTitle(t)}</a>
        <section className="card">
          <p className="muted">No blind drafts waiting for their wine.</p>
        </section>
      </>
    );
  }

  const rowOf = (id: string | null) => pool.find((r) => r.rowId === id);
  const unpaired = pool.filter((r) => !pair.includes(r.rowId));
  const title = (r: RsRow) => {
    const w = wineById.get(r.wineId);
    return (
      <>
        <TypeDot type={w?.type ?? null} /> {w?.producer ?? r.producer} {w ? shortName(w) : r.name} {w?.vintage ?? r.vintage ?? ""}
      </>
    );
  };
  const choose = (rowId: string) => {
    const next = pair.map((x) => (x === rowId ? null : x));
    next[active] = rowId;
    setPair(next);
    const free = next.findIndex((x) => x === null);
    setActive(free >= 0 ? free : active);
  };
  const clear = (i: number) => {
    setPair((p) => p.map((x, k) => (k === i ? null : x)));
    setActive(i);
  };
  const ready = pair.filter(Boolean).length;

  async function save() {
    const list: Revealed[] = [];
    blind.forEach((d, i) => {
      const r = rowOf(pair[i]);
      if (!r) return;
      const state = filled(d, wineById.get(r.wineId), r);
      list.push({ draft: d, cells: toCells(state), finished: validate(state).length === 0 });
    });
    setBusy(true);
    try {
      const res = await saveRevealed(data.file.id, list);
      res.tastings.forEach(putTasting);
      res.drafts.forEach(putDraft);
      res.removed.forEach(removeDraft);
      const kept = res.drafts.length;
      if (res.error) {
        toast({ text: `${describeError(res.error)} (${res.tastings.length} saved before this.)`, error: true });
        setBusy(false);
        return;
      }
      toast({
        text: `${res.tastings.length} note${res.tastings.length === 1 ? "" : "s"} saved${kept ? `; ${kept} still a draft (no type)` : ""}.`,
      });
      go(back);
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }

  return (
    <>
      <a className="back" href={href(back)}>← {tastingTitle(t)}</a>
      <h2 className="st-title"><Icon name="blind" /> Reveal</h2>
      <section className="card">
        {blind.map((d, i) => {
          const r = rowOf(pair[i]);
          const w = r ? wineById.get(r.wineId) : undefined;
          const marks = r && hasGuess(d.note.guess)
            ? scoreGuess(d.note.guess!, { varietal: w?.varietal ?? null, country: w?.country ?? null, region: w?.region ?? null, location: w?.location ?? null, vintage: w?.vintage ?? r.vintage })
                .filter((g) => g.mark !== "none")
            : [];
          return (
            <div key={d.draftId} className={`sl-line rv-row${i === active ? " on" : ""}`}>
              <button type="button" className="rv-blind" onClick={() => setActive(i)} aria-pressed={i === active}>
                <strong>{d.note.name || d.draftId}</strong>
                <span className="muted small">{[d.note.type, d.note.score !== null ? `score ${d.note.score}` : null].filter(Boolean).join(" · ")}</span>
              </button>
              {r ? (
                <button type="button" className="chip-btn on rv-wine" onClick={() => clear(i)} title="Not this one">{title(r)}</button>
              ) : (
                <span className={`rv-empty small${i === active ? " on" : ""}`}>{i === active ? "Tap its wine below" : "Not paired"}</span>
              )}
              {marks.length > 0 && (
                <div className="rv-marks small">
                  {marks.map((g) => (
                    <span key={g.label} className={`rv-mark ${g.mark}`} title={`You said ${g.said}; it was ${g.was}`}>{MARK[g.mark]} {g.label}</span>
                  ))}
                </div>
              )}
              {r && w && d.note.type && w.type && d.note.type.trim().toLowerCase() !== w.type.trim().toLowerCase() && (
                <p className="warn small">Your note says {d.note.type}; this wine is {w.type}. Check this pair.</p>
              )}
            </div>
          );
        })}
      </section>
      {unpaired.length > 0 && (
        <>
          <h3 className="rs-sub">Still to pair</h3>
          <div className="chips">
            {unpaired.map((r) => (
              <button key={r.rowId} type="button" className="chip-btn" onClick={() => choose(r.rowId)}>{title(r)}</button>
            ))}
          </div>
        </>
      )}
      <div className="actions">
        <button type="button" className="primary" disabled={busy || ready === 0} onClick={() => void save()}>
          {busy ? "Saving…" : `Save ${ready} note${ready === 1 ? "" : "s"}`}
        </button>
        <button type="button" disabled={busy} onClick={onPhoto}><Icon name="camera" /> Use a photo</button>
      </div>
    </>
  );
}
