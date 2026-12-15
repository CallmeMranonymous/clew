/**
 * The Clew API contract.
 *
 * `AskResponse` matches POST /ask exactly in its required fields. Optional
 * fields are extensions the UI uses when the backend sends them and hides when
 * it does not; the UI never invents their values.
 */

export type EntityType = "person" | "organization" | "fund" | "event" | "location" | "product";

export type Status = "answered" | "partial" | "refused";

export type Route =
  | "lookup"
  | "multi_hop"
  | "temporal"
  | "comparison"
  | "aggregate"
  | "unanswerable_check";

/** One sourced hop. Every relationship shown in the UI carries a source_id and a quote. */
export interface PathItem {
  from: string; // entity id, e.g. "person:mira-kesselring"
  rel: string; // e.g. "CEO_OF"
  to: string;
  source_id: string;
  quote: string; // the exact supporting sentence
  published_at: string; // ISO date of the source
  /** Optional: the substring of `quote` that states the relation. */
  phrase?: string;
  /** Optional: the stored fact id, used to link retired facts to replacements. */
  fact_id?: string;
}

export interface SourceRef {
  id: string;
  title: string;
  publisher: string;
  published_at: string;
  url?: string;
}

export interface EntityRef {
  id: string;
  name: string;
  type: EntityType;
}

/** A hop the planner needed but no source establishes. Never drawn as a relationship. */
export interface MissingHop {
  from: string;
  rel: string;
  to: string;
  reason: string;
}

/** A sourced edge around the answer path: a secondary connection or a retired fact. */
export interface ContextEdge extends PathItem {
  id: string;
  kind: "direct" | "secondary" | "retired" | "undated";
  /** For retired facts: the id of the edge that replaced it, if any. */
  superseded_by?: string;
  retired_at?: string;
}

export interface Verification {
  passed: boolean;
  claims_verified: number;
  claims_total: number;
}

export interface PlannerStep {
  op: string; // e.g. "resolve_entity", "follow_relation", "filter_date", "verify"
  label: string; // human-readable, e.g. "resolve Mira Kesselring"
}

export interface AskResponse {
  answer: string;
  status: Status;
  path: PathItem[];
  sources: SourceRef[];
  route: Route;
  tiers: Record<string, string>;
  /** null when the backend did not measure it; the UI then shows nothing. */
  cost_usd: number | null;
  latency_ms: number | null;
  tokens: { in: number; out: number } | null;
  // Extensions (optional)
  question?: string;
  entities?: EntityRef[];
  context?: ContextEdge[];
  missing?: MissingHop[];
  verification?: Verification;
  planner_steps?: PlannerStep[];
  /** The answer in a few words; "Insufficient information" unless every claim it rests on verified. */
  short_answer?: string;
  /** The verified claims the answer is made of, each with its own evidence. */
  claims?: Claim[];
  /** Exact article passages cited by verified claims (evidence that is not a typed relation). */
  citations?: Citation[];
}

/** An exact span of an article body: body.slice(start, end) === quote. */
export interface Citation {
  id: number;
  source_id: string;
  quote: string;
  published_at: string;
  start: number;
  end: number;
}

export interface Claim {
  text: string;
  /** Stored facts (relations) the claim rests on. */
  fact_ids: string[];
  /** Indices into AskResponse.citations. */
  citations: number[];
}

export interface AskRequest {
  question: string;
  as_of?: string;
  known_at?: string;
  workspace?: string;
}

/** A fact as stored: a sourced relation with its validity window. */
export interface Fact {
  id: string;
  from: string;
  rel: string;
  to: string;
  source_id: string;
  quote: string;
  phrase?: string;
  published_at: string;
  /** When the relation started to hold, if a source says. */
  valid_from?: string;
  /** When it stopped holding (retired or ended). */
  valid_to?: string;
  status: "active" | "retired";
  superseded_by?: string;
}

export interface EntityProfile {
  entity: EntityRef & { aliases: string[]; summary?: string };
  facts: Fact[];
  sources: SourceRef[];
  neighbours: EntityRef[];
}

export interface PathsResponse {
  from: string;
  to: string;
  paths: PathItem[][];
  entities: EntityRef[];
  sources: SourceRef[];
}

export interface DiffResponse {
  since: string;
  until: string;
  added: Fact[];
  revised: { before: Fact; after: Fact }[];
  retired: Fact[];
  entities: EntityRef[];
  sources: SourceRef[];
}

export interface TimelineResponse {
  /** Every fact with its validity window; the client filters by date. */
  facts: Fact[];
  entities: EntityRef[];
  sources: SourceRef[];
  /** Dates on which something changed, for scrubber ticks. */
  events: { date: string; fact_id: string; change: "added" | "retired" }[];
}

export interface SourceDoc extends SourceRef {
  body: string;
  facts: Fact[];
  ingest_status: IngestStatus;
}

export type IngestStatus = "queued" | "fetching" | "extracting" | "resolving" | "done" | "failed";

export interface IngestJob {
  id: string;
  kind: "upload" | "rss" | "url";
  label: string;
  status: IngestStatus;
  facts_extracted?: number;
  entities_found?: number;
  error?: string;
  started_at: string;
}

export interface Workspace {
  id: string;
  name: string;
}
