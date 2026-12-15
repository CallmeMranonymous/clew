/**
 * Graph view model shared by every Cytoscape view. Built only from API data:
 * every relationship edge carries at least one sourced PathItem. The two
 * non-relationship edge kinds ("missing" and "ghost") are visibly marked as
 * such and are never presented as facts.
 */
import type { AskResponse, ContextEdge, EntityRef, EntityType, Fact, PathItem } from "./types";
import { entityLookup } from "./format";

export type EdgeKind =
  | "path" // proven answer path (thread)
  | "direct" // sourced direct connection (ink)
  | "secondary" // sourced, secondary (muted)
  | "retired" // superseded / ended fact (dashed)
  | "undated" // sourced but lacks the date the question needs (dashed)
  | "missing" // hop the planner needed but no source establishes (dotted, frayed)
  | "ghost" // UI link from a retired fact to the fact that replaced it
  | "added" // timeline: newly added in the window
  | "revised"; // timeline: replaced in the window

export type NodeRole = "path" | "context" | "missing" | "focus" | "dormant";

export interface GNode {
  id: string;
  name: string;
  type: EntityType;
  role: NodeRole;
}

export interface GEdge {
  id: string;
  from: string;
  to: string;
  rel: string;
  kind: EdgeKind;
  /** Sources for this edge, oldest first. Empty only for "missing" and "ghost". */
  evidence: PathItem[];
  /** Index along the answer path (for reveal order and citation markers). */
  order?: number;
  superseded_by?: string;
  retired_at?: string;
  fact_ids: string[];
  note?: string;
}

export interface GraphModel {
  nodes: GNode[];
  edges: GEdge[];
  /** Node ids in reading order, for the left-to-right sentence layout. */
  sentence?: string[];
  /** Column per node for the "ranked" layout (several paths, read left to right). */
  ranks?: Record<string, number>;
  layout: "sentence" | "ranked" | "dagre" | "fcose";
}

export const edgeKey = (from: string, rel: string, to: string) => `${from}|${rel}|${to}`;

const byDate = (a: PathItem, b: PathItem) => a.published_at.localeCompare(b.published_at);

