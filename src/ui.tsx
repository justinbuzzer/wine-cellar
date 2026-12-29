import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { savedScroll } from "./router";
import type { Space } from "./space";

// ---- Toasts (with optional Undo) --------------------------------------------

interface ToastSpec {
  text: string;
  error?: boolean;
  action?: { label: string; run: () => Promise<void> | void };
  /** A second button, e.g. "Remove L4" beside "Undo". */
  extra?: { label: string; run: () => Promise<void> | void };
}

const ToastContext = createContext<(t: ToastSpec) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastSpec & { id: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const show = useCallback((t: ToastSpec) => {
    window.clearTimeout(timer.current);
    setToast({ ...t, id: Date.now() });
    timer.current = window.setTimeout(() => setToast(null), t.error ? 10000 : 8000);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Lets other floating controls (the back-to-top button) move out of the way.
  useEffect(() => {
    document.body.classList.toggle("has-toast", !!toast);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast ${toast.error ? "toast-error" : ""}`} role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.action && (
            <button
              className="toast-action"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await toast.action!.run();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "…" : toast.action.label}
            </button>
          )}
          {toast.extra && (
            <button
              className="toast-action"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await toast.extra!.run();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {toast.extra.label}
            </button>
          )}
          <button className="toast-close" aria-label="Dismiss" onClick={() => setToast(null)}>×</button>
        </div>
      )}
    </ToastContext.Provider>
  );
}

// ---- Modal dialog -------------------------------------------------------------

/** `top`: held at the top of the screen, so controls don't move as the dialog grows. */
export function Modal({ title, onClose, children, top = false }: { title: string; onClose: () => void; children: ReactNode; top?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={`modal-backdrop${top ? " top" : ""}`} onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="link" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** − n + control for bottle counts. */
/**
 * An edit page's title with Save (✓) and Cancel (✕) at its right, kept at the top of the
 * screen while you scroll. Goes inside the <form>: ✓ submits it.
 */
export function EditBar({ title, cancelHref, busy }: { title: ReactNode; cancelHref: string; busy?: boolean }) {
  return (
    <div className="edit-bar">
      <h2>{title}</h2>
      <span className="edit-bar-acts">
        <a className="edit-round" href={cancelHref} aria-label="Cancel" title="Cancel">✕</a>
        <button type="submit" className="edit-round primary" disabled={busy} aria-label="Save changes" title="Save changes">
          {busy ? "…" : "✓"}
        </button>
      </span>
    </div>
  );
}

export function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper">
      <button type="button" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label="Fewer">−</button>
      <span>{value}</span>
      <button type="button" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label="More">+</button>
    </div>
  );
}

/** Single-choice buttons; tapping the selected one clears it. */
export function ChipGroup({
  options,
  value,
  onChange,
  label,
  display,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  label: string;
  /** What the chip shows, if not the value itself (e.g. "M+" for "Medium (+)"). */
  display?: (v: string) => string;
}) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          className={value === o ? "chip-btn on" : "chip-btn"}
          onClick={() => onChange(value === o ? "" : o)}
          title={display && display(o) !== o ? o : undefined}
        >
          {display ? display(o) : o}
        </button>
      ))}
    </div>
  );
}

/** Multi-value tags with type-ahead suggestions. */
export function TagInput({
  tags,
  onChange,
  suggestions,
  placeholder,
  label,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  suggestions: (query: string, exclude: string[]) => string[];
  placeholder?: string;
  label: string;
}) {
  const [q, setQ] = useState("");
  // Track the latest tags so quick successive taps never drop one.
  const latest = useRef(tags);
  latest.current = tags;
  const add = (t: string) => {
    const v = t.trim().replace(/,$/, "").trim();
    const current = latest.current;
    if (!v || current.some((x) => x.toLowerCase() === v.toLowerCase())) return setQ("");
    latest.current = [...current, v];
    onChange(latest.current);
    setQ("");
  };
  const list = suggestions(q, tags);
  return (
    <div className="tag-input">
      {tags.length > 0 && (
        <div className="tags">
          {tags.map((t) => (
            <span key={t} className="tag">
              {t}
              <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>×</button>
            </span>
          ))}
        </div>
      )}
      <input
        value={q}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="none"
        onChange={(e) => {
          const v = e.target.value;
          if (v.endsWith(",")) add(v);
          else setQ(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(q);
          } else if (e.key === "Backspace" && !q && tags.length) {
            onChange(tags.slice(0, -1));
          }
        }}
      />
      {list.length > 0 && (
        <div className="suggestions">
          {list.map((s) => (
            <button key={s} type="button" className="suggestion" onClick={() => add(s)}>+ {s}</button>
          ))}
          {q.trim() && !list.some((s) => s.toLowerCase() === q.trim().toLowerCase()) && (
            <button type="button" className="suggestion new" onClick={() => add(q)}>+ “{q.trim()}”</button>
          )}
        </div>
      )}
      {list.length === 0 && q.trim() && (
        <div className="suggestions">
          <button type="button" className="suggestion new" onClick={() => add(q)}>+ “{q.trim()}”</button>
        </div>
      )}
    </div>
  );
}

/** "White · Burgundy · France": the parts that are there, each said once ("Burgundy · Burgundy" reads as "Burgundy"). */
export function metaLine(parts: (string | null | undefined)[]): string {
  const seen = new Set<string>();
  return parts
    .filter((p): p is string => {
      const k = (p ?? "").trim().toLocaleLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .join(" · ");
}

/** A wine type as shown: "Rosé" (the workbook's lists spell it "Rose"). */
export const typeName = (t: string | null | undefined): string | null => (t && t.trim().toLowerCase() === "rose" ? "Rosé" : t ?? null);

/** The fold arrow used everywhere: a thin chevron, pointing up when open. */
export const Chev = ({ up }: { up?: boolean }) => <span className={up ? "fold-chev up" : "fold-chev"} aria-hidden="true" />;

/**
 * A filter as a chip that opens the phone's own list: its name while it isn't in use,
 * what it's set to (in gold) when it is. Wraps one <select>. With no label it always
 * shows what's chosen (Sort, Status).
 */
export function FilterChip({ label, on = false, children }: { label?: string; on?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLLabelElement>(null);
  const [text, setText] = useState("");
  useLayoutEffect(() => {
    setText(ref.current?.querySelector("select")?.selectedOptions[0]?.text ?? "");
  });
  return (
    <label ref={ref} className={on ? "fchip on" : "fchip"}>
      <span className="fchip-text">{label && !on ? label : text}</span>
      <Chev />
      {children}
    </label>
  );
}

// Whether each page's filter panel is open, kept while you move around the app.
const panelOpen: Record<string, boolean> = {};

/**
 * The one-row header shared by Cellar and Notes: search, an arrow that opens the
 * filters (with a count of filters in use), a short summary and the buttons.
 */
export function FilterHeader({
  id, q, onQ, placeholder, active, summary, tool, actions, onClear, watch, children,
}: {
  id: string;
  /** Changes whenever the search, filters or sort change. */
  watch: string;
  q: string;
  onQ: (q: string) => void;
  placeholder: string;
  /** How many filters are in use (search and sort aren't counted). */
  active: number;
  summary: ReactNode;
  /** A small button beside the filters' own, kept on phones too. */
  tool?: ReactNode;
  actions: ReactNode;
  /** Shown as "Clear" after the filter chips when something is set. */
  onClear?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(panelOpen[id] ?? false);
  const toggle = () => setOpen((o) => (panelOpen[id] = !o));
  // A hairline under the header once the list is scrolling beneath it.
  const ref = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const el = ref.current;
      setStuck(!!el && window.scrollY > 0 && el.getBoundingClientRect().top <= 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  // When the search, filters or sort change while you're down the list, go back to the first result.
  const anchor = useRef<HTMLDivElement>(null);
  const last = useRef(watch);
  useEffect(() => {
    if (last.current === watch) return;
    last.current = watch;
    const a = anchor.current;
    if (!a) return;
    const top = a.getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > top) window.scrollTo({ top });
  }, [watch]);
  return (
    <>
    <div ref={anchor} aria-hidden="true" />
    <div ref={ref} className={stuck ? "fhead stuck" : "fhead"}>
      <div className="fhead-row">
        <input className="search" type="search" placeholder={placeholder} value={q} onChange={(e) => onQ(e.target.value)} />
        <button
          type="button"
          className={open ? "fhead-toggle open" : "fhead-toggle"}
          onClick={toggle}
          aria-expanded={open}
          aria-label={open ? "Hide filters" : "Show filters"}
          title={open ? "Hide filters" : "Show filters"}
        >
          <Chev up={open} />
          {active > 0 && <span className="fhead-count">{active}</span>}
        </button>
        {tool}
        <div className="fhead-sum">{summary}</div>
        <div className="fhead-actions">{actions}</div>
      </div>
      {open && (
        <div className="fhead-panel">
          <div className="filters">
            {children}
            {onClear && active > 0 && <button type="button" className="fchip fchip-clear" onClick={onClear}>Clear</button>}
          </div>
        </div>
      )}
    </div>
    </>
  );
}

/** Floating ↑ button that appears once you've scrolled about 1.5 screens down. */
export function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > window.innerHeight * 1.5);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <button
      type="button"
      className={show ? "to-top show" : "to-top"}
      aria-label="Back to top"
      tabIndex={show ? 0 : -1}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
    >
      ↑
    </button>
  );
}

/**
 * After a list page renders, scroll back to where you left it and briefly
 * highlight the item you opened. If that item is no longer listed, the saved
 * position still lands you close to where you were.
 */
export function restoreListPosition(page: string, selector: string | null): void {
  const y = savedScroll(page);
  if (y === undefined) return;
  window.scrollTo(0, y);
  if (!selector) return;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight) el.scrollIntoView({ block: "center" });
  el.classList.remove("flash");
  void el.offsetWidth; // restart the animation if it's already applied
  el.classList.add("flash");
  window.setTimeout(() => el.classList.remove("flash"), 1800);
}

// ---- Install as an app ----------------------------------------------------------
// Chrome and Edge offer installation via a "beforeinstallprompt" event, which can
// fire before React starts, so it's caught as soon as this module loads. They stay
// quiet once the app is installed; iPhone/iPad never offer it (Share → Add to Home
// Screen there). The Install row says which applies on this device.

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
let installPrompt: InstallPromptEvent | null = null;
let installedNow = false;
const installListeners = new Set<() => void>();
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e as InstallPromptEvent;
  installListeners.forEach((l) => l());
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installedNow = true;
  installListeners.forEach((l) => l());
});

/** Running as the installed app (home screen or app window), not in a browser tab. */
const inInstalledApp = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const onIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const INSTALL_TEXT = {
  app: "Installed: you're using it",
  installed: "Installed",
  ios: "Share, then Add to Home Screen",
  other: "Installed, or install from the browser's menu",
} as const;

/** "App on this device": an Install button when the browser offers one, otherwise what applies here. */
export function InstallRow() {
  const [offer, setOffer] = useState(!!installPrompt);
  const [installed, setInstalled] = useState(installedNow);
  useEffect(() => {
    const l = () => {
      setOffer(!!installPrompt);
      setInstalled(installedNow);
    };
    installListeners.add(l);
    // Chrome can tell whether this app is installed (manifest "related_applications").
    const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> };
    nav.getInstalledRelatedApps?.().then((apps) => apps.length > 0 && setInstalled(true)).catch(() => {});
    return () => {
      installListeners.delete(l);
    };
  }, []);
  const state = inInstalledApp() ? "app" : offer ? "offer" : installed ? "installed" : onIos() ? "ios" : "other";
  return (
    <div className="set-row">
      <span>App on this device</span>
      {state === "offer" ? (
        <button
          className="link"
          onClick={async () => {
            const p = installPrompt;
            if (!p) return;
            await p.prompt();
            const { outcome } = await p.userChoice;
            installPrompt = null;
            setOffer(false);
            if (outcome === "accepted") setInstalled(true);
          }}
        >
          Install app
        </button>
      ) : (
        <span className="muted small">{INSTALL_TEXT[state]}</span>
      )}
    </div>
  );
}

/** A thin bar along the bottom of a box: how full it is. Nothing when it has no size. */
export function FillBar({ sp }: { sp: Space }) {
  if (sp.size === null) return null;
  return (
    <i className="spot-fill" aria-hidden="true">
      <b style={{ width: `${Math.round(sp.fill * 100)}%` }} />
    </i>
  );
}

export function TypeDot({ type }: { type: string | null }) {
  const cls = (type ?? "other").toLowerCase().replace(/[^a-z]/g, "");
  return <span className={`dot t-${cls}`} title={type ?? ""} aria-hidden />;
}

export function bottles(n: number): string {
  return `${n} bottle${n === 1 ? "" : "s"}`;
}

// ---- Press and hold ----------------------------------------------------------

const HOLD_MS = 500;
/** Finger or mouse may wander this far (px) and still count as holding still. */
const HOLD_SLOP = 10;

/**
 * Press and hold: calls `onHold` after HOLD_MS without moving, and swallows the
 * click that follows so the row doesn't also open. Scrolling cancels it.
 */
export function useLongPress() {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  return {
    /**
     * The click ending a long press can land on whatever replaced the row
     * (e.g. its tick box); call this from that element's click to ignore it.
     */
    swallow: (e: MouseEvent<HTMLElement>) => {
      if (!fired.current) return;
      fired.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    bind: (onHold: () => void) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = window.setTimeout(() => {
          fired.current = true;
          timer.current = null;
          navigator.vibrate?.(15);
          onHold();
        }, HOLD_MS);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > HOLD_SLOP) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      // A long press on a phone would otherwise open the link menu.
      onContextMenu: (e: MouseEvent<HTMLElement>) => e.preventDefault(),
      onClick: (e: MouseEvent<HTMLElement>) => {
        if (fired.current) {
          e.preventDefault();
          fired.current = false;
        }
      },
    }),
  };
}


// ---- Folding cards (Settings, Overview) ----------------------------------------

/**
 * A card that starts closed, showing its title and a one-line summary; tap it to open.
 * Settings keeps `open` forced while a card has unsaved changes.
 */
export function Fold({ id, title, summary, open, onToggle, className, children }: {
  id?: string;
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`card set-fold${open ? " open" : ""}${className ? ` ${className}` : ""}`}>
      <button type="button" className="set-fold-head" aria-expanded={open} onClick={onToggle}>
        <span className="set-fold-text">
          <strong>{title}</strong>
          {!open && summary && <span className="muted small">{summary}</span>}
        </span>
        <span className="set-fold-chev" aria-hidden="true" />
      </button>
      {open && <div className="set-fold-body">{children}</div>}
    </section>
  );
}

/** Inside this, cards start open (a Settings section page, which has only a few). */
export const FoldsStartOpen = createContext(false);

/** A card's open state, closed to start with (open inside FoldsStartOpen). */
export function useFold(start?: boolean): [boolean, () => void] {
  const startOpen = useContext(FoldsStartOpen);
  const [open, setOpen] = useState(start ?? startOpen);
  return [open, () => setOpen((o) => !o)];
}

/** A Fold that keeps its own open state. */
export function FoldCard(props: { title: string; summary?: ReactNode; className?: string; children: ReactNode }) {
  const [open, toggle] = useFold();
  return <Fold {...props} open={open} onToggle={toggle} />;
}

// ---- Wine colours, score badges, little moments ---------------------------------

const TYPE_HEX: Record<string, string> = {
  red: "#8b1e3f", white: "#e4cf7a", sparkling: "#4f9a5a", rose: "#f19bb0", orange: "#e8913a", sweet: "#c98b1c", fortified: "#6b3a1e",
};
export const typeKey = (type: string | null | undefined) => (type ?? "").toLowerCase().replace(/[^a-z]/g, "");
/** A wine type's colour (the same as its dot), or null for none. */
export const typeColour = (type: string | null | undefined): string | null => TYPE_HEX[typeKey(type)] ?? null;
/** Pale wine colours (white, rosé) take dark text. */
export const lightType = (type: string | null | undefined) => typeKey(type) === "white" || typeKey(type) === "rose";

/** A score as a round badge: gold from 95. */
export function ScoreBadge({ score, size = "md", label }: { score: number | null; size?: "sm" | "md" | "lg"; label?: string }) {
  return (
    <span className={`score-badge ${size}${score === null ? " none" : score >= 95 ? " top" : ""}`} aria-label={label}>
      {score ?? "–"}
    </span>
  );
}

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A moment after a save: a glass that fills (bottles opened) or a tick that pops (wines arrived). Off with reduced motion. */
export function celebrate(kind: "pour" | "arrive"): void {
  if (reduceMotion()) return;
  const el = document.createElement("div");
  el.className = `delight delight-${kind}`;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML =
    kind === "pour"
      ? '<i></i><svg viewBox="0 0 46 64"><path d="M8 4h30l-2 18a13 13 0 0 1-26 0z"/><path d="M23 35v22M13 60h20"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>';
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 1600);
}
