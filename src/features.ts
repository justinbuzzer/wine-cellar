// Which extras are switched on (Settings › Your cellar › Features), for parts of the app outside
// the workbook's reach, like the tab bar. Inside it, read data.prefs.features.

import { useSyncExternalStore } from "react";
import { ALL_FEATURES, type Features } from "./prefs";

let current: Features = ALL_FEATURES;
const listeners = new Set<() => void>();

/** Called once the workbook's settings are known (from an effect, never while rendering). */
export function setFeatures(f: Features): void {
  if (JSON.stringify(f) === JSON.stringify(current)) return;
  current = f;
  for (const l of listeners) l();
}

export function useFeatures(): Features {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
