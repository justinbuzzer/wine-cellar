// Open a tasting's line-up in one go: every bottle still held is ticked, with
// where it comes from (the pull list's choice), dated the tasting's day. One save
// takes them all off, adds them to the bottle history and notes them on the
// tasting; one Undo puts it all back.

import { Icon } from "../icons";
import { useMemo, useState } from "react";
import { shortName } from "../data";
import { openLineUp, undoLineUp, type Pour } from "../lineup";
import { pickSources } from "../lineupmodel";
import { localToday, tastingTitle, type Reservation } from "../reservemodel";
import { sourceLabel } from "../spots";
import { describeError, useWorkbook } from "../store";
import { bottles, Modal, TypeDot, useToast } from "../ui";
import { loadPull } from "./PullList";

export default function OpenLineUp({ t, only, onClose }: { t: Reservation; only?: string; onClose: () => void }) {
  const { data, putWine, putOpening, removeOpening, putReserves } = useWorkbook();
  const toast = useToast();
  const today = localToday();
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  const picks = useMemo(() => loadPull(t.id).picks, [t.id]);
  const lines = t.rows
    .filter((r) => r.bottles > 0)
    .map((r) => {
      const wine = wineById.get(r.wineId);
      const nya = !wine || (wine.status ?? "").trim().toUpperCase() === "NYA";
      const parts = wine && !nya ? pickSources(wine, r.bottles, picks[r.wineId]) : [];
      return { row: r, wine, nya, parts, n: parts.reduce((s, p) => s + p.n, 0) };
    });
  const [on, setOn] = useState<Set<string>>(() => new Set(lines.filter((l) => !l.nya && l.n > 0 && (!only || l.row.rowId === only)).map((l) => l.row.rowId)));
  const [date, setDate] = useState(t.date && t.date <= today ? t.date : today);
  const [busy, setBusy] = useState(false);
  const chosen = lines.filter((l) => on.has(l.row.rowId));
  const n = chosen.reduce((s, l) => s + l.n, 0);
  const name = tastingTitle(t);

  async function open() {
    const pours: Pour[] = chosen.flatMap((l) =>
      l.parts.map((p) => ({ wineId: l.row.wineId, tastingId: t.id, from: p.from.loc, spot: p.from.spot, n: p.n })),
    );
    setBusy(true);
    try {
      const res = await openLineUp(data.file.id, pours, date, name);
      res.wines.forEach(putWine);
      res.openings.forEach(putOpening);
      if (res.rows) putReserves(res.rows);
      onClose();
      toast({
        text: res.logError
          ? `Opened ${bottles(n)}, but the bottle history or the tasting couldn't be updated: ${describeError(res.logError)}`
          : `Opened ${bottles(n)} for ${name}. Enjoy!`,
        error: !!res.logError,
        action: {
          label: "Undo",
          run: async () => {
            try {
              const u = await undoLineUp(data.file.id, res);
              u.wines.forEach(putWine);
              res.openings.forEach((o) => removeOpening(o.openId));
              putReserves(u.rows);
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }

  return (
    <Modal title="🍷 Open line-up" onClose={onClose}>
      <div className="row-2">
        <label className="field">
          <span>Date opened</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} />
        </label>
        <label className="field">
          <span>Occasion</span>
          <input value={name} readOnly />
        </label>
      </div>
      <div className="rs-results">
        {lines.map((l) => {
          const sel = on.has(l.row.rowId);
          const off = l.nya || l.n === 0;
          return (
            <button
              key={l.row.rowId}
              type="button"
              className={`rs-pick${sel ? " on" : ""}`}
              disabled={off || busy}
              aria-pressed={sel}
              onClick={() => setOn((s) => {
                const next = new Set(s);
                if (next.has(l.row.rowId)) next.delete(l.row.rowId);
                else next.add(l.row.rowId);
                return next;
              })}
            >
              <span className={`rs-check${sel ? " on" : ""}`} aria-hidden>{sel ? "✓" : ""}</span>
              <span className="rs-pick-text">
                <span>
                  <TypeDot type={l.wine?.type ?? null} /> <strong>{l.wine?.producer ?? l.row.producer}</strong> {l.wine ? shortName(l.wine) : l.row.name}{" "}
                  <span className="muted">{l.wine?.vintage ?? l.row.vintage ?? ""}</span>
                  {l.row.bottles > 1 && <span className="muted"> ×{l.row.bottles}</span>}
                </span>
                <span className="pick-detail">
                  {l.nya ? <><Icon name="truck" /> Not arrived yet</> : l.n === 0 ? "No bottles left to open" : `from ${l.parts.map((p) => `${sourceLabel(p.from)}${l.parts.length > 1 ? ` ×${p.n}` : ""}`).join(", ")}`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="actions">
        <button type="button" className="primary" disabled={busy || n === 0} onClick={() => void open()}>
          {busy ? "Opening…" : n ? <><Icon name="glass" /> Open {bottles(n)}</> : "Tick the bottles to open"}
        </button>
        <button type="button" className="link" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
