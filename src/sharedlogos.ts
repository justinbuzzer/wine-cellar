// The shared logo library: producer logos that everyone using the app can see,
// kept by the label reader Worker (worker/src/index.ts). Your own OneDrive logos
// always win for you; the library fills in producers you have no logo for. The
// first person to add a producer's logo keeps it; only they can replace it.

import { getToken } from "./auth";
import { config } from "./config";

/** The test copy has its own library, so trying things out never reaches friends. */
const SET = import.meta.env.DEV ? "test" : "live";

export interface SharedEntry {
  key: string;
  /** Changes whenever the picture does. */
  v: string;
  /** You added it, so you can replace or remove it. */
  mine: boolean;
}

export const sharedLibraryOn = (): boolean => !!config.labelReaderUrl;

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getToken();
  const sep = path.includes("?") ? "&" : "?";
  return fetch(`${config.labelReaderUrl}${path}${sep}set=${SET}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
  });
}

/** Every producer in the library, or null when it can't be reached or this account isn't on the list. */
export async function listShared(): Promise<SharedEntry[] | null> {
  if (!sharedLibraryOn() || navigator.onLine === false) return null;
  try {
    const res = await call("/logos");
    if (!res.ok) return null;
    return ((await res.json()) as { logos: SharedEntry[] }).logos;
  } catch {
    return null;
  }
}

/** The pictures for some producers (up to 40 at a time). */
export async function fetchShared(keys: string[]): Promise<{ key: string; v: string; blob: Blob }[]> {
  const res = await call("/logos/get", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keys }),
  });
  if (!res.ok) throw new Error(`Shared logos: ${res.status}`);
  const body = (await res.json()) as { logos: { key: string; v: string; type: string; data: string }[] };
  return body.logos.map((l) => {
    const bin = atob(l.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { key: l.key, v: l.v, blob: new Blob([bytes], { type: l.type }) };
  });
}

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif" };
const MAX_BYTES = 1_000_000;

/**
 * Adds your logo for a producer to the library. "taken" when someone else added
 * theirs first; "skipped" when the picture can't be shared (too large, or a kind
 * the library doesn't keep).
 */
export async function shareLogo(key: string, blob: Blob, fileName = ""): Promise<"ok" | "taken" | "skipped" | "failed"> {
  if (!sharedLibraryOn() || !key) return "skipped";
  const type = TYPES[fileName.split(".").pop()?.toLowerCase() ?? ""] ?? (Object.values(TYPES).includes(blob.type) ? blob.type : "");
  if (!type || blob.size === 0 || blob.size > MAX_BYTES) return "skipped";
  try {
    const res = await call(`/logos/item?key=${encodeURIComponent(key)}`, { method: "PUT", headers: { "Content-Type": type }, body: blob });
    if (res.status === 409) return "taken";
    return res.ok ? "ok" : "failed";
  } catch {
    return "failed";
  }
}

/** Takes your logo for a producer out of the library (only if you added it). */
export async function unshareLogo(key: string): Promise<void> {
  if (!sharedLibraryOn() || !key) return;
  try {
    await call(`/logos/item?key=${encodeURIComponent(key)}`, { method: "DELETE" });
  } catch {
    // Offline: it stays in the library.
  }
}
