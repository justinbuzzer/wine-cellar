// A tasting's blind results, folded away on its page: scores by category against
// your usual, every guess, the best and worst calls, and the grapes you missed.

import { useMemo, useState } from "react";
import { GUESS_LABELS } from "../blindmodel";
import { blindNight, percent, type MissedGrape, type NightGuess, type NightWine } from "../blindnight";
import { shortName } from "../data";
import type { LineResult } from "../lineupmodel";
import { href } from "../router";
import { useWorkbook } from "../store";
import { Fold } from "../ui";

const tone = (g: NightGuess) => (g.mark === "right" || g.mark === "none" ? g.mark : g.near ? "near" : "wrong");
const SIGN = { right: "✓", none: "–", near: "~", wrong: "✗" };
const SPOKEN = { right: "right", none: "no guess", near: "close", wrong: "wrong" };
const notesBefore = (n: number) => (n ? `${n} note${n === 1 ? "" : "s"} before` : "new to you");
const ordinal = (n: number) => (n === 1 ? "First time" : `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"} time`);

function WineTitle({ w }: { w: NightWine }) {
  return <>{[w.note.producer, shortName(w.note)].filter(Boolean).join(" ")} <span className="muted">{w.note.vintage ?? ""}</span></>;
}

function GuessLine({ w }: { w: NightWine }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="bn-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="rs-glass">{w.glass}</span>
        <span className="bn-wine">
          <span className="bn-name">{[w.note.producer, shortName(w.note)].filter(Boolean).join(" ")}</span>
          {w.note.vintage !== null && <span className="muted">{w.note.vintage}</span>}
        </span>
        {w.guesses.map((g) => (
          <span key={g.label} className={`bn-mark ${tone(g)}${g.sure ? " sure" : ""}`} aria-label={`${g.label} ${SPOKEN[tone(g)]}${g.sure ? ", sure" : ""}`}>
            {g.mark === "close" ? "±1" : SIGN[tone(g)]}
          </span>
        ))}
      </button>
      {open && (
        <div className="bn-detail small">
          {w.guesses.map((g) => {
            const seen = g.label === "Grape" ? w.grapeSeen : g.label === "Region" ? w.regionSeen : null;
            return (
              <div key={g.label}>
                <span className="muted">{g.label}</span>
                <span className={`bn-said ${tone(g)}`}>{g.said || "–"}</span>
                <span>{g.was || "–"}{seen !== null && g.was && <span className="muted bn-seen">{notesBefore(seen)}</span>}</span>
              </div>
            );
          })}
          <a href={href(`note/${w.note.tastingId}`)}>Open note</a>
        </div>
      )}
    </>
  );
}

function Call({ title, w }: { title: string; w: NightWine }) {
  const said = w.guesses.filter((g) => g.said && (g.label !== "Country" || !w.guesses[2].said)).map((g) => g.said).join(", ");
  return (
    <div className="bn-call">
      <span className="muted small">{title}</span>
      <span className="bn-between"><strong><WineTitle w={w} /></strong><span className="bl-num">{w.hits}/{w.marked}</span></span>
      <span className="muted small">You said {said}</span>
    </div>
  );
}

function Missed({ m }: { m: MissedGrape }) {
  return (
    <div className="bn-missed">
      <div><strong>{m.was}</strong> <span className="muted">you said</span> {m.said}</div>
      <div className="muted small">{ordinal(m.times)} · {m.seen ? `${m.seen} ${m.wasGrape} note${m.seen === 1 ? "" : "s"} before` : `${m.wasGrape} is new to you`}</div>
      {m.clues && m.clues.length > 0 && (
        <div className="bn-clues small">
          <span className="muted">What you wrote</span><span className="muted">{m.wasGrape}</span><span className="muted">{m.saidGrape}</span>
          {m.clues.map((c) => (
            <div key={c.text} className="bn-clue">
              <span>{c.text}</span>
              <span className={c.real > c.said ? "bn-said right" : ""}>{c.real}%</span>
              <span className={c.said > c.real ? "bn-said wrong" : ""}>{c.said}%</span>
            </div>
          ))}
        </div>
      )}
      {m.clues && !m.clues.length && <div className="small">What you wrote fits both grapes about equally.</div>}
    </div>
  );
}

export default function BlindNight({ results, open, onToggle }: { results: LineResult[]; open: boolean; onToggle: () => void }) {
  const { data } = useWorkbook();
  const s = useMemo(() => blindNight(results, data.tastings), [results, data.tastings]);
  if (!s) return null;
  const rate = (t: { hits: number; marked: number }) => (t.marked ? `${t.hits} of ${t.marked} right · ${percent(t)}%` : "–");
  const near = s.wines.some((w) => w.guesses.some((g) => g.near && g.mark !== "close"));
  return (
    <Fold title="Blind results" summary={`${s.hits} of ${s.marked} right`} open={open} onToggle={onToggle} className="bn">
      <div className="bl-tiles">
        {GUESS_LABELS.map((l) => {
          const f = s.fields[l];
          return (
            <div key={l} className="bl-tile">
              <b>{f.marked ? `${percent(f)}%` : "–"}</b>
              <span>{l}{l === "Vintage" ? " ±1" : ""}</span>
              <small className="muted">{f.usual === null ? `${f.hits}/${f.marked}` : `usually ${f.usual}%`}</small>
            </div>
          );
        })}
      </div>

      <h3>Guesses</h3>
      <div className="bn-row bn-head muted" aria-hidden="true">
        <span /><span /><span>Grp</span><span>Ctry</span><span>Reg</span><span>Vint</span>
      </div>
      {s.wines.map((w) => <GuessLine key={w.note.tastingId} w={w} />)}
      {(s.sure || near) && (
        <p className="muted small bn-key">
          {s.sure && <span><i className="bn-swatch" /> sure</span>}
          {near && <span><b className="bn-said near">~</b> right country</span>}
        </p>
      )}
      {s.misses > 0 && <div className="bl-line"><span>Near misses</span><span className="bl-num">{s.near} of {s.misses}</span></div>}
      {s.sure && (
        <>
          <div className="bl-line"><span>When sure</span><span className="bl-num">{rate(s.sure.sure)}</span></div>
          <div className="bl-line"><span>When not sure</span><span className="bl-num">{rate(s.sure.unsure)}</span></div>
        </>
      )}

      {s.best && s.worst && (
        <div className="bn-calls">
          <Call title="Best call" w={s.best} />
          <Call title="Fooled you most" w={s.worst} />
        </div>
      )}

      {s.missed.length > 0 && (
        <>
          <h3>{s.missed.length === 1 ? "Grape you missed" : "Grapes you missed"}</h3>
          {s.missed.map((m) => <Missed key={m.glass} m={m} />)}
        </>
      )}
    </Fold>
  );
}
