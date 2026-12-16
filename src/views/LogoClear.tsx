// Taking the plain background off your logos (Producer logos page). Each of your
// logos is checked quietly; the ones with a plain, light background are offered
// one at a time, now and cleared side by side, to use or keep. Using one saves it
// to your logo folder as a PNG (replacing the old picture) and to the shared
// library if it's yours there. Ones you keep aren't offered again on this device.

import { useEffect, useState } from "react";
import { clearBackground, readPixels, toPng } from "../logoclear";
import { useLogos, type LogoFile } from "../logos";
import { describeError } from "../store";
import { Modal, useToast } from "../ui";

const KEPT = "wc.logoClear.kept";
const tag = (f: LogoFile) => `${f.id}@${f.eTag}`;
const keptTags = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEPT) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
};
const keep = (f: LogoFile) => localStorage.setItem(KEPT, JSON.stringify([...keptTags(), tag(f)]));

export interface Clearable {
  file: LogoFile;
  producer: string;
  /** The cleared picture. */
  png: Blob;
}

/**
 * Your logos (for these producers: key → name) whose background could come off.
 * Checked one by one in the background; not while `paused` (a review is open).
 */
export function useClearable(names: Map<string, string>, paused: boolean): Clearable[] {
  const logos = useLogos();
  const [found, setFound] = useState<Clearable[]>([]);
  const own = logos.files.filter((f) => names.has(f.key) && logos.get(f.key)?.id === f.id && !/\.svg$/i.test(f.name));
  const sig = own.map(tag).join("|");
  const ready = logos.status === "ready";

  useEffect(() => {
    if (!ready || paused) return;
    let cancelled = false;
    const kept = keptTags();
    void (async () => {
      const out: Clearable[] = [];
      setFound([]);
      for (const f of own) {
        if (cancelled) return;
        if (kept.has(tag(f))) continue;
        try {
          const blob = await fetch(f.src).then((r) => r.blob());
          const { px, w, h } = await readPixels(blob);
          const r = clearBackground(px, w, h);
          if (r.result === "cleared") {
            out.push({ file: f, producer: names.get(f.key) ?? f.key, png: await toPng(r.px, w, h) });
            // The button shows (and counts up) as they're found.
            if (!cancelled) setFound([...out]);
          }
        } catch {
          // Couldn't read it: leave it.
        }
        await new Promise((r) => setTimeout(r, 0));
      }
    })();
    return () => {
      cancelled = true;
    };
    // `own` and `names` are covered by `sig`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, ready, paused]);

  return found;
}

/** One logo at a time: as it is now, and cleared (on a checkerboard). */
export function ClearReview({ items, onClose }: { items: Clearable[]; onClose: () => void }) {
  const logos = useLogos();
  const toast = useToast();
  const [i, setI] = useState(0);
  const [used, setUsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const it = items[i];
  const [after, setAfter] = useState("");
  useEffect(() => {
    if (!it) return;
    const u = URL.createObjectURL(it.png);
    setAfter(u);
    return () => URL.revokeObjectURL(u);
  }, [it]);

  const next = (n: number) => {
    if (i + 1 < items.length) {
      setI(i + 1);
      return;
    }
    onClose();
    toast({ text: n ? `${n} logo${n === 1 ? "" : "s"} cleared.` : "No logos changed." });
  };

  async function use() {
    setBusy(true);
    try {
      await logos.upload(it.producer, { blob: it.png, ext: "png" });
      setUsed(used + 1);
      next(used + 1);
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  if (!it) return null;
  return (
    <Modal title="Clear backgrounds" onClose={onClose}>
      <p className="lc-who">
        <strong>{it.producer}</strong>
        <span className="muted small">{i + 1} of {items.length}</span>
      </p>
      <div className="lc-pair">
        <figure>
          <span className="logo-tile lc-tile"><img src={it.file.src} alt={`${it.producer} logo now`} /></span>
          <figcaption className="muted small">Now</figcaption>
        </figure>
        <figure>
          <span className="logo-tile lc-tile lc-check"><img src={after} alt={`${it.producer} logo with the background taken off`} /></span>
          <figcaption className="muted small">Clear</figcaption>
        </figure>
      </div>
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void use()}>{busy ? "Saving…" : "Use clear"}</button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            keep(it.file);
            next(used);
          }}
        >
          Keep as is
        </button>
      </div>
    </Modal>
  );
}
