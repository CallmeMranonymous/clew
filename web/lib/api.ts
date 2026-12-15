/**
 * Typed client for the Clew API. With NEXT_PUBLIC_USE_MOCKS=true (the default
 * until an API is configured) every call answers from /mocks, and the UI shows
 * a "Sample data" label.
 */
import type {
  AskRequest,
  AskResponse,
  DiffResponse,
  EntityProfile,
  EntityRef,
  Fact,
  IngestJob,
  PathsResponse,
  PlannerStep,
  SourceDoc,
  SourceRef,
  TimelineResponse,
  Workspace,
} from "./types";
import * as mocks from "@/mocks";

export const USE_MOCKS = (process.env.NEXT_PUBLIC_USE_MOCKS ?? "true") !== "false";
const BASE = process.env.NEXT_PUBLIC_CLEW_API ?? "http://localhost:8000";

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

/** The workspace every request is scoped to; set by WorkspaceProvider. */
let WORKSPACE: string | null = null;
export function setApiWorkspace(id: string | null) {
  WORKSPACE = id;
}
function scoped(path: string): string {
  if (!WORKSPACE || /[?&]workspace=/.test(path)) return path;
  return `${path}${path.includes("?") ? "&" : "?"}workspace=${encodeURIComponent(WORKSPACE)}`;
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${scoped(path)}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(`Could not reach the Clew API at ${BASE}.`);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? body.message ?? detail;
    } catch {}
    // FastAPI validation errors arrive as a list of {loc, msg}.
    const msg = Array.isArray(detail) ? detail.map((d) => d?.msg ?? JSON.stringify(d)).join("; ") : typeof detail === "string" ? detail : JSON.stringify(detail);
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Mock latency, so loading states are visible in sample mode. */
const mockDelay = (ms = 350) => wait(reduced() ? 0 : ms);

export const api = {
  /** GET /health: what this API instance allows. */
  async health(): Promise<{ ok: boolean; ingest_enabled?: boolean }> {
    if (USE_MOCKS) return { ok: true, ingest_enabled: true };
    return http("/health");
  },

  async workspaces(): Promise<Workspace[]> {
    if (USE_MOCKS) return mocks.workspaces();
    return http("/workspaces");
  },

  /**
   * POST /ask. `onStep` receives planner steps as they become known. The mock
   * plays the sample steps back one by one; the real API reports them with the
   * response (or, if it streams, as they happen).
   */
  async ask(req: AskRequest, onStep?: (s: PlannerStep) => void, signal?: AbortSignal): Promise<AskResponse> {
    if (USE_MOCKS) {
      const res = mocks.sampleAnswer(req.question);
      for (const s of res.planner_steps ?? []) {
        await mockDelay(420);
        if (signal?.aborted) throw new ApiError("cancelled");
        onStep?.(s);
      }
      await mockDelay(300);
      return res;
    }
    const res = await http<AskResponse>("/ask", { method: "POST", body: JSON.stringify(req), signal });
    res.planner_steps?.forEach((s) => onStep?.(s));
    return { ...res, question: res.question ?? req.question };
  },

  async searchEntities(q: string): Promise<EntityRef[]> {
    if (USE_MOCKS) return mocks.searchEntities(q);
    return http(`/entities${qs({ q })}`);
  },

  async listEntities(): Promise<(EntityRef & { facts: number; summary?: string })[]> {
    if (USE_MOCKS) {
      await mockDelay();
      return mocks.listEntities();
    }
    return http("/entities");
  },

  async entity(id: string, opts: { as_of?: string; known_at?: string } = {}): Promise<EntityProfile | null> {
    if (USE_MOCKS) {
      await mockDelay();
      return mocks.entityProfile(id);
    }
    return http(`/entity/${encodeURIComponent(id)}${qs(opts)}`);
  },

  async neighbourhood(ids: string[]): Promise<{ facts: Fact[]; entities: EntityRef[]; sources: SourceRef[] }> {
    if (USE_MOCKS) {
      await mockDelay(200);
      return mocks.neighbourhood(ids);
    }
    if (!ids.length) return { facts: [], entities: [], sources: [] };
    return http(`/neighbours${qs({ ids: ids.join(",") })}`);
  },

  async paths(from: string, to: string, opts: { as_of?: string } = {}): Promise<PathsResponse> {
    if (USE_MOCKS) {
      await mockDelay(500);
      return mocks.shortestPaths(from, to);
    }
    return http(`/path${qs({ from, to, ...opts })}`);
  },

  async diff(since: string, until: string): Promise<DiffResponse> {
    if (USE_MOCKS) {
      await mockDelay();
      return mocks.diff(since, until);
    }
    return http(`/diff${qs({ since, until })}`);
  },

  async timeline(): Promise<TimelineResponse> {
    if (USE_MOCKS) {
      await mockDelay();
      return mocks.timeline();
    }
    return http("/timeline");
  },

  async sources(): Promise<SourceDoc[]> {
    if (USE_MOCKS) {
      await mockDelay();
      return mocks.listSources();
    }
    return http("/sources");
  },

  async source(id: string): Promise<SourceDoc | null> {
    if (USE_MOCKS) {
      await mockDelay(200);
      return mocks.getSource(id);
    }
    return http(`/sources/${encodeURIComponent(id)}`);
  },

  async ingestJobs(): Promise<IngestJob[]> {
    if (USE_MOCKS) {
      await mockDelay();
      return mocks.ingestJobs();
    }
    return http("/ingest");
  },

  /** POST /ingest. Files go as multipart; feeds and URLs as JSON. */
  async ingest(input: { files?: File[]; rss?: string; url?: string }): Promise<IngestJob[]> {
    if (USE_MOCKS) {
      await mockDelay(300);
      const now = new Date().toISOString().slice(0, 10);
      const jobs: IngestJob[] = [
        ...(input.files ?? []).map((f, i) => ({
          id: `job:upload:${Date.now()}:${i}`,
          kind: "upload" as const,
          label: f.name,
          status: "queued" as const,
          started_at: now,
        })),
        ...(input.rss ? [{ id: `job:rss:${Date.now()}`, kind: "rss" as const, label: input.rss, status: "queued" as const, started_at: now }] : []),
        ...(input.url ? [{ id: `job:url:${Date.now()}`, kind: "url" as const, label: input.url, status: "queued" as const, started_at: now }] : []),
      ];
      return jobs;
    }
    if (input.files?.length) {
      const form = new FormData();
      input.files.forEach((f) => form.append("files", f));
      const res = await fetch(`${BASE}${scoped("/ingest")}`, { method: "POST", body: form });
      if (!res.ok) {
        let detail = res.statusText;
        try {
          detail = (await res.json()).detail ?? detail;
        } catch {}
        throw new ApiError(String(detail), res.status);
      }
      return res.json();
    }
    return http("/ingest", { method: "POST", body: JSON.stringify({ rss: input.rss, url: input.url }) });
  },
};
