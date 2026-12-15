import type { Fact } from "./types";

export const factStart = (f: Fact) => f.valid_from ?? f.published_at;

/**
 * How a fact stands on a date under the global date control.
 * as_of: did the relation hold in the world on that date?
 * known_at: had the corpus published it by that date (and not yet retired it)?
 */
export function standing(f: Fact, mode: "as_of" | "known_at", date: string | null): "holds" | "not_yet" | "ended" {
  if (!date) return f.status === "retired" ? "ended" : "holds";
  if (mode === "as_of") {
    if (factStart(f) > date) return "not_yet";
    if (f.valid_to && f.valid_to <= date) return "ended";
    return "holds";
  }
  if (f.published_at > date) return "not_yet";
  if (f.status === "retired" && f.valid_to && f.valid_to <= date) return "ended";
  return "holds";
}
