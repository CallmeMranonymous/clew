/**
 * SAMPLE DATA. Answers to the sample questions, assembled only from the
 * fictional facts in ./world.ts, so every hop carries a real source_id and quote.
 * Receipt numbers (latency, cost, tokens) are illustrative sample values.
 */
import type { AskResponse, Citation, ContextEdge, EntityRef, Fact, PathItem, SourceRef } from "@/lib/types";
import { ENTITIES, factById, sourceById } from "./world";

function fact(id: string): Fact {
  const f = factById(id);
  if (!f) throw new Error(`unknown fact ${id}`);
  return f;
}

function hop(id: string): PathItem {
  const f = fact(id);
  return { from: f.from, rel: f.rel, to: f.to, source_id: f.source_id, quote: f.quote, published_at: f.published_at, phrase: f.phrase, fact_id: f.id };
}

/** An exact span of a fictional source body, the way the API cites passages. Throws if the text is not in the body. */
function passage(id: number, sourceId: string, text: string): Citation {
  const s = sourceById(sourceId);
  const start = s ? s.body.indexOf(text) : -1;
  if (!s || start < 0) throw new Error(`passage not in source: ${sourceId}`);
  return { id, source_id: s.id, quote: text, published_at: s.published_at, start, end: start + text.length };
}

function ctx(id: string, kind: ContextEdge["kind"]): ContextEdge {
  const f = fact(id);
  return { ...hop(id), id, kind, superseded_by: f.superseded_by, retired_at: f.valid_to };
}

function sourcesFor(items: { source_id: string }[]): SourceRef[] {
  const ids = Array.from(new Set(items.map((i) => i.source_id)));
  return ids.map((id) => {
    const s = sourceById(id)!;
    return { id: s.id, title: s.title, publisher: s.publisher, published_at: s.published_at, url: s.url };
  });
}

function entitiesFor(ids: string[]): EntityRef[] {
  return Array.from(new Set(ids)).map((id) => {
    const e = ENTITIES.find((x) => x.id === id)!;
    return { id: e.id, name: e.name, type: e.type };
  });
}

function build(r: Omit<AskResponse, "sources" | "entities"> & { extraEntities?: string[] }): AskResponse {
  const { extraEntities = [], ...rest } = r;
  const all = [...rest.path, ...(rest.context ?? [])];
  const ids = [...all.flatMap((e) => [e.from, e.to]), ...(rest.missing ?? []).flatMap((m) => [m.from, m.to]), ...extraEntities];
  // Like the API: when there are claims, the answer is exactly the claims joined.
  if (rest.claims?.length) rest.answer = rest.claims.map((c) => c.text).join(" ");
  return { ...rest, sources: sourcesFor([...all, ...(rest.citations ?? [])]), entities: entitiesFor(ids) };
}

export const SAMPLE_QUESTIONS = [
  "How is Mira Kesselring connected to Brightwater Maritime?",
  "Which funds invested in Corvane Holdings before 2023?",
  "Who ran Corvane Holdings in March 2023?",
  "Did Ines Varga sit on Halvard Logistics' board when Corvane acquired it?",
];

