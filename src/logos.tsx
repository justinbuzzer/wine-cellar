// Producer logos: one picture per producer, kept in a OneDrive folder next to
// the workbook (config.logoFolder) and named after the producer. A copy is kept
// on this device so they show instantly and offline. Never stored in Excel.
// Producers you have no logo for are filled in from the shared logo library
// (sharedlogos.ts), and your own logos are added to it for everyone else.

import type { CSSProperties } from "react";
import { lightType, typeColour } from "./ui";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { msal } from "./auth";
import { config } from "./config";
import { deleteFile, listFolder, renameFile, uploadFile, type FolderFile } from "./graph";
import { forgetLogo, loadLogos, saveLogo } from "./offline";
import { closestNames, logoFileName, logoKeyFromFileName, producerKey } from "./producers";
import { fetchShared, listShared, shareLogo, sharedLibraryOn, unshareLogo, type SharedEntry } from "./sharedlogos";
import { describeError, useWorkbook } from "./store";
import { Modal, useToast } from "./ui";
import {
  CropEditor,
  fillView,
  fitView,
  loadImage,
  renderCrop,
  suggestCrop,
  type LoadedImage,
  type View,
} from "./logocrop";

export interface LogoFile {
  id: string;
  name: string;
  eTag: string;
  key: string;
  /** Object URL of the saved copy, or OneDrive's short-lived link. */
  src: string;
  /** From the shared library, not your OneDrive. */
  shared?: boolean;
}

type LogoStatus = "loading" | "ready" | "failed";

interface Logos {
  status: LogoStatus;
  /** The logo for a producer, if there is one. */
  get(producer: string | null | undefined): LogoFile | undefined;
  /** Every picture in your folder (including ones that match no producer). Not the shared library's. */
  files: LogoFile[];
  upload(producer: string, image: { blob: Blob; ext: string }): Promise<void>;
  remove(producer: string): Promise<void>;
  /** Re-labels a picture (e.g. after a producer was renamed in Excel). */
  assign(file: LogoFile, producer: string): Promise<void>;
  /** Uses a picture you have for this producer: re-labelled, or copied if the producer it's named after still has wines or notes. */
  reuse(file: LogoFile, producer: string): Promise<void>;
  deleteFile(file: LogoFile): Promise<void>;
}

const LogoContext = createContext<Logos | null>(null);

export function useLogos(): Logos {
  const l = useContext(LogoContext);
  if (!l) throw new Error("useLogos outside LogoProvider");
  return l;
}

const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "png";