/** Group items with the same (from, rel, to) into one edge with several sources. */
function group(items: PathItem[]): Map<string, PathItem[]> {
  const m = new Map<string, PathItem[]>();
  for (const it of items) {
    const k = edgeKey(it.from, it.rel, it.to);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  for (const v of m.values()) v.sort(byDate);
  return m;
}

/** Orders path hops into a chain of node ids if they form one (directions may vary). */
function chain(path: PathItem[]): string[] | null {
  if (!path.length) return null;
  const seq: string[] = [];
  const hops = [...path];
  const first = hops[0];
  // Start from the endpoint of the first hop that is not shared with the second.
  if (hops.length > 1) {
    const second = hops[1];
    const shared = [second.from, second.to];
    seq.push(shared.includes(first.from) ? first.to : first.from);
  } else {
    seq.push(first.from);
  }
  for (const h of hops) {
    const last = seq[seq.length - 1];
    if (h.from === last) seq.push(h.to);
    else if (h.to === last) seq.push(h.from);
    else return null;
  }
  return new Set(seq).size === seq.length ? seq : null;
}

export function modelFromAnswer(res: AskResponse): GraphModel {
  const ent = entityLookup(res.entities);
  const nodes = new Map<string, GNode>();
  const add = (id: string, role: NodeRole) => {
    const prev = nodes.get(id);
    const rank: Record<NodeRole, number> = { focus: 3, path: 2, missing: 1, context: 0, dormant: -1 };
    if (!prev || rank[role] > rank[prev.role]) {
      const e = ent(id);
      nodes.set(id, { id, name: e.name, type: e.type, role });
    }
  };
  const edges: GEdge[] = [];

  const pathGroups = group(res.path);
  let order = 0;
  for (const [k, items] of pathGroups) {
    const { from, rel, to } = items[0];
    add(from, "path");
    add(to, "path");
    edges.push({
      id: `p:${k}`,
      from,
      to,
      rel,
      kind: "path",
      evidence: items,
      order: order++,
      fact_ids: items.map((i) => i.fact_id).filter(Boolean) as string[],
    });
  }

  for (const m of res.missing ?? []) {
    if (!m.from || !m.to) continue;
    add(m.from, nodes.has(m.from) ? nodes.get(m.from)!.role : "focus");
    add(m.to, "missing");
    edges.push({ id: `m:${edgeKey(m.from, m.rel, m.to)}`, from: m.from, to: m.to, rel: m.rel, kind: "missing", evidence: [], fact_ids: [], note: m.reason });
  }

  const ctxGroups = new Map<string, ContextEdge[]>();
  for (const c of res.context ?? []) {
    const k = `${c.kind}:${edgeKey(c.from, c.rel, c.to)}`;
    ctxGroups.set(k, [...(ctxGroups.get(k) ?? []), c]);
  }
  for (const [k, items] of ctxGroups) {
    const c = items[0];
    // An undated edge that also appears as a missing hop replaces the missing marker.
    const missingIdx = edges.findIndex((e) => e.kind === "missing" && e.from === c.from && e.to === c.to && e.rel === c.rel);
    if (missingIdx >= 0 && c.kind === "undated") {
      edges[missingIdx] = { ...edges[missingIdx], kind: "undated", evidence: [...items].sort(byDate), fact_ids: items.map((i) => i.id), id: `c:${k}` };
      continue;
    }
    add(c.from, "context");
    add(c.to, "context");
    edges.push({
      id: `c:${k}`,
      from: c.from,
      to: c.to,
      rel: c.rel,
      kind: c.kind,
      evidence: [...items].sort(byDate),
      superseded_by: c.superseded_by,
      retired_at: c.retired_at,
      fact_ids: items.map((i) => i.id),
    });
  }

  // Ghost links: retired fact → the fact that replaced it.
  for (const e of edges.filter((x) => x.kind === "retired" && x.superseded_by)) {
    const replacement = edges.find((x) => x.fact_ids.includes(e.superseded_by!));
    if (replacement) {
      edges.push({
        id: `g:${e.id}`,
        from: e.from,
        to: replacement.from === e.to ? replacement.to : replacement.from,
        rel: "replaced by",
        kind: "ghost",
        evidence: [],
        fact_ids: [],
      });
    }
  }

  const seq = chain(res.path) ?? (res.path.length === 0 && res.missing?.[0]?.from ? [res.missing[0].from, res.missing[0].to].filter(Boolean) : null);
  return { nodes: [...nodes.values()], edges, sentence: seq ?? undefined, layout: seq ? "sentence" : "dagre" };
}

/** Facts → model, for entity neighbourhoods and the timeline. */
export function modelFromFacts(
  facts: Fact[],
  entities: EntityRef[],
  opts: { focus?: string[]; kindOf?: (f: Fact) => EdgeKind; layout?: GraphModel["layout"]; allNodes?: EntityRef[]; roleOf?: (id: string) => NodeRole } = {},
): GraphModel {
  const ent = entityLookup(entities);
  const nodes = new Map<string, GNode>();
  for (const f of facts) {
    for (const id of [f.from, f.to]) {
      if (!nodes.has(id)) {
        const e = ent(id);
        nodes.set(id, { id, name: e.name, type: e.type, role: opts.focus?.includes(id) ? "focus" : "context" });
      }
    }
  }
  for (const e of opts.allNodes ?? []) {
    if (!nodes.has(e.id)) nodes.set(e.id, { id: e.id, name: e.name, type: e.type, role: "dormant" });
  }
  if (opts.roleOf) for (const n of nodes.values()) n.role = opts.roleOf(n.id);
  for (const id of opts.focus ?? []) {
    if (!nodes.has(id)) {
      const e = ent(id);
      nodes.set(id, { id, name: e.name, type: e.type, role: "focus" });
    }
  }
  const edges: GEdge[] = facts.map((f): GEdge => ({
    id: `f:${f.id}`,
    from: f.from,
    to: f.to,
    rel: f.rel,
    kind: opts.kindOf?.(f) ?? (f.status === "retired" ? "retired" : opts.focus?.some((x) => x === f.from || x === f.to) ? "direct" : "secondary"),
    evidence: [{ from: f.from, rel: f.rel, to: f.to, source_id: f.source_id, quote: f.quote, published_at: f.published_at, phrase: f.phrase, fact_id: f.id }],
    superseded_by: f.superseded_by,
    retired_at: f.valid_to,
    fact_ids: [f.id],
  }));
  // Ghost links from retired facts to their replacements, when both are shown.
  for (const e of edges.filter((x) => x.kind === "retired" && x.superseded_by)) {
    const r = edges.find((x) => x.fact_ids.includes(e.superseded_by!));
    if (r && r.from !== e.from) edges.push({ id: `g:${e.id}`, from: e.from, to: r.from, rel: "replaced by", kind: "ghost", evidence: [], fact_ids: [] });
  }
  return { nodes: [...nodes.values()], edges, layout: opts.layout ?? "fcose" };
}

/** Paths → model, laid out as a sentence when there is one path. */
export function modelFromPaths(paths: PathItem[][], entities: EntityRef[], from: string): GraphModel {
  const flat = paths.flat();
  const res: AskResponse = {
    answer: "",
    status: "answered",
    path: paths.length === 1 ? flat : [],
    context: paths.length === 1 ? [] : flat.map((p, i) => ({ ...p, id: `alt${i}`, kind: "direct" as const })),
    sources: [],
    route: "multi_hop",
    tiers: {},
    cost_usd: null,
    latency_ms: null,
    tokens: null,
    entities,
  };
  const m = modelFromAnswer(res);
  if (paths.length > 1) {
    // Several shortest paths: every hop is proven, so all are thread edges.
    m.edges = m.edges.map((e) => ({ ...e, kind: "path" }));
    m.nodes = m.nodes.map((n) => ({ ...n, role: "path" }));
    const ranks: Record<string, number> = { [from]: 0 };
    for (const p of paths) {
      let cur = from;
      p.forEach((h, i) => {
        cur = h.from === cur ? h.to : h.from;
        ranks[cur] = Math.max(ranks[cur] ?? 0, i + 1);
      });
    }
    m.ranks = ranks;
    m.layout = "ranked";
  }
  return m;
}
