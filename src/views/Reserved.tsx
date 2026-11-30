// Reserved bottles: tastings (a themed dinner, a vertical…) and the wines held
// back for them. The third mode of the Wine list tab, the 🔒 Reserve sheet on a
// wine's page, the tags that show what's held, and the guard that keeps
// reservations within the bottles you have.

import { useEffect, useMemo, useRef, useState } from "react";
import { shortName, type Cell, type Wine } from "../data";
import { LOCATIONS } from "../locations";
import {
  localToday, newTastingId, reservations, reservedByWine, tastingDay, tastingTitle, trimChanges, type Cut, type Held, type Reservation, type RsRow,
} from "../reservemodel";
import { excelSerial } from "../notesmodel";
import { changeReserves, rowCells } from "../reserves";
import { go, href } from "../router";
import { placementOf, spotName } from "../spots";
import { isNya } from "../stocktakemodel";
import { describeError, useWorkbook } from "../store";
import { bottles, Modal, TypeDot, useToast } from "../ui";
import { TYPE_ORDER, typeLabel } from "../winelist";
import { ListModes } from "./SaleLists";
import { spotHref } from "./Storage";

/** Each wine's reserved bottles (WineID → total and by tasting). */
export function useHeld(): Map<string, Held> {
  const { data } = useWorkbook();
  return useMemo(() => reservedByWine(data.reserved), [data.reserved]);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const wineTitle = (w: Pick<Wine, "producer" | "name" | "vintage"> & Partial<Wine>) =>
  [w.producer, shortName(w as Wine), w.vintage].filter(Boolean).join(" ");

// ---- routes -------------------------------------------------------------------------

/** #/reserved (the tastings), #/reserved/new, #/reserved/<id>. */
export default function Reserved({ arg }: { arg?: string }) {
  if (!arg) return <Index />;
  if (arg === "new") return <Editor id={null} />;
  return <Editor id={decodeURIComponent(arg)} />;
}

function Index() {
  const { data } = useWorkbook();
  const list = useMemo(() => reservations(data.reserved), [data.reserved]);
  const today = localToday();
  return (
    <>
      <ListModes on="reserved" />
      <div className="card-head">
        <h2 className="st-title">Reserved</h2>
        <button className="primary small" onClick={() => go("reserved/new")}>+ New tasting</button>
      </div>
      {list.length === 0 ? (
        <section className="card">
          <p>Nothing reserved yet. Start a tasting here, or tap ⋯ More → 🔒 Reserve on a wine.</p>
        </section>
      ) : (
        list.map((t) => {
          const n = t.rows.reduce((s, r) => s + r.bottles, 0);
          const wines = new Set(t.rows.map((r) => r.wineId)).size;
          const past = t.date !== null && t.date < today;
          return (
            <a key={t.id} className="card gb-order gb-order-row" href={href(`reserved/${encodeURIComponent(t.id)}`)}>
              <span className="gb-order-text">
                <strong>🔒 {tastingTitle(t)}</strong>
                <span className="muted small">{plural(wines, "wine")} · {bottles(n)}</span>
              </span>
              <span className={`small sl-when${past ? " warn" : " muted"}`}>{t.date ? tastingDay(t.date, today) : "No date"}</span>
            </a>
          );
        })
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
}
interface Draft {
  name: string;
  date: string;
  note: string;
  lines: DLine[];
}

const draftOf = (t: Reservation | undefined): Draft => ({
  name: t?.name ?? "",
  date: t?.date ?? "",
  note: t?.note ?? "",
  lines: (t?.rows ?? []).map((r) => ({ key: r.rowId, rowId: r.rowId, wineId: r.wineId, bottles: r.bottles })),
});
const same = (a: Draft, b: Draft) =>
  a.name.trim() === b.name.trim() &&
  a.date === b.date &&
  a.note.trim() === b.note.trim() &&
  a.lines.length === b.lines.length &&
  a.lines.every((l, i) => l.rowId === b.lines[i].rowId && l.bottles === b.lines[i].bottles);

let keyN = 0;
const newKey = () => `rs-${Date.now()}-${keyN++}`;

function Editor({ id }: { id: string | null }) {
  const { data, putReserves } = useWorkbook();
  const toast = useToast();
  const held = useHeld();
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  const tasting = useMemo(() => (id ? reservations(data.reserved).find((t) => t.id === id) : undefined), [data.reserved, id]);
  const base = useMemo(() => draftOf(tasting), [tasting]);
  const [draft, setDraft] = useState<Draft>(base);
  const [details, setDetails] = useState(!id);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = !tasting || !same(draft, base);

  if (id && !tasting && !busy) {
    return (
      <section className="card">
        <p>That tasting wasn't found. Its bottles may all have been opened.</p>
        <a href={href("reserved")}>← Reserved</a>
      </section>
    );
  }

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
    if (!draft.lines.length && !tasting) {
      toast({ text: "Add at least one wine first.", error: true });
      return;
    }
    if (!draft.lines.length && !confirm("Every wine is off this tasting, so it will be deleted. Delete it?")) return;
    const tastingId = id ?? newTastingId();
    const date = draft.date || null;
    const note = draft.note.trim();
    const today = localToday();
    const saved = new Map((tasting?.rows ?? []).map((r) => [r.rowId, r] as const));
    const set: { rowId: string; cells: Record<string, Cell> }[] = [];
    const add: Record<string, Cell>[] = [];
    for (const l of draft.lines) {
      const r = l.rowId ? saved.get(l.rowId) : undefined;
      const n = Math.max(1, Math.min(l.bottles, maxFor(l.wineId) || l.bottles));
      if (r) {
        const cells: Record<string, Cell> = {};
        if (r.bottles !== n) cells.Bottles = n;
        if (r.tasting !== name) cells.Tasting = name;
        if (r.date !== date) cells.Date = date ? excelSerial(date) : "";
        if (r.note !== note) cells.Note = note;
        if (Object.keys(cells).length) set.push({ rowId: r.rowId, cells });
      } else {
        const w = wineById.get(l.wineId);
        add.push(rowCells({
          tastingId, tasting: name, date, note, wineId: l.wineId,
          producer: w?.producer ?? null, name: w?.name ?? null, vintage: w?.vintage ?? null, bottles: n,
        }, today));
      }
    }
    const remove = (tasting?.rows ?? []).filter((r) => !draft.lines.some((l) => l.rowId === r.rowId)).map((r) => r.rowId);
    setBusy(true);
    try {
      const rows = await changeReserves(data.file.id, { set, add, remove });
      putReserves(rows);
      if (!draft.lines.length) {
        toast({ text: "Tasting deleted. Its bottles are free again." });
        go("reserved");
        return;
      }
      toast({ text: tasting ? "Tasting saved." : `${name}: ${bottles(total)} reserved.` });
      setDetails(false);
      if (!id) go(`reserved/${encodeURIComponent(tastingId)}`);
      else setDraft(draftOf(reservations(rows).find((t) => t.id === tastingId)));
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function deleteTasting() {
    if (!tasting || !confirm(`Delete “${tastingTitle(tasting)}”? Its bottles are free again; your wines aren't changed.`)) return;
    setBusy(true);
    try {
      putReserves(await changeReserves(data.file.id, { remove: tasting.rows.map((r) => r.rowId) }));
      toast({ text: "Tasting deleted. Its bottles are free again." });
      go("reserved");
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }

  return (
    <>
      <a className="back" href={href("reserved")}>← Reserved</a>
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
              <span>Note (optional)</span>
              <input value={draft.note} placeholder="e.g. at Mark's" onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </label>
          </div>
        </section>
      ) : (
        <div className="card-head rs-head">
          <div>
            <h2 className="st-title">🔒 {draft.name || "Tasting"}</h2>
            <span className="muted small">
              {[draft.date ? tastingDay(draft.date) : "No date", draft.note.trim(), bottles(total)].filter(Boolean).join(" · ")}
            </span>
          </div>
          <button type="button" className="link" onClick={() => setDetails(true)} aria-label="Edit name, date and note" title="Edit name, date and note">✎</button>
        </div>
      )}

      <section className="card">
        {draft.lines.length === 0 && <p className="muted">No wines yet.</p>}
        {draft.lines.map((l) => {
          const w = wineById.get(l.wineId);
          const row = tasting?.rows.find((r) => r.rowId === l.rowId);
          const max = maxFor(l.wineId);
          return (
            <div key={l.key} className="sl-line">
              <div className="sl-line-top">
                <TypeDot type={w?.type ?? null} />
                <span className="sl-wine">
                  {w ? <a href={href(`wine/${w.wineId}`)}><strong>{w.producer}</strong> {shortName(w)} <span className="muted">{w.vintage ?? ""}</span></a> : <>{row ? wineTitle(row) : l.wineId} <span className="warn small">· no longer in the cellar</span></>}
                </span>
                <button type="button" className="link" aria-label="Take off this tasting" onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((x) => x.key !== l.key) }))}>✕</button>
              </div>
              <div className="sl-line-row">
                {w && <WhereTags wine={w} />}
                <span className="rs-step-wrap">
                  <div className="st-step">
                    <button type="button" disabled={l.bottles <= 1} onClick={() => setLine(l.key, l.bottles - 1)} aria-label="Fewer">−</button>
                    <b>{l.bottles}</b>
                    <button type="button" disabled={l.bottles >= max} onClick={() => setLine(l.key, l.bottles + 1)} aria-label="More">+</button>
                  </div>
                </span>
              </div>
              {w && l.bottles > max && <p className="warn small">Only {bottles(max)} left to reserve.</p>}
            </div>
          );
        })}
        <button type="button" className="primary rs-add" onClick={() => setAdding(true)}>+ Add wines</button>
      </section>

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
            setDraft((d) => ({ ...d, lines: [...d.lines, ...ws.map((w) => ({ key: newKey(), wineId: w.wineId ?? "", bottles: 1 }))] }));
            setAdding(false);
          }}
        />
      )}

      {changed && (
        <div className="save-bar">
          <button className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : tasting ? "Save tasting" : "🔒 Reserve"}</button>
          {tasting ? (
            <button className="link" disabled={busy} onClick={() => { setDraft(base); setDetails(false); }}>Undo changes</button>
          ) : (
            <button className="link" disabled={busy} onClick={() => go("reserved")}>Discard</button>
          )}
        </div>
      )}
    </>
  );
}

