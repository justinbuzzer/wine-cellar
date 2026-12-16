// New versions of the published app. The service worker (sw/sw.js) saves a new
// version in the background and takes over the open app; this notices that so the
// app can offer to reload into it, and asks for a new version whenever the app
// comes back to the front (one on a phone's home screen can stay open for days
// without ever starting again).

declare const __BUILD__: string;

/** "2026-12-16 · ec23d05": when this version was built, and from which commit. */
export const BUILD: string = typeof __BUILD__ === "string" ? __BUILD__ : "development";

let ready = false;
const listeners = new Set<() => void>();

/** A new version has taken over: reloading opens it. */
export const updateReady = (): boolean => ready;

export function onUpdateReady(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function watchForUpdates(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  // The first install isn't a new version; a later change of worker is.
  let controlled = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    if (controlled && !ready) {
      ready = true;
      listeners.forEach((l) => l());
    }
    controlled = true;
  });
  let checked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || Date.now() - checked < 60_000) return;
    checked = Date.now();
    void sw
      .getRegistration()
      .then((r) => r?.update())
      .catch(() => {
        // Offline: next time.
      });
  });
}