const ANSWERS: Record<string, AskResponse> = {
  [SAMPLE_QUESTIONS[0]]: build({
    question: SAMPLE_QUESTIONS[0],
    answer:
      "Mira Kesselring is chief executive of Corvane Holdings, which acquired Halvard Logistics in January 2024. Halvard holds a controlling stake in Brightwater Maritime, which operates four container vessels.",
    status: "answered",
    route: "multi_hop",
    claims: [
      { text: "Mira Kesselring is chief executive of Corvane Holdings.", fact_ids: ["f:mira-ceo-corvane"], citations: [] },
      { text: "Corvane Holdings acquired Halvard Logistics in January 2024.", fact_ids: ["f:corvane-acquired-halvard"], citations: [] },
      { text: "Halvard Logistics holds a controlling stake in Brightwater Maritime.", fact_ids: ["f:halvard-owns-brightwater"], citations: [] },
      { text: "Brightwater Maritime operates four container vessels.", fact_ids: [], citations: [0] },
    ],
    citations: [
      passage(
        0,
        "src:hw-2022-09-30-halvard-brightwater",
        "Halvard Logistics has completed its purchase of a controlling stake in Brightwater Maritime. Brightwater operates four container vessels out of Calder Bay.",
      ),
    ],
    path: [hop("f:mira-ceo-corvane"), hop("f:corvane-acquired-halvard"), hop("f:halvard-owns-brightwater")],
    context: [
      ctx("f:tomas-ceo-corvane", "retired"),
      ctx("f:lumen-invested-corvane", "secondary"),
      ctx("f:petrel-partnered-halvard", "secondary"),
      ctx("f:brightwater-located-calder", "secondary"),
    ],
    verification: { passed: true, claims_verified: 4, claims_total: 4 },
    planner_steps: [
      { op: "resolve_entity", label: "resolve Mira Kesselring" },
      { op: "resolve_entity", label: "resolve Brightwater Maritime" },
      { op: "find_path", label: "find path, depth ≤ 4" },
      { op: "filter_date", label: "filter as_of today" },
      { op: "search_articles", label: "search passages: Brightwater fleet" },
      { op: "verify", label: "verify 4 claims" },
    ],
    tiers: { extraction: "llm", resolution: "llm", traversal: "bfs" },
    cost_usd: 0.0041,
    latency_ms: 2840,
    tokens: { in: 3120, out: 214 },
  }),

  [SAMPLE_QUESTIONS[1]]: build({
    question: SAMPLE_QUESTIONS[1],
    answer:
      "Lumen Ridge Capital led a funding round in Corvane Holdings in April 2021. Sable Point Partners is also described as a Corvane backer, but no source dates its investment, so it cannot be placed before 2023.",
    status: "partial",
    route: "aggregate",
    path: [hop("f:lumen-invested-corvane")],
    context: [ctx("f:sable-invested-corvane", "undated")],
    missing: [
      {
        from: "fund:sable-point-partners",
        rel: "INVESTED_IN",
        to: "organization:corvane-holdings",
        reason: "The relation is sourced, but no source gives the date of Sable Point Partners' investment.",
      },
    ],
    verification: { passed: true, claims_verified: 1, claims_total: 1 },
    planner_steps: [
      { op: "resolve_entity", label: "resolve Corvane Holdings" },
      { op: "follow_relation", label: "collect all INVESTED_IN → Corvane" },
      { op: "filter_date", label: "filter valid_from < 2023-01-01" },
      { op: "verify", label: "verify 1 claim, 1 undated" },
    ],
    tiers: { extraction: "llm", resolution: "llm", traversal: "cypher" },
    cost_usd: 0.0023,
    latency_ms: 1610,
    tokens: { in: 1840, out: 162 },
  }),

  [SAMPLE_QUESTIONS[2]]: build({
    question: SAMPLE_QUESTIONS[2],
    answer:
      "Tomas Adebayo-Lind was chief executive of Corvane Holdings in March 2023. He was replaced by Mira Kesselring on 5 June 2023.",
    status: "answered",
    route: "temporal",
    claims: [
      { text: "Tomas Adebayo-Lind was chief executive of Corvane Holdings in March 2023.", fact_ids: ["f:tomas-ceo-corvane"], citations: [] },
      { text: "He was replaced by Mira Kesselring on 5 June 2023.", fact_ids: ["f:mira-ceo-corvane"], citations: [0] },
    ],
    citations: [
      passage(
        0,
        "src:ml-2023-06-05-kesselring-ceo",
        "Corvane Holdings has appointed Mira Kesselring as chief executive, replacing Tomas Adebayo-Lind, who steps down after six years.",
      ),
    ],
    path: [hop("f:tomas-ceo-corvane")],
    context: [ctx("f:mira-ceo-corvane", "direct")],
    verification: { passed: true, claims_verified: 2, claims_total: 2 },
    planner_steps: [
      { op: "resolve_entity", label: "resolve Corvane Holdings" },
      { op: "follow_relation", label: "follow CEO_OF ← Corvane" },
      { op: "filter_date", label: "filter as_of 2023-03-31" },
      { op: "verify", label: "verify 2 claims" },
    ],
    tiers: { extraction: "llm", resolution: "llm", traversal: "bfs" },
    cost_usd: 0.0019,
    latency_ms: 1380,
    tokens: { in: 1510, out: 121 },
  }),

  [SAMPLE_QUESTIONS[3]]: build({
    question: SAMPLE_QUESTIONS[3],
    answer: "",
    status: "refused",
    route: "unanswerable_check",
    path: [],
    context: [
      ctx("f:ines-board-petrel", "secondary"),
      ctx("f:petrel-partnered-halvard", "secondary"),
      ctx("f:corvane-acquired-halvard", "secondary"),
    ],
    missing: [
      {
        from: "person:ines-varga",
        rel: "BOARD_MEMBER_OF",
        to: "organization:halvard-logistics",
        reason:
          "No source establishes BOARD_MEMBER_OF between Ines Varga and Halvard Logistics. The closest sourced link runs through Petrel Analytics (PARTNERED_WITH), which does not answer the question.",
      },
    ],
    verification: { passed: true, claims_verified: 0, claims_total: 0 },
    planner_steps: [
      { op: "resolve_entity", label: "resolve Ines Varga" },
      { op: "resolve_entity", label: "resolve Halvard Logistics" },
      { op: "follow_relation", label: "look for BOARD_MEMBER_OF → Halvard" },
      { op: "check_answerable", label: "no sourced edge: refuse" },
    ],
    tiers: { extraction: "llm", resolution: "llm", answerability: "schema" },
    cost_usd: 0.0007,
    latency_ms: 640,
    tokens: { in: 620, out: 48 },
  }),
};

const norm = (q: string) => q.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

export function sampleAnswer(question: string): AskResponse {
  const hit = Object.entries(ANSWERS).find(([q]) => norm(q) === norm(question));
  if (hit) return hit[1];
  return {
    question,
    answer: "",
    status: "refused",
    route: "unanswerable_check",
    path: [],
    sources: [],
    entities: [],
    missing: [
      {
        from: "",
        rel: "",
        to: "",
        reason:
          "Sample data only answers the sample questions. Connect the Clew API (set NEXT_PUBLIC_USE_MOCKS=false) to ask anything.",
      },
    ],
    planner_steps: [{ op: "check_answerable", label: "not in sample data" }],
    tiers: {},
    cost_usd: null,
    latency_ms: null,
    tokens: null,
  };
}
