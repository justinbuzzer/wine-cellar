import { Icon } from "../icons";
import { useLayoutEffect, useMemo, useState } from "react";
import { shortName, type Tasting } from "../data";
import { EMPTY_QUERY, fold, highlightParts, searchNotes, tokens, type GrapeKind, type NoteQuery, type NoteSort } from "../notesearch";
import { forgetScroll, go, href } from "../router";
import { describeError, useWorkbook } from "../store";
import { deleteDrafts, formatSaved, newestDrafts, type Draft } from "../drafts";
import { labelReaderOn } from "../label";
import Reveal from "./Reveal";
import { Chev, FilterChip, FilterHeader, metaLine, Modal, restoreListPosition, TypeDot, typeName, useLongPress, useToast, ScoreBadge } from "../ui";
import { newTastingId, noteGroups, tastingDay, tastingTitle, type NoteGroup } from "../reservemodel";
import { useOccasions, useSaveOccasion } from "../occasions";
import { blindOrder } from "../reveal";

// Kept outside the component so the search survives opening a note and coming back.
let saved: NoteQuery = EMPTY_QUERY;
let savedShown = 50;
/** The note you last opened, highlighted when you come back to the list. */
let lastOpened: string | null = null;

const PAGE = 50;

/** Opens Notes with these filters, best scores first (used by the Overview page). */
export function showInNotes(p: Partial<NoteQuery>) {
  saved = { ...EMPTY_QUERY, sort: "score", ...p };
  savedShown = PAGE;
  lastOpened = null;
  forgetScroll("notes");
  go("notes");
}

const SCORES = [85, 88, 90, 92, 94, 96];

const uniq = (xs: (string | number | null)[]) =>
  [...new Set(xs.filter((x): x is string | number => x !== null && x !== "").map(String))].sort((a, b) => a.localeCompare(b));