export function LogoProvider({ children }: { children: ReactNode }) {
  const prefix = `${import.meta.env.MODE}:${msal.getActiveAccount()?.homeAccountId ?? "none"}`;
  const [files, setFiles] = useState<LogoFile[]>([]);
  const [status, setStatus] = useState<LogoStatus>("loading");
  const urls = useRef(new Set<string>());

  const objectUrl = useCallback((b: Blob) => {
    const u = URL.createObjectURL(b);
    urls.current.add(u);
    return u;
  }, []);
  const release = useCallback((src: string) => {
    if (urls.current.delete(src)) URL.revokeObjectURL(src);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const made = urls.current;
    void (async () => {
      const cached = await loadLogos(prefix);
      if (cancelled) return;
      const byId = new Map<string, LogoFile>();
      for (const c of cached) {
        const key = logoKeyFromFileName(c.name);
        if (key) byId.set(c.id, { id: c.id, name: c.name, eTag: c.eTag, key, src: objectUrl(c.blob) });
      }
      setFiles([...byId.values()]);

      let listing: FolderFile[];
      try {
        listing = await listFolder(config.logoFolder);
      } catch {
        if (!cancelled) setStatus(byId.size ? "ready" : "failed");
        return;
      }
      if (cancelled) return;
      const keep = new Set(listing.map((f) => f.id));
      for (const c of cached) if (!keep.has(c.id)) void forgetLogo(prefix, c.id);

      const result = new Map<string, LogoFile>();
      const todo: FolderFile[] = [];
      for (const f of listing) {
        const key = logoKeyFromFileName(f.name);
        if (!key) continue;
        const have = byId.get(f.id);
        if (have && have.eTag === f.eTag) result.set(f.id, { ...have, name: f.name, key });
        else todo.push(f);
      }
      const show = () => !cancelled && setFiles([...result.values()]);
      show();

      // Download new or changed pictures, a few at a time.
      const next = async (): Promise<void> => {
        const f = todo.shift();
        if (!f || cancelled) return;
        const key = logoKeyFromFileName(f.name)!;
        try {
          if (!f.downloadUrl) throw new Error("no link");
          const res = await fetch(f.downloadUrl);
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          await saveLogo(prefix, { id: f.id, name: f.name, eTag: f.eTag, blob });
          result.set(f.id, { id: f.id, name: f.name, eTag: f.eTag, key, src: objectUrl(blob) });
        } catch {
          // Couldn't keep a copy: show it straight from OneDrive for now.
          if (f.downloadUrl) result.set(f.id, { id: f.id, name: f.name, eTag: f.eTag, key, src: f.downloadUrl });
        }
        show();
        return next();
      };
      await Promise.all([next(), next(), next(), next()]);
      if (!cancelled) setStatus("ready");
    })();
    return () => {
      cancelled = true;
      made.forEach((u) => URL.revokeObjectURL(u));
      made.clear();
    };
  }, [prefix, objectUrl]);

  const byKey = useMemo(() => {
    const m = new Map<string, LogoFile>();
    // Several files for one producer: pick one consistently (first by name).
    for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) if (!m.has(f.key)) m.set(f.key, f);
    return m;
  }, [files]);

  // ---- The shared library: logos others have added, for producers you have none for ----
  const { data } = useWorkbook();
  // Your producers: in the cellar or in your notes.
  const wanted = useMemo(
    () => new Set([...data.wines, ...data.tastings].map((w) => producerKey(w.producer)).filter(Boolean)),
    [data.wines, data.tastings],
  );
  const sharedPrefix = `${import.meta.env.MODE}:shared`;
  const [shared, setShared] = useState<Map<string, LogoFile>>(() => new Map());
  const [library, setLibrary] = useState<Map<string, SharedEntry> | null>(null);
  const sharedFile = useCallback(
    (key: string, v: string, blob: Blob): LogoFile => ({ id: `shared:${key}`, name: key, eTag: v, key, src: objectUrl(blob), shared: true }),
    [objectUrl],
  );

  // Saved copies first, then the library's list (once per start).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cached = await loadLogos(sharedPrefix);
      if (cancelled) return;
      setShared(new Map(cached.map((c) => [c.id, sharedFile(c.id, c.eTag, c.blob)])));
      const list = await listShared();
      if (cancelled || !list) return;
      const lib = new Map(list.map((e) => [e.key, e]));
      // Taken out of the library: forget them here too.
      for (const c of cached) if (!lib.has(c.id)) void forgetLogo(sharedPrefix, c.id);
      setShared((m) => {
        const n = new Map(m);
        for (const [k, file] of n) {
          if (lib.has(k)) continue;
          release(file.src);
          n.delete(k);
        }
        return n;
      });
      setLibrary(lib);
    })();
    return () => {
      cancelled = true;
    };
  }, [sharedPrefix, sharedFile, release]);

  // Fetch the library's pictures for your producers that have no logo of your own.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!library || status === "loading") return;
    const own = new Set(files.map((x) => x.key));
    const need = [...library.values()].filter(
      (e) => wanted.has(e.key) && !own.has(e.key) && shared.get(e.key)?.eTag !== e.v && !asked.current.has(`${e.key}@${e.v}`),
    );
    if (need.length === 0) return;
    need.forEach((e) => asked.current.add(`${e.key}@${e.v}`));
    void (async () => {
      for (let i = 0; i < need.length; i += 20) {
        let got: { key: string; v: string; blob: Blob }[];
        try {
          got = await fetchShared(need.slice(i, i + 20).map((e) => e.key));
        } catch {
          return; // Try again next start.
        }
        for (const g of got) void saveLogo(sharedPrefix, { id: g.key, name: g.key, eTag: g.v, blob: g.blob });
        const add = got.map((g) => sharedFile(g.key, g.v, g.blob));
        setShared((m) => {
          const n = new Map(m);
          for (const a of add) n.set(a.key, a);
          return n;
        });
      }
    })();
  }, [library, status, files, wanted, shared, sharedPrefix, sharedFile]);

  // Your logos the library doesn't have yet are added for everyone (checked once per start).
  const seeded = useRef(false);
  useEffect(() => {
    if (!library || status !== "ready" || seeded.current) return;
    seeded.current = true;
    const todo = [...byKey.values()].filter((x) => wanted.has(x.key) && !library.has(x.key));
    const next = async (): Promise<void> => {
      const x = todo.shift();
      if (!x) return;
      try {
        const blob = await fetch(x.src).then((r) => r.blob());
        await shareLogo(x.key, blob, x.name);
      } catch {
        // Try again next start.
      }
      return next();
    };
    void Promise.all([next(), next(), next()]);
  }, [library, status, byKey, wanted]);

  /** Shares a logo you just saved, and remembers it's yours. */
  const share = (key: string, blob: Blob, name: string) =>
    void shareLogo(key, blob, name).then((r) => {
      if (r === "ok") setLibrary((l) => l && new Map(l).set(key, { key, v: "", mine: true }));
    });

  const value: Logos = {
    status,
    files,
    get: (producer) => {
      const key = producerKey(producer);
      return byKey.get(key) ?? shared.get(key);
    },

    async upload(producer, image) {
      const key = producerKey(producer);
      const saved = await uploadFile(`${config.logoFolder}/${logoFileName(producer, image.ext)}`, image.blob);
      // Other pictures for the same producer (another spelling or file type) go.
      const old = files.filter((f) => f.key === key && f.id !== saved.id);
      await Promise.all(old.map((f) => deleteFile(f.id).catch(() => undefined)));
      old.forEach((f) => {
        release(f.src);
        void forgetLogo(prefix, f.id);
      });
      await saveLogo(prefix, { id: saved.id, name: saved.name, eTag: saved.eTag, blob: image.blob });
      const entry: LogoFile = { id: saved.id, name: saved.name, eTag: saved.eTag, key, src: objectUrl(image.blob) };
      setFiles((fs) => [...fs.filter((f) => f.key !== key && f.id !== saved.id), entry]);
      share(key, image.blob, saved.name);
    },

    async remove(producer) {
      const key = producerKey(producer);
      const gone = files.filter((f) => f.key === key);
      for (const f of gone) await value.deleteFile(f);
      // Yours in the library too: it goes for everyone.
      if (library?.get(key)?.mine) {
        setLibrary((l) => {
          if (!l) return l;
          const n = new Map(l);
          n.delete(key);
          return n;
        });
        void unshareLogo(key);
      }
    },

    async deleteFile(file) {
      await deleteFile(file.id);
      release(file.src);
      void forgetLogo(prefix, file.id);
      setFiles((fs) => fs.filter((f) => f.id !== file.id));
    },

    async assign(file, producer) {
      const key = producerKey(producer);
      const renamed = await renameFile(file.id, logoFileName(producer, extOf(file.name)));
      const old = files.filter((f) => f.key === key && f.id !== file.id);
      await Promise.all(old.map((f) => deleteFile(f.id).catch(() => undefined)));
      old.forEach((f) => {
        release(f.src);
        void forgetLogo(prefix, f.id);
      });
      const entry = { ...file, name: renamed.name, eTag: renamed.eTag, key };
      setFiles((fs) => [...fs.filter((f) => f.id !== file.id && f.key !== key), entry]);
      // Keep the saved copy under its new name/version.
      const blob = await fetch(file.src).then((r) => r.blob()).catch(() => null);
      if (blob && file.src.startsWith("blob:")) await saveLogo(prefix, { id: file.id, name: renamed.name, eTag: renamed.eTag, blob });
      if (blob) share(key, blob, renamed.name);
    },

    async reuse(file, producer) {
      if (!wanted.has(file.key)) return value.assign(file, producer);
      const blob = await fetch(file.src).then((r) => r.blob());
      await value.upload(producer, { blob, ext: extOf(file.name) });
    },
  };

  return <LogoContext.Provider value={value}>{children}</LogoContext.Provider>;
}

