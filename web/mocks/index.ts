/**
 * SAMPLE DATA endpoints. These answer the same shapes as the Clew API, built
 * only from the fictional facts in ./world.ts.
 */
import type {
  DiffResponse,
  EntityProfile,
  EntityRef,
  Fact,
  IngestJob,
  PathItem,
  PathsResponse,
  SourceDoc,
  SourceRef,
  TimelineResponse,
  Workspace,
} from "@/lib/types";
import { ENTITIES, FACTS, SOURCES, entityById, sourceById } from "./world";

export { sampleAnswer, SAMPLE_QUESTIONS } from "./answers";

const ref = (id: string): EntityRef => {
  const e = entityById(id)!;
  return { id: e.id, name: e.name, type: e.type };
};

const srcRef = (s: SourceDoc): SourceRef => ({
  id: s.id,
  title: s.title,
  publisher: s.publisher,
  published_at: s.published_at,
  url: s.url,
});

const sourcesOf = (facts: Fact[]): SourceRef[] =>
  Array.from(new Set(facts.map((f) => f.source_id)))
    .map((id) => srcRef(sourceById(id)!))
    .sort((a, b) => a.published_at.localeCompare(b.published_at));

const entitiesOf = (facts: Fact[], extra: string[] = []): EntityRef[] =>
  Array.from(new Set([...facts.flatMap((f) => [f.from, f.to]), ...extra])).map(ref);

/** A fact's start: its stated valid_from, else when the corpus first knew it. */
export const factStart = (f: Fact) => f.valid_from ?? f.published_at;

export function workspaces(): Workspace[] {
  return [
    { id: "ws-corvane", name: "Corvane diligence" },
    { id: "ws-calder", name: "Calder Bay port review" },
  ];
}

export function searchEntities(q: string): EntityRef[] {
  const n = q.trim().toLowerCase();
  if (!n) return [];
  return ENTITIES.filter(
    (e) => e.name.toLowerCase().includes(n) || e.aliases.some((a) => a.toLowerCase().includes(n)),
  )
    .slice(0, 6)
    .map((e) => ref(e.id));
}

export function listEntities(): (EntityRef & { facts: number; summary: string })[] {
  return ENTITIES.map((e) => ({
    ...ref(e.id),
    summary: e.summary,
    facts: FACTS.filter((f) => f.from === e.id || f.to === e.id).length,
  }));
}

export function entityProfile(id: string): EntityProfile | null {
  const e = entityById(id);
  if (!e) return null;
  const facts = FACTS.filter((f) => f.from === id || f.to === id).sort((a, b) =>
    factStart(a).localeCompare(factStart(b)),
  );
  const neighbours = Array.from(new Set(facts.map((f) => (f.from === id ? f.to : f.from)))).map(ref);
  return {
    entity: { ...ref(id), aliases: e.aliases, summary: e.summary },
    facts,
    sources: sourcesOf(facts),
    neighbours,
  };
}

/** Facts touching any of `ids`, for neighbourhood expansion. */
export function neighbourhood(ids: string[]): { facts: Fact[]; entities: EntityRef[]; sources: SourceRef[] } {
  const facts = FACTS.filter((f) => ids.includes(f.from) || ids.includes(f.to));
  return { facts, entities: entitiesOf(facts, ids), sources: sourcesOf(facts) };
}

const asItem = (f: Fact): PathItem => ({
  from: f.from,
  rel: f.rel,
  to: f.to,
  source_id: f.source_id,
  quote: f.quote,
  published_at: f.published_at,
  phrase: f.phrase,
  fact_id: f.id,
});

/** All shortest undirected paths over active facts, each hop kept in its stored direction. */
export function shortestPaths(from: string, to: string, maxPaths = 5): PathsResponse {
  const active = FACTS.filter((f) => f.status === "active");
  const adj = new Map<string, { next: string; fact: Fact }[]>();
  for (const f of active) {
    adj.set(f.from, [...(adj.get(f.from) ?? []), { next: f.to, fact: f }]);
    adj.set(f.to, [...(adj.get(f.to) ?? []), { next: f.from, fact: f }]);
  }
  const dist = new Map<string, number>([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const n = queue.shift()!;
    for (const { next } of adj.get(n) ?? []) {
      if (!dist.has(next)) {
        dist.set(next, dist.get(n)! + 1);
        queue.push(next);
      }
    }
  }
  const paths: PathItem[][] = [];
  const walk = (node: string, acc: Fact[]) => {
    if (paths.length >= maxPaths) return;
    if (node === to) {
      paths.push(acc.map(asItem));
      return;
    }
    for (const { next, fact } of adj.get(node) ?? []) {
      if (dist.get(next) === dist.get(node)! + 1 && (dist.get(to) ?? Infinity) >= dist.get(next)!) {
        walk(next, [...acc, fact]);
      }
    }
  };
  if (dist.has(to) && from !== to) walk(from, []);
  const used = paths.flat();
  const usedFacts = FACTS.filter((f) => used.some((u) => u.source_id === f.source_id && u.rel === f.rel && u.from === f.from && u.to === f.to));
  return { from, to, paths, entities: entitiesOf(usedFacts, [from, to]), sources: sourcesOf(usedFacts) };
}

/** What changed between two dates (by when facts started and stopped holding). */
export function diff(since: string, until: string): DiffResponse {
  const inRange = (d?: string) => !!d && d > since && d <= until;
  const added = FACTS.filter((f) => inRange(factStart(f)));
  const retired = FACTS.filter((f) => f.status === "retired" && inRange(f.valid_to));
  // A revision is a retired fact whose replacement was added in the same window.
  const revised = retired
    .filter((f) => f.superseded_by)
    .map((f) => ({ before: f, after: FACTS.find((x) => x.id === f.superseded_by)! }))
    .filter((r) => inRange(factStart(r.after)));
  const revisedIds = new Set(revised.flatMap((r) => [r.before.id, r.after.id]));
  const out = {
    since,
    until,
    added: added.filter((f) => !revisedIds.has(f.id)),
    retired: retired.filter((f) => !revisedIds.has(f.id)),
    revised,
  };
  const all = [...out.added, ...out.retired, ...revised.flatMap((r) => [r.before, r.after])];
  return { ...out, entities: entitiesOf(all), sources: sourcesOf(all) };
}

export function timeline(): TimelineResponse {
  const events: TimelineResponse["events"] = [];
  for (const f of FACTS) {
    events.push({ date: factStart(f), fact_id: f.id, change: "added" });
    if (f.valid_to) events.push({ date: f.valid_to, fact_id: f.id, change: "retired" });
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  return { facts: FACTS, entities: entitiesOf(FACTS), sources: sourcesOf(FACTS), events };
}

export function listSources(): SourceDoc[] {
  return [...SOURCES].sort((a, b) => b.published_at.localeCompare(a.published_at));
}

export function getSource(id: string): SourceDoc | null {
  return sourceById(id) ?? null;
}

export function ingestJobs(): IngestJob[] {
  return [
    ...SOURCES.map<IngestJob>((s) => ({
      id: `job:${s.id}`,
      kind: "url",
      label: s.title,
      status: "done",
      facts_extracted: s.facts.length,
      entities_found: new Set(s.facts.flatMap((f) => [f.from, f.to])).size,
      started_at: s.published_at,
    })),
    {
      id: "job:rss-harbourline",
      kind: "rss",
      label: "harbourline.example/wire/feed.xml",
      status: "failed",
      error: "Feed returned 404 Not Found.",
      started_at: "2024-05-01",
    },
  ];
}
