// Tastings for the screens: every tasting with its bottles, notes and drafts, and
// the one way to write a change to one (see saveOccasion).

import { useCallback, useMemo } from "react";
import { occasionsOf, type Occasion } from "./reservemodel";
import { saveOccasion, type OccasionChange, type OccasionResult } from "./reserves";
import { useWorkbook } from "./store";

/** Every tasting, planned and past, with its bottles, notes and drafts. */
export function useOccasions(): Occasion[] {
  const { data } = useWorkbook();
  const { events, reserved, tastings, drafts } = data;
  return useMemo(() => occasionsOf({ events, reserved, tastings, drafts }), [events, reserved, tastings, drafts]);
}

/** Writes a change to a tasting (see saveOccasion) and puts the result on screen. */
export function useSaveOccasion(): (c: OccasionChange) => Promise<OccasionResult> {
  const { data, putEvents, putReserves, putTasting, putDraft } = useWorkbook();
  const itemId = data.file.id;
  return useCallback(
    async (c: OccasionChange) => {
      const r = await saveOccasion(itemId, c);
      putEvents(r.events);
      putReserves(r.rows);
      r.notes.forEach(putTasting);
      r.drafts.forEach(putDraft);
      return r;
    },
    [itemId, putEvents, putReserves, putTasting, putDraft],
  );
}

/** Tasted blind: any of its notes or drafts. */
export const isBlindTasting = (t: Occasion) => t.notes.some((n) => n.blind) || t.drafts.some((d) => d.note.blind);
