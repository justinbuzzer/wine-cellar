// The tasting page's line-up tools: a quick score and a note for each wine opened,
// notes or blind drafts started for the whole line-up, and a past tasting's
// results.

import { Icon } from "../icons";
import { useEffect, useState } from "react";
import { type Cell, type Wine } from "../data";
import { addDrafts, deleteDrafts, updateDraft } from "../drafts";
import { noteDate, summarise, type LineResult } from "../lineupmodel";
import { addTasting, updateTasting } from "../notes";
import { EMPTY, fromTasting, toCells, wineFields } from "../noteState";
import { blindOrder, nextBlindNumber } from "../reveal";
import { localToday, tastingTitle, type Occasion, type RsRow } from "../reservemodel";
import { go } from "../router";
import { describeError, useWorkbook } from "../store";
import { bottles, useToast } from "../ui";

/** The wine's details for a note, from the cellar (or the tasting's row if it's gone). */
const fieldsOf = (row: RsRow, wine: Wine | undefined) =>
  wineFields(wine ?? { wineId: row.wineId, producer: row.producer, name: row.name, vintage: row.vintage });

/** Where a note at this tasting goes: on it, and its who/where as the note's Source. */
const atTasting = (t: Occasion) => ({ occasionId: t.id, source: t.where });

/** A score for a wine opened at the tasting: saved on its note (or draft), or as a note with just the score. */
export function ScoreBox({ t, res, wine }: { t: Occasion; res: LineResult; wine: Wine | undefined }) {
  const { data, putTasting, putDraft } = useWorkbook();
  const toast = useToast();
  const now = res.score === null ? "" : String(res.score);
  const [v, setV] = useState(now);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(now), [now]);

  async function commit() {
    const s = v.trim();
    if (s === now) return;
    const n = Math.round(Number(s));
    if (!s || !Number.isFinite(n) || n < 1 || n > 100) {
      setV(now);
      if (s) toast({ text: "A score is a number up to 100.", error: true });
      return;
    }
    setBusy(true);
    try {
      const id = data.file.id;
      if (res.note?.tastingId) putTasting(await updateTasting(id, res.note.tastingId, { Score: n }));
      else if (res.draft) putDraft(await updateDraft(id, res.draft.draftId, toCells({ ...fromTasting(res.draft.note), score: n })));
      else if (res.row) putTasting(await addTasting(id, toCells({ ...EMPTY, ...atTasting(t), ...fieldsOf(res.row, wine), score: n, date: noteDate(res.row, data.history, t.date) })));
    } catch (e) {
      setV(now);
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <input
      className="rs-score"
      inputMode="numeric"
      value={v}
      disabled={busy}
      placeholder="–"
      aria-label="Score"
      title={res.note ? "Score (on its note)" : "Score: saved as a note with just the score"}
      onChange={(e) => setV(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** Opens the wine's note, its draft, or a new note dated when it was drunk. */
export function NoteButton({ t, res }: { t: Occasion; res: LineResult }) {
  const { data } = useWorkbook();
  if (res.note?.tastingId) return <button type="button" className="small" onClick={() => go(`note/${res.note!.tastingId}`)}><Icon name="note" /> Note</button>;
  if (res.draft) return <button type="button" className="small" onClick={() => go(`note/draft/${res.draft!.draftId}`)}><Icon name="pen" /> Draft</button>;
  const row = res.row;
  if (!row) return null;
  return (
    <button type="button" className="small" onClick={() => go(`note/new/at/${encodeURIComponent(t.id)}/${encodeURIComponent(row.wineId)}/${noteDate(row, data.history, t.date)}`)}>
      <Icon name="pen" /> Note
    </button>
  );
}

/** Start notes (one draft per wine opened) or a blind tasting (Blind #1…), or reveal it. */
export function NotesActions({ t, results, wineById }: { t: Occasion; results: LineResult[]; wineById: Map<string, Wine> }) {
  const { data, putDraft, removeDraft } = useWorkbook();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const opened = results.filter((r) => (r.row?.opened ?? 0) > 0);
  const needNotes = opened.filter((r) => !r.note && !r.draft);
  const waiting = blindOrder(t.drafts);
  if (!needNotes.length && !waiting.length && (t.past || !opened.length)) return null;

  async function start(list: Record<string, Cell>[], what: string) {
    setBusy(true);
    try {
      const made = await addDrafts(data.file.id, list);
      made.forEach(putDraft);
      toast({
        text: what,
        action: {
          label: "Undo",
          run: async () => {
            try {
              await deleteDrafts(data.file.id, made.map((d) => d.draftId), removeDraft);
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

  // Drafts start with no score (you give it when you taste).
  const startNotes = () =>
    start(
      needNotes.map((r) => ({ ...toCells({ ...EMPTY, ...atTasting(t), ...fieldsOf(r.row!, wineById.get(r.row!.wineId)), date: noteDate(r.row!, data.history, t.date) }), Score: "" })),
      `${needNotes.length === 1 ? "A draft" : `${needNotes.length} drafts`} started for ${tastingTitle(t)}.`,
    );
  const tasteBlind = () => {
    const first = nextBlindNumber(t.drafts, t.notes.filter((n) => n.blind).length);
    const today = localToday();
    const list = opened.map((_, i) => ({ ...toCells({ ...EMPTY, ...atTasting(t), name: `Blind #${first + i}`, blind: true, date: today }), Score: "" }));
    void start(list, `Blind #${first}${list.length > 1 ? `–#${first + list.length - 1}` : ""} started for ${tastingTitle(t)}.`);
  };

  return (
    <div className="rs-actions">
      {needNotes.length > 0 && (
        <button type="button" disabled={busy} onClick={() => void startNotes()}><Icon name="pen" /> Start {needNotes.length === 1 ? "a note" : `${needNotes.length} notes`}</button>
      )}
      {waiting.length > 0 ? (
        <button type="button" disabled={busy} onClick={() => go(`tastings/${encodeURIComponent(t.id)}/reveal`)}><Icon name="blind" /> Reveal {waiting.length} blind</button>
      ) : (
        !t.past && opened.length > 0 && <button type="button" disabled={busy} onClick={tasteBlind}><Icon name="blind" /> Taste blind</button>
      )}
    </div>
  );
}

/** A past tasting: how it went, and any bottles still held for it. */
export function PastSummary({
  t, results, best, setBest, onOpen, onFree, onMoveDate, busy,
}: {
  t: Occasion;
  results: LineResult[];
  best: boolean;
  setBest: (b: boolean) => void;
  onOpen: () => void;
  onFree: () => void;
  onMoveDate: () => void;
  busy: boolean;
}) {
  const s = summarise(results);
  const left = t.rows.filter((r) => r.bottles > 0);
  return (
    <>
      <div className="rs-tiles">
        <div><b>{s.wines}</b><span className="muted small">{s.wines === 1 ? "wine" : "wines"}</span></div>
        <div><b>{s.avg ?? "–"}</b><span className="muted small">average score</span></div>
        {s.guessed > 0 && <div><b>{s.right}/{s.guessed}</b><span className="muted small">guesses right</span></div>}
      </div>
      {t.held > 0 && (
        <div className="rs-left">
          <span>
            <span className="ws-tag ws-held"><Icon name="lock" /> {bottles(t.held)} still reserved</span>{" "}
            <span className="muted small">{left.map((r) => [r.producer, r.vintage].filter(Boolean).join(" ")).join(", ")}</span>
          </span>
          <div className="rs-actions">
            <button type="button" className="small" disabled={busy} onClick={onOpen}><Icon name="glass" /> Open</button>
            <button type="button" className="small" disabled={busy} onClick={onFree}>Free {t.held === 1 ? "it" : "them"}</button>
            <button type="button" className="small" disabled={busy} onClick={onMoveDate}>Move date</button>
          </div>
        </div>
      )}
      {s.wines > 1 && (
        <div className="rs-sort" role="radiogroup" aria-label="Order">
          <button type="button" role="radio" aria-checked={best} className={best ? "on" : ""} onClick={() => setBest(true)}>Best first</button>
          <button type="button" role="radio" aria-checked={!best} className={best ? "" : "on"} onClick={() => setBest(false)}>Pour order</button>
        </div>
      )}
    </>
  );
}
