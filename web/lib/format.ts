import type { EntityRef, EntityType } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2024-01-18" → "18 Jan 2024". Dates stay in mono where they are data. */
export function fmtDate(iso?: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m) return iso;
  return d ? `${d} ${MONTHS[m - 1]} ${y}` : `${MONTHS[m - 1]} ${y}`;
}

export const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);
export const fmtUsd = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
export const fmtInt = (n: number) => n.toLocaleString("en-GB");

/** SelfGraph ids are "type:slug"; derive the type when the API gave no entity record. */
export function typeFromId(id: string): EntityType {
  const t = id.split(":")[0];
  const known: EntityType[] = ["person", "organization", "fund", "event", "location", "product"];
  return (known as string[]).includes(t) ? (t as EntityType) : "organization";
}

export function nameFromId(id: string): string {
  const slug = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
  return slug
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function entityLookup(entities: EntityRef[] | undefined) {
  const map = new Map((entities ?? []).map((e) => [e.id, e]));
  return (id: string): EntityRef => map.get(id) ?? { id, name: nameFromId(id), type: typeFromId(id) };
}

export const TYPE_LABEL: Record<EntityType, string> = {
  person: "Person",
  organization: "Organization",
  fund: "Fund",
  event: "Event",
  location: "Location",
  product: "Product",
};

/** Circled citation numerals ①–⑳, then [21] onwards. */
export function citeMark(n: number): string {
  return n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `[${n}]`;
}

export const ROUTE_LABEL: Record<string, string> = {
  lookup: "lookup",
  multi_hop: "multi_hop",
  temporal: "temporal",
  comparison: "comparison",
  aggregate: "aggregate",
  unanswerable_check: "unanswerable_check",
};

export const isQuestion = (q: string) => {
  const s = q.trim();
  if (!s) return false;
  if (s.endsWith("?")) return true;
  if (/^(who|what|when|where|which|why|how|did|does|do|is|are|was|were|has|have|can|list|show|find|compare)\b/i.test(s)) return true;
  return s.split(/\s+/).length >= 5;
};