// ---- Preparing a picture ----------------------------------------------------

// (See logocrop.tsx.)

// ---- Showing a logo ---------------------------------------------------------

/** Small square tile: the producer's logo, or their initial when there isn't one. */
export function ProducerLogo({ producer, size = "card", type }: { producer: string | null; size?: "card" | "large" | "row"; type?: string | null }) {
  const { get } = useLogos();
  const logo = get(producer);
  if (logo) {
    return (
      <span className={`logo-tile logo-${size}`}>
        <img src={logo.src} alt="" loading="lazy" decoding="async" />
      </span>
    );
  }
  const initial = (producer ?? "").replace(/^(domaine|dom\.|château|chateau|weingut|bodegas?|tenuta|cantina|maison)\s+/i, "").trim()[0];
  const colour = typeColour(type);
  return (
    <span
      className={`logo-tile logo-${size} logo-empty${colour ? " logo-mono" : ""}${lightType(type) ? " light" : ""}`}
      style={colour ? ({ "--tc": colour } as CSSProperties) : undefined}
      aria-hidden
    >
      {initial?.toUpperCase() ?? ""}
    </span>
  );
}

// ---- Adding / changing a logo -----------------------------------------------

/** A picture's name without its file ending, as you'd say it. */
const pictureName = (f: LogoFile) => f.name.replace(/\.[^.]+$/, "");

