"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import clsx from "clsx";
import type { EntityRef, PathsResponse } from "@/lib/types";
import { api } from "@/lib/api";
import { entityLookup } from "@/lib/format";
import { modelFromPaths } from "@/lib/graph";
import { useWorkspace } from "@/lib/workspace";
import { ClewGraph } from "@/components/graph/ClewGraph";
import { Legend } from "@/components/graph/Legend";
import { Neighbourhood } from "@/components/graph/Neighbourhood";
import { EvidencePanel } from "@/components/evidence/EvidencePanel";
import { PathChips } from "@/components/thread/Summary";
import { EntityPicker } from "@/components/ui/EntityPicker";
import { EmptyState, ErrorState, InsufficientEvidence, LoadingRows } from "@/components/ui/States";

function pathSequence(path: PathsResponse["paths"][number], from: string): string[] {
  const seq = [from];
  for (const h of path) seq.push(h.from === seq[seq.length - 1] ? h.to : h.from);
  return seq;
}

function Finder() {
  const params = useSearchParams();
  const router = useRouter();
  const { dateParams } = useWorkspace();
  const [a, setA] = useState<EntityRef | null>(null);
  const [b, setB] = useState<EntityRef | null>(null);
  const [res, setRes] = useState<PathsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);

  // Restore a search from the URL (?from=&to=).
  useEffect(() => {
    const f = params.get("from");
    const t = params.get("to");
    if (f && t) {
      Promise.all([api.entity(f), api.entity(t)]).then(([pa, pb]) => {
        if (pa) setA(pa.entity);
        if (pb) setB(pb.entity);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!a || !b) return setRes(null);
    let live = true;
    setLoading(true);
    setError(null);
    setSelEdge(null);
    router.replace(`/graph?from=${encodeURIComponent(a.id)}&to=${encodeURIComponent(b.id)}`);
    api
      .paths(a.id, b.id, dateParams)
      .then((r) => live && setRes(r))
      .catch((e) => live && setError(String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a?.id, b?.id, dateParams.as_of, dateParams.known_at]);

  const model = useMemo(() => (res && res.paths.length ? modelFromPaths(res.paths, res.entities, res.from) : null), [res]);
  const entity = useMemo(() => entityLookup(res?.entities), [res]);
  const edge = model?.edges.find((e) => e.id === selEdge) ?? null;
  const cites = useMemo(() => {
    const m = new Map<string, number>();
    res?.paths.flat().forEach((h) => !m.has(h.source_id) && m.set(h.source_id, m.size + 1));
    return m;
  }, [res]);

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-end gap-4 border-b border-rule px-4 sm:px-8 py-5">
          <EntityPicker label="From" value={a} onChange={setA} />
          <button className="btn mb-0.5" onClick={() => (setA(b), setB(a))} disabled={!a && !b} aria-label="Swap entities">
            ⇄
          </button>
          <EntityPicker label="To" value={b} onChange={setB} />
        </div>

        {!a || !b ? (
          <div className="px-4 sm:px-8 py-10">
            <EmptyState title="Pick two entities.">Clew finds the shortest sourced paths between them. Every hop links to the sentence that supports it.</EmptyState>
          </div>
        ) : loading ? (
          <div className="px-4 sm:px-8 py-8">
            <LoadingRows rows={3} label="Finding paths" />
          </div>
        ) : error ? (
          <div className="px-4 sm:px-8 py-8">
            <ErrorState message={error} />
          </div>
        ) : res && !res.paths.length ? (
          <div className="px-4 sm:px-8 py-10">
            <InsufficientEvidence title={`No sourced path connects ${a.name} and ${b.name}.`}>
              The sources in this workspace never link them, directly or through other entities. That is a finding, not an error.
            </InsufficientEvidence>
          </div>
        ) : model && res ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="relative h-[46vh] min-h-[300px] shrink-0 border-b border-rule">
              <ClewGraph model={model} reveal selectedEdge={selEdge} onSelectEdge={setSelEdge} ariaLabel={`Shortest paths from ${a.name} to ${b.name}`} />
              <div className="absolute bottom-3 left-3">
                <Legend kinds={["path"]} />
              </div>
            </div>
            <section className="px-4 sm:px-8 py-6" aria-label="Paths">
              <p className="eyebrow mb-3">
                {res.paths.length} shortest path{res.paths.length === 1 ? "" : "s"} · {res.paths[0].length} hop{res.paths[0].length === 1 ? "" : "s"}
              </p>
              <ol className="divide-y divide-rule border-y border-rule">
                {res.paths.map((p, i) => (
                  <li key={i} className="flex items-start gap-4 py-3">
                    <span className="mt-1.5 w-5 font-mono text-2xs text-ink-2">{i + 1}</span>
                    <PathChips
                      sequence={pathSequence(p, res.from)}
                      edges={model.edges}
                      entity={entity}
                      cites={cites}
                      selectedEdge={selEdge}
                      onSelectEdge={setSelEdge}
                      onSelectNode={(id) => router.push(`/entities/${encodeURIComponent(id)}`)}
                    />
                  </li>
                ))}
              </ol>
            </section>
          </div>
        ) : null}
      </div>
      {model && res && (
        <EvidencePanel edge={edge} node={null} edges={model.edges} sources={res.sources} entity={entity} onSelectEdge={setSelEdge} onSelectNode={() => {}} onClose={() => setSelEdge(null)} />
      )}
    </div>
  );
}

function Explore() {
  const [e, setE] = useState<EntityRef | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 sm:px-8 py-5">
      <div className="mb-4 max-w-[420px]">
        <EntityPicker label="Explore around" value={e} onChange={setE} />
      </div>
      {e ? (
        <Neighbourhood focus={e.id} height={620} withPanel />
      ) : (
        <EmptyState title="Pick an entity to explore.">See its direct connections, then expand one hop at a time. Large neighbourhoods are capped so they stay readable.</EmptyState>
      )}
    </div>
  );
}

function GraphInner() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("view") === "explore" ? "explore" : "finder";
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-end justify-between gap-x-6 border-b border-rule px-4 pt-5 sm:px-8 sm:pt-6">
        <div>
          <p className="eyebrow mb-1.5">Graph</p>
          <h1 className="mb-3 font-serif text-[1.375rem] leading-tight sm:text-[1.75rem] text-ink">{tab === "finder" ? "How are these two connected?" : "Explore a neighbourhood"}</h1>
        </div>
        <div role="tablist" className="flex gap-6">
          {(
            [
              ["finder", "Connection finder"],
              ["explore", "Explore"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => router.replace(k === "explore" ? "/graph?view=explore" : "/graph")}
              className={clsx("-mb-px border-b-2 pb-2 text-[0.9375rem]", tab === k ? "border-thread text-ink" : "border-transparent text-ink-2 hover:text-ink")}
            >
              {l}
            </button>
          ))}
        </div>
      </header>
      {tab === "finder" ? <Finder /> : <Explore />}
    </div>
  );
}

export default function GraphPage() {
  return (
    <Suspense>
      <GraphInner />
    </Suspense>
  );
}