export default function Notes() {
  const { data } = useWorkbook();
  const [f, setF] = useState<NoteQuery>(saved);
  const [shown, setShown] = useState(savedShown);
  // Press and hold a note to select notes, to make a tasting of them or add them to one.
  const tastingsOn = data.prefs.features.reserving || data.prefs.features.blind;
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const hold = useLongPress();
  const occasionNames = useMemo(() => new Map((data.events ?? []).map((e) => [e.id, e.name] as const)), [data.events]);
  const toggle = (id: string) =>
    setPicked((p) => {
      const s = new Set(p);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s.size ? s : null;
    });
  const update = (p: Partial<NoteQuery>) => {
    setF((prev) => (saved = { ...prev, ...p }));
    setShown((savedShown = PAGE));
  };

  // Coming back from a note: return to the same spot and highlight that note.
  useLayoutEffect(() => {
    restoreListPosition("notes", lastOpened ? `[data-note="${CSS.escape(lastOpened)}"]` : null);
  }, []);

  const all = data.tastings;
  const typeOrder = data.lists["List_Type"] ?? [];
  const types = uniq(all.map((t) => t.type)).sort((a, b) => (typeOrder.indexOf(a) + 1 || 99) - (typeOrder.indexOf(b) + 1 || 99));
  const countries = uniq(all.map((t) => t.country));
  const regions = uniq(all.filter((t) => !f.country || t.country === f.country).map((t) => t.region));
  const years = uniq(all.map((t) => t.yearTasted)).reverse();
  const varietals = useMemo(() => uniq(all.map((t) => t.varietal)), [all]);
  const sources = useMemo(() => uniq(all.map((t) => t.source)), [all]);

  const results = useMemo(() => searchNotes(all, f), [all, f]);
  const words = tokens(f.q);
  const filtersActive = JSON.stringify({ ...f, q: "", sort: "" }) !== JSON.stringify({ ...EMPTY_QUERY, q: "", sort: "" });
  const activeFilters = (Object.keys(EMPTY_QUERY) as (keyof NoteQuery)[]).filter(
    (k) => k !== "q" && k !== "sort" && f[k] !== EMPTY_QUERY[k],
  ).length;
  const scored =results.filter((t) => t.score !== null);
  const avg = scored.length ? scored.reduce((s, t) => s + (t.score ?? 0), 0) / scored.length : null;

  if (data.tastings.length === 0 && data.drafts.length === 0) {
    return (
      <>
        <NotesModes on="notes" />
        <section className="card empty-card">
          <Icon name="pen" className="empty-icon" />
          <h2>No tasting notes yet</h2>
          <p className="muted">Write one while the wine's in the glass: what you smell and taste, and a score.</p>
          <div className="actions">
            <button className="primary" onClick={() => go("note/new")}><Icon name="pen" /> Write a note</button>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <NotesModes on="notes" />
      <FilterHeader
        id="notes"
        watch={JSON.stringify(f)}
        q={f.q}
        onQ={(q) => update({ q })}
        placeholder="Search…"
        active={activeFilters}
        onClear={filtersActive ? () => update({ ...EMPTY_QUERY, q: f.q, sort: f.sort }) : undefined}
        summary={
          <>
            {results.length === all.length ? (
              <><strong>{all.length.toLocaleString()}</strong> note{all.length === 1 ? "" : "s"}</>
            ) : (
              <><strong>{results.length.toLocaleString()}</strong> of {all.length.toLocaleString()}</>
            )}
            {avg !== null && <><br />avg <strong>{avg.toFixed(1)}</strong></>}
          </>
        }
        actions={
          <button className="primary icon-btn" onClick={() => go("note/new")} aria-label="New note" title="New note"><Icon name="pen" /></button>
        }
      >
            <FilterChip label="Type" on={!!f.type}>
              <select value={f.type} onChange={(e) => update({ type: e.target.value })} aria-label="Type">
                <option value="">All types</option>
                {types.map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
              </select>
            </FilterChip>
            <FilterChip label="Country" on={!!f.country}>
              <select value={f.country} onChange={(e) => update({ country: e.target.value, region: "" })} aria-label="Country">
                <option value="">All countries</option>
                {countries.map((c) => <option key={c}>{c}</option>)}
              </select>
            </FilterChip>
            <FilterChip label="Region" on={!!f.region}>
              <select value={f.region} onChange={(e) => update({ region: e.target.value })} aria-label="Region">
                <option value="">All regions</option>
                {regions.map((r) => <option key={r}>{r}</option>)}
              </select>
            </FilterChip>
            <input
              value={f.varietal}
              onChange={(e) => update({ varietal: e.target.value })}
              placeholder="Grape"
              list="dl-notes-varietal"
              aria-label="Grape"
            />
            <FilterChip label="Single & blends" on={!!f.kind}>
              <select value={f.kind} onChange={(e) => update({ kind: e.target.value as GrapeKind })} aria-label="Single varietal or blend">
                <option value="">Single & blends</option>
                <option value="single">Single varietal</option>
                <option value="blend">Blends</option>
              </select>
            </FilterChip>
            <FilterChip label="Score" on={f.minScore > 0}>
              <select value={f.minScore} onChange={(e) => update({ minScore: Number(e.target.value) })} aria-label="Minimum score">
                <option value={0}>Any score</option>
                {SCORES.map((s) => <option key={s} value={s}>{s}+</option>)}
              </select>
            </FilterChip>
            <FilterChip label="Year tasted" on={!!f.year}>
              <select value={f.year} onChange={(e) => update({ year: e.target.value })} aria-label="Year tasted">
                <option value="">Any year</option>
                {years.map((y) => <option key={y}>{y}</option>)}
              </select>
            </FilterChip>
            <input
              value={f.source}
              onChange={(e) => update({ source: e.target.value })}
              placeholder="Who / where"
              list="dl-notes-source"
              aria-label="Source"
            />
            <datalist id="dl-notes-varietal">{varietals.map((v) => <option key={v} value={v} />)}</datalist>
            <datalist id="dl-notes-source">{sources.map((v) => <option key={v} value={v} />)}</datalist>
            <FilterChip>
              <select value={f.sort} onChange={(e) => update({ sort: e.target.value as NoteSort })} aria-label="Sort">
                <option value="newest">Sort: Newest first</option>
                <option value="score">Sort: Highest score</option>
                <option value="name">Sort: Wine name</option>
              </select>
            </FilterChip>
      </FilterHeader>

      {tastingsOn && <TastingHints />}

      <DraftsBox drafts={data.drafts} />

      {results.length === 0 ? (
        <p className="muted center-text">No notes match.</p>
      ) : (
        <section className="card notes-list">
          {results.slice(0, shown).map((t) => {
            const id = t.tastingId ?? "";
            const at = t.occasionId ? occasionNames.get(t.occasionId) : undefined;
            if (picked) {
              return (
                <label key={id} className={picked.has(id) ? "tasting-row note-pick on" : "tasting-row note-pick"} onClickCapture={hold.swallow}>
                  <input type="checkbox" checked={picked.has(id)} onChange={() => toggle(id)} />
                  <ResultBody t={t} words={words} at={at} />
                </label>
              );
            }
            return <ResultRow key={id} t={t} words={words} at={at} hold={tastingsOn ? hold.bind(() => setPicked(new Set([id]))) : undefined} />;
          })}
          {results.length > shown && (
            <button className="show-more" onClick={() => setShown((savedShown = shown + PAGE))}>
              Show more ({(results.length - shown).toLocaleString()} left)
            </button>
          )}
        </section>
      )}
      {picked && <PickedBar notes={data.tastings.filter((t) => picked.has(t.tastingId ?? ""))} onDone={() => setPicked(null)} />}
    </>
  );
}

// ---- notes into tastings ------------------------------------------------------------

const DISMISSED = "wc.tastingHints.dismissed";
const dismissed = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED) ?? "[]") as string[];
  } catch {
    return [];
  }
};
const day10 = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** A new tasting for these notes and drafts: dated and placed as they are, named for what it was. */
function headerFor(notes: Tasting[], drafts: Draft[]) {
  const all = [...notes, ...drafts.map((d) => d.note)];
  const dates = [...new Set(all.map((n) => day10(n.dateTasted)).filter((d): d is string => !!d))].sort();
  const sources = [...new Set(all.map((n) => (n.source ?? "").trim()).filter(Boolean))];
  const blind = all.some((n) => n.blind);
  return { id: newTastingId(), name: blind ? "Blind tasting" : "Tasting", date: dates[0] ?? null, where: sources.length === 1 ? sources[0] : "" };
}