/** Pick from a long list by name, with the names closest to `near` first. */
export function NamePicker<T>({ label, near, list, nameOf, idOf, disabled, onPick }: {
  label: string;
  near: string;
  list: T[];
  nameOf: (x: T) => string;
  idOf: (x: T) => string;
  disabled?: boolean;
  onPick: (x: T) => void;
}) {
  const close = useMemo(() => closestNames(near, list, nameOf), [near, list, nameOf]);
  const all = useMemo(() => [...list].sort((a, b) => nameOf(a).localeCompare(nameOf(b))), [list, nameOf]);
  const options = (xs: T[]) => xs.map((x) => <option key={idOf(x)} value={idOf(x)}>{nameOf(x)}</option>);
  return (
    <select
      className="name-picker"
      disabled={disabled}
      value=""
      aria-label={label}
      onChange={(e) => {
        const x = list.find((y) => idOf(y) === e.target.value);
        if (x) onPick(x);
      }}
    >
      <option value="">{label}</option>
      {close.length > 0 && <optgroup label="Similar names">{options(close)}</optgroup>}
      {close.length > 0 ? <optgroup label="All">{options(all.filter((x) => !close.includes(x)))}</optgroup> : options(all)}
    </select>
  );
}

const fileId = (f: LogoFile) => f.id;

export function LogoDialog({ producer, onClose }: { producer: string; onClose: () => void }) {
  const logos = useLogos();
  const toast = useToast();
  const current = logos.get(producer);
  const [picked, setPicked] = useState<{ src: LoadedImage; suggested: View; whole: View; fill: View } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.src.url)), [picked]);

  const choose = async (f: Blob | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const src = await loadImage(f);
      const suggested = fitView(suggestCrop(src));
      setPicked({ src, suggested, whole: fitView({ x: 0, y: 0, w: src.w, h: src.h }, 0), fill: fillView(src) });
      setView(suggested);
    } catch (e) {
      setError(describeError(e));
    }
  };

  /** Re-crop the logo already saved. */
  const adjust = async () => {
    if (!current) return;
    try {
      await choose(await fetch(current.src).then((r) => r.blob()));
    } catch {
      setError("Couldn't open the current logo to adjust it. Choose the picture again instead.");
    }
  };

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      toast({ text: done });
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const folder = config.logoFolder.replace(/^\//, "").split("/").join(" › ");

  return (
    <Modal title={`Logo for ${producer}`} onClose={() => !busy && onClose()}>
      {picked && view ? (
        <>
          <CropEditor
            src={picked.src}
            view={view}
            onChange={setView}
            minZ={picked.whole.z * 0.3}
            maxZ={Math.max(picked.fill.z, picked.suggested.z) * 8}
          />
          <p className="muted small crop-help">
            Drag to move. Pinch, scroll or use the slider to resize. What's inside the square is what shows on your
            cards.
          </p>
          <div className="chips crop-presets">
            <button type="button" className="chip-btn" onClick={() => setView(picked.suggested)}>Trim margins</button>
            <button type="button" className="chip-btn" onClick={() => setView(picked.whole)}>Whole picture</button>
            <button type="button" className="chip-btn" onClick={() => setView(picked.fill)}>Fill square</button>
          </div>
        </>
      ) : (
        <div className="logo-preview">
          {current ? (
            <span className="logo-tile logo-preview-tile">
              <img src={current.src} alt="Current logo" />
            </span>
          ) : (
            <span className="logo-tile logo-preview-tile logo-empty">No logo yet</span>
          )}
          {current?.shared && <span className="muted small">From the shared logo library</span>}
        </div>
      )}
      <p className="muted small">
        Used for every wine from {producer}, in your cellar and your notes. Saved in your OneDrive under{" "}
        <strong>{folder}</strong>{sharedLibraryOn() ? ", and shared so friends using the app see it too" : ""}. A screenshot from the winery's website or a photo of the label's crest works well.
      </p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && <p className="warn">{error}</p>}
      {confirmRemove ? (
        <>
          <p>Remove the logo for {producer}? The picture goes to your OneDrive recycle bin.</p>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => void run(() => logos.remove(producer), "Logo removed.")}>
              {busy ? "Removing…" : "Yes, remove"}
            </button>
            <button disabled={busy} onClick={() => setConfirmRemove(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="actions">
          {picked && view ? (
            <>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void run(async () => logos.upload(producer, await renderCrop(picked.src, view)), "Logo saved.")}
              >
                {busy ? "Saving…" : "Save logo"}
              </button>
              <button disabled={busy} onClick={() => input.current?.click()}>Choose another</button>
            </>
          ) : (
            <>
              <button className="primary" onClick={() => input.current?.click()}>
                {current ? "Choose a new picture…" : "Choose picture…"}
              </button>
              {current && <button onClick={() => void adjust()}>Adjust crop</button>}
            </>
          )}
          {(!current || current.shared) && !picked && logos.files.length > 0 && (
            <NamePicker
              label="Use a logo you have…"
              near={producer}
              list={logos.files}
              nameOf={pictureName}
              idOf={fileId}
              disabled={busy}
              onPick={(f) => void run(() => logos.reuse(f, producer), `Logo now used for ${producer}.`)}
            />
          )}
          {current && !current.shared && !picked && (
            <button className="link" onClick={() => setConfirmRemove(true)}>Remove logo</button>
          )}
        </div>
      )}
    </Modal>
  );
}