/** Where a wine's bottles are: K Cellars boxes and Home racks, with counts (each opens that box). */
function WhereTags({ wine }: { wine: Wine }) {
  if (isNya(wine)) return <span className="ws-tag">🚚 Not arrived yet</span>;
  return (
    <span className="ws-tags rs-where">
      {LOCATIONS.flatMap((loc) => {
        const p = placementOf(wine, loc);
        const icon = loc === "Home" ? "🏠" : "📦";
        const label = (spot: string) => (loc === "Home" ? spot : `${loc} ${spotName(spot)}`);
        return [
          ...p.spots.map((s) => (
            <a key={`${loc}-${s.spot}`} className="ws-tag ws-where" href={spotHref(loc, s.spot)}>{icon} {label(s.spot)} ×{s.n}</a>
          )),
          ...(p.unplaced > 0 ? [<span key={`${loc}-none`} className="ws-tag ws-where">{icon} {loc} ×{p.unplaced}</span>] : []),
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
        const text = `🔒 Reserved ×${b.bottles} · ${b.name}`;
        return link ? (
          <a key={b.id} className="ws-tag ws-held" href={href(`reserved/${encodeURIComponent(b.id)}`)}>{text}</a>
        ) : (
          <span key={b.id} className="ws-tag ws-held">{text}</span>
        );
      })}
    </>
  );
}

/** Reserve bottles of one wine for a tasting (or change how many it holds). */
export function ReserveSheet({ wine, onClose }: { wine: Wine; onClose: () => void }) {
  const { data, putReserves } = useWorkbook();
  const toast = useToast();
  const held = useHeld().get(wine.wineId ?? "");
  const list = useMemo(() => reservations(data.reserved), [data.reserved]);
  const today = localToday();
  const upcoming = list.filter((t) => t.date === null || t.date >= today);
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
    const itemId = data.file.id;
    const title = pick === "new" ? name.trim() : chosen ? tastingTitle(chosen) : "";
    if (!title) {
      toast({ text: "Give the tasting a name.", error: true });
      return;
    }
    const tastingId = pick === "new" ? newTastingId() : pick;
    const set: { rowId: string; cells: Record<string, Cell> }[] = [];
    const add: Record<string, Cell>[] = [];
    const remove: string[] = [];
    if (rows.length) {
      if (count === 0) remove.push(...rows.map((r) => r.rowId));
      else {
        if (rows[0].bottles !== count) set.push({ rowId: rows[0].rowId, cells: { Bottles: count } });
        remove.push(...rows.slice(1).map((r) => r.rowId));
      }
    } else {
      add.push(rowCells({
        tastingId, tasting: title, date: pick === "new" ? date || null : chosen?.date ?? null, note: chosen?.note ?? "",
        wineId: wine.wineId ?? "", producer: wine.producer, name: wine.name, vintage: wine.vintage, bottles: count,
      }, today));
    }
    setBusy(true);
    try {
      putReserves(await changeReserves(itemId, { set, add, remove }));
      onClose();
      toast({
        text: count === 0 ? `Off ${title}: the bottles are free again.` : `${bottles(count)} reserved for ${title}.`,
        action: count === 0 ? undefined : { label: "View", run: () => go(`reserved/${encodeURIComponent(tastingId)}`) },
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
          {busy ? "Saving…" : current && count === 0 ? "Free them" : `🔒 Reserve ${count}`}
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
  const { data, putReserves, syncedAt, syncing } = useWorkbook();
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