/** Dated notes from one day and one place, not on a tasting yet: one tap makes them one. */
function TastingHints() {
  const { data } = useWorkbook();
  const saveIt = useSaveOccasion();
  const toast = useToast();
  const [gone, setGone] = useState(dismissed);
  const [busy, setBusy] = useState("");
  /** The card opened to show its wines. */
  const [open, setOpen] = useState("");
  const groups = useMemo(() => noteGroups(data.tastings, data.drafts).filter((g) => !gone.includes(g.key)).slice(0, 3), [data.tastings, data.drafts, gone]);
  if (!groups.length) return null;
  const dismiss = (g: NoteGroup) => {
    const next = [...gone, g.key];
    localStorage.setItem(DISMISSED, JSON.stringify(next));
    setGone(next);
  };
  async function make(g: NoteGroup) {
    const h = headerFor(g.notes, g.drafts);
    setBusy(g.key);
    try {
      await saveIt({ header: h, link: { notes: g.notes.map((n) => n.tastingId ?? "").filter(Boolean), drafts: g.drafts.map((d) => d.draftId), to: h.id } });
      go(`tastings/${encodeURIComponent(h.id)}`);
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy("");
    }
  }
  return (
    <>
      {groups.map((g) => {
        const n = g.notes.length + g.drafts.length;
        const blind = g.notes.some((x) => x.blind) || g.drafts.some((x) => x.note.blind);
        const isOpen = open === g.key;
        // In the order they were written (notes, then drafts).
        const wines = [
          ...[...g.notes].sort((a, b) => (a.tastingId ?? "").localeCompare(b.tastingId ?? "")).map((t) => ({ key: t.tastingId ?? "", to: `note/${t.tastingId}`, t, draft: false })),
          ...g.drafts.map((d) => ({ key: d.draftId, to: `note/draft/${d.draftId}`, t: d.note, draft: true })),
        ];
        return (
          <section key={g.key} className={isOpen ? "card tasting-hint open" : "card tasting-hint"}>
            <div className="tasting-hint-head">
              <button type="button" className="tasting-hint-text" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : g.key)}>
                <span>
                  <Icon name={blind ? "blind" : "glass"} /> <strong>{n} notes</strong> on {tastingDay(g.date)}
                  {g.source && <span className="muted"> · {g.source}</span>}
                </span>
                <Chev up={isOpen} />
              </button>
              <button type="button" className="primary small" disabled={!!busy} onClick={() => void make(g)}>
                {busy === g.key ? "Making…" : "Make it a tasting"}
              </button>
              <button type="button" className="link" aria-label="Not a tasting" title="Not a tasting" onClick={() => dismiss(g)}>✕</button>
            </div>
            {isOpen && (
              <div className="tasting-hint-wines">
                {wines.map((w) => (
                  <a key={w.key} className="tasting-row note-link tasting-hint-wine" href={href(w.to)}>
                    <ScoreBadge score={w.t.score} size="sm" />
                    <span className="tasting-hint-name">
                      <TypeDot type={w.t.type} /> {w.t.producer && <strong>{w.t.producer} </strong>}
                      {w.t.name ? shortName(w.t) : <span className="muted">No wine yet</span>} <span className="muted">{w.t.vintage}</span>
                      {w.t.blind && <> <Icon name="blind" /></>}
                      {w.draft && <span className="muted small"> · draft</span>}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

/** Notes picked by press and hold: a new tasting of them, or onto one you have. */
function PickedBar({ notes, onDone }: { notes: Tasting[]; onDone: () => void }) {
  const saveIt = useSaveOccasion();
  const occasions = useOccasions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const ids = notes.map((n) => n.tastingId ?? "").filter(Boolean);
  // Tastings to add them to: closest in date first.
  const near = useMemo(() => {
    const d = day10(notes.find((n) => day10(n.dateTasted))?.dateTasted ?? null);
    const at = (s: string | null) => (s ? Date.parse(`${s}T00:00:00`) : 0);
    return [...occasions].sort((a, b) => (d ? Math.abs(at(a.date) - at(d)) - Math.abs(at(b.date) - at(d)) : 0));
  }, [occasions, notes]);
  async function run(c: Parameters<typeof saveIt>[0], id: string, text: string) {
    setBusy(true);
    try {
      await saveIt(c);
      onDone();
      toast({ text, action: { label: "View", run: () => go(`tastings/${encodeURIComponent(id)}`) } });
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }
  const many = `${ids.length} note${ids.length === 1 ? "" : "s"}`;
  return (
    <>
      <div className="select-bar">
        <span><strong>{ids.length}</strong> note{ids.length === 1 ? "" : "s"}</span>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
        <span className="select-actions">
          <button type="button" disabled={busy || !ids.length || !occasions.length} onClick={() => setChoosing(true)}>Add to…</button>
          <button
            type="button"
            className="primary"
            disabled={busy || !ids.length}
            onClick={() => {
              const h = headerFor(notes, []);
              void run({ header: h, link: { notes: ids, drafts: [], to: h.id } }, h.id, `New tasting made of ${many}.`);
            }}
          >
            <Icon name="glass" /> New tasting
          </button>
        </span>
      </div>
      {choosing && (
        <Modal title={`Add ${many} to…`} onClose={() => setChoosing(false)}>
          <div className="choice-list">
            {near.slice(0, 20).map((t) => (
              <button
                key={t.id}
                type="button"
                className="choice"
                disabled={busy}
                onClick={() => {
                  setChoosing(false);
                  void run({ link: { notes: ids, drafts: [], to: t.id } }, t.id, `${many} added to ${tastingTitle(t)}.`);
                }}
              >
                <span>{tastingTitle(t)}</span>
                <span className="muted small">{[t.date ? tastingDay(t.date) : null, t.where || null].filter(Boolean).join(" · ")}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

/** Unfinished notes: folded away until you open the list. Press and hold a draft to select. */
function DraftsBox({ drafts }: { drafts: Draft[] }) {
  const { data, removeDraft } = useWorkbook();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [revealing, setRevealing] = useState(false);
  /** Select mode: the ticked draft IDs (null = not selecting). */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const hold = useLongPress();
  if (!drafts.length) return null;
  const list = newestDrafts(drafts);
  const occasionName = (id: string) => (data.events ?? []).find((e) => e.id === id)?.name;
  // Blind drafts on a tasting are revealed from the tasting; this is for any others.
  const looseBlind = blindOrder(drafts.filter((d) => !d.note.occasionId)).length > 0;
  const selecting = picked !== null;
  const ticked = list.filter((d) => picked?.has(d.draftId));
  const toggle = (id: string) =>
    setPicked((p) => {
      const s = new Set(p);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      // Unticking the last one leaves Select mode.
      return s.size ? s : null;
    });

  async function deletePicked() {
    const n = ticked.length;
    if (!n || !window.confirm(`Delete ${n} draft${n === 1 ? "" : "s"}? This can't be undone.`)) return;
    setBusy(true);
    let gone = 0;
    try {
      await deleteDrafts(
        data.file.id,
        ticked.map((d) => d.draftId),
        (id) => {
          gone++;
          removeDraft(id);
        },
      );
      toast({ text: `${n} draft${n === 1 ? "" : "s"} deleted.` });
      setPicked(null);
    } catch (e) {
      toast({ text: `${describeError(e)}${gone ? ` (${gone} deleted before this.)` : ""}`, error: true });
      setPicked((p) => {
        const left = new Set([...(p ?? [])].filter((id) => drafts.some((d) => d.draftId === id)));
        return left.size ? left : null;
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={open ? "card drafts-box open" : "card drafts-box"}>
      <div className="drafts-head">
        <button type="button" className="drafts-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span>
            {selecting ? (
              <strong>{ticked.length} selected</strong>
            ) : (
              <>
                <strong>Drafts</strong> <span className="muted">({drafts.length})</span>
              </>
            )}
          </span>
          {!selecting && <Chev up={open} />}
        </button>
        {open && selecting && (
          <button
            type="button"
            className="link"
            onClick={() => setPicked(ticked.length === list.length ? null : new Set(list.map((d) => d.draftId)))}
          >
            {ticked.length === list.length ? "Select none" : "Select all"}
          </button>
        )}
      </div>
      {open && (
        <div className="drafts-list">
          {list.map((d) => {
            const n = d.note;
            const progress = [
              n.type,
              n.nose ? "nose done" : null,
              n.score !== null ? `score ${n.score}` : "no score yet",
            ].filter(Boolean).join(" · ");
            const body = (
              <>
                <div>
                  <TypeDot type={n.type} /> {n.producer && <strong>{n.producer} </strong>}
                  {n.name ? shortName(n) : <span className="muted">No wine yet</span>} <span className="muted">{n.vintage}</span>
                </div>
                <div className="muted small">
                  {d.saved ? `Saved ${formatSaved(d.saved)} · ` : ""}
                  {progress}
                  {n.source ? ` · ${n.source}` : ""}
                  {n.occasionId && occasionName(n.occasionId) ? <> · <Icon name="glass" /> {occasionName(n.occasionId)}</> : null}
                </div>
              </>
            );
            return selecting ? (
              <label
                key={d.draftId}
                className={picked.has(d.draftId) ? "tasting-row draft-pick on" : "tasting-row draft-pick"}
                onClickCapture={hold.swallow}
              >
                <input type="checkbox" checked={picked.has(d.draftId)} disabled={busy} onChange={() => toggle(d.draftId)} />
                <div>{body}</div>
              </label>
            ) : (
              <a
                key={d.draftId}
                className="tasting-row note-link draft-row"
                href={href(`note/draft/${d.draftId}`)}
                {...hold.bind(() => {
                  setRevealing(false);
                  setPicked(new Set([d.draftId]));
                })}
              >
                {body}
              </a>
            );
          })}
          {selecting && (
            <div className="actions drafts-actions">
              <button type="button" className="danger" disabled={busy || !ticked.length} onClick={() => void deletePicked()}>
                {busy ? "Deleting…" : `Delete ${ticked.length} draft${ticked.length === 1 ? "" : "s"}`}
              </button>
              <button type="button" className="link" disabled={busy} onClick={() => setPicked(null)}>
                Done
              </button>
            </div>
          )}
          {/* Stays up once started: the drafts it fills are no longer blind, and saving them comes after. */}
          {!selecting && labelReaderOn() && (looseBlind || revealing) &&
            (revealing ? (
              <Reveal onClose={() => setRevealing(false)} />
            ) : (
              <div className="actions drafts-actions">
                <button type="button" className="primary" onClick={() => setRevealing(true)}>
                  <Icon name="camera" /> Reveal with line-up photo
                </button>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

function Hl({ text, words }: { text: string | number | null; words: string[] }) {
  if (text === null || text === "") return null;
  return (
    <>
      {highlightParts(String(text), words).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

function ResultRow({ t, words, at, hold }: { t: Tasting; words: string[]; at?: string; hold?: ReturnType<ReturnType<typeof useLongPress>["bind"]> }) {
  return (
    <a
      className="tasting-row note-link result"
      href={href(`note/${t.tastingId}`)}
      data-note={t.tastingId ?? undefined}
      onClick={() => {
        lastOpened = t.tastingId;
      }}
      {...hold}
    >
      <ResultBody t={t} words={words} at={at} />
    </a>
  );
}

/** A note in the list: score, wine, where it's from, when and at which tasting, and its words. */
function ResultBody({ t, words, at }: { t: Tasting; words: string[]; at?: string }) {
  const matchesIn = (s: string | null) => !!s && words.some((w) => fold(s).includes(w));
  const showTaste = t.taste && t.taste !== t.nose && matchesIn(t.taste);
  const showNote = t.note && (matchesIn(t.note) || !words.length);
  return (
    <div className="result-body">
      <div className="result-head">
        <ScoreBadge score={t.score} />
        <div className="result-wine">
          <div>
            <TypeDot type={t.type} />{" "}
            {t.producer && <strong><Hl text={t.producer} words={words} /> </strong>}
            <Hl text={shortName(t)} words={words} /> <span className="muted">{t.vintage}</span>
          </div>
          <div className="muted small">
            <Hl text={metaLine([t.location, t.region, t.country])} words={words} />
          </div>
          <div className="muted small">
            {t.dateTasted ?? t.yearTasted}
            {t.source && <> · <Hl text={t.source} words={words} /></>}
            {at && at.trim().toLowerCase() !== (t.source ?? "").trim().toLowerCase() && <> · <Icon name="glass" /> {at}</>}
          </div>
        </div>
      </div>
      {t.nose && <p className="tasting-text clamp"><Hl text={t.nose} words={words} /></p>}
      {showTaste && <p className="tasting-text clamp"><span className="muted">Palate:</span> <Hl text={t.taste} words={words} /></p>}
      {showNote && <p className="tasting-text clamp"><Hl text={t.note} words={words} /></p>}
    </div>
  );
}

/** Notes, tastings and your blind-tasting results, one switch at the top of each (like the Wine list's). */
export function NotesModes({ on }: { on: "notes" | "tastings" | "blind" }) {
  const ft = useWorkbook().data.prefs.features;
  const tastings = ft.reserving || ft.blind || on === "tastings";
  const blind = ft.blind || on === "blind";
  if (!tastings && !blind) return null;
  return (
    <div className="seg list-modes" role="group" aria-label="Notes, tastings or blind results">
      <button className={on === "notes" ? "on" : ""} onClick={() => go("notes")}>Notes</button>
      {tastings && <button className={on === "tastings" ? "on" : ""} onClick={() => go("tastings")}>Tastings</button>}
      {blind && <button className={on === "blind" ? "on" : ""} onClick={() => go("blind")}>Blind</button>}
    </div>
  );
}
