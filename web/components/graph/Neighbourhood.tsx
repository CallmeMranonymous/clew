"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { EntityRef, Fact, SourceRef } from "@/lib/types";
import { api } from "@/lib/api";
import { entityLookup } from "@/lib/format";
import { modelFromFacts } from "@/lib/graph";
import { ClewGraph } from "./ClewGraph";
import { Legend } from "./Legend";
import { EvidencePanel } from "@/components/evidence/EvidencePanel";

const CAP = 14;

/** fcose neighbourhood around one or more entities, capped, with "expand". */
export function Neighbourhood({ focus, height = 420, withPanel = false }: { focus: string; height?: number; withPanel?: boolean }) {
  const router = useRouter();
  const [ids, setIds] = useState<string[]>([focus]);
  const [data, setData] = useState<{ facts: Fact[]; entities: EntityRef[]; sources: SourceRef[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);

  useEffect(() => setIds([focus]), [focus]);
  useEffect(() => {
    let live = true;
    setError(null);
    api.neighbourhood(ids).then((d) => live && setData(d)).catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [ids]);

  const { model, hidden, frontier } = useMemo(() => {
    if (!data) return { model: null, hidden: 0, frontier: [] as string[] };
    // Keep the facts nearest the focus first; cap the node count.
    const keep: Fact[] = [];
    const nodes = new Set<string>([focus]);
    const sorted = [...data.facts].sort((a, b) => Number(b.from === focus || b.to === focus) - Number(a.from === focus || a.to === focus));
    for (const f of sorted) {
      const add = [f.from, f.to].filter((x) => !nodes.has(x));
      if (nodes.size + add.length > CAP) continue;
      add.forEach((x) => nodes.add(x));
      keep.push(f);
    }
    const all = new Set(data.facts.flatMap((f) => [f.from, f.to]));
    const frontier = [...nodes].filter((n) => !ids.includes(n));
    return {
      model: modelFromFacts(keep, data.entities, { focus: [focus], layout: "fcose" }),
      hidden: all.size - nodes.size,
      frontier,
    };
  }, [data, focus, ids]);

  const entity = useMemo(() => entityLookup(data?.entities), [data]);
  const edge = model?.edges.find((e) => e.id === selEdge) ?? null;

  if (error) return <p className="text-sm text-ink-2">Could not load the neighbourhood: {error}</p>;
  return (
    <div className="relative flex border border-rule bg-raised" style={{ height }}>
      <div className="relative min-w-0 flex-1">
        {model ? (
          <ClewGraph
            model={model}
            selectedEdge={selEdge}
            onSelectEdge={setSelEdge}
            onSelectNode={(id) => id && id !== focus && router.push(`/entities/${encodeURIComponent(id)}`)}
            ariaLabel="Neighbourhood graph"
          />
        ) : (
          <p className="p-4 text-2xs text-ink-2">Loading graph…</p>
        )}
        <div className="absolute left-3 top-3 flex items-center gap-2">
          {frontier.length > 0 && ids.length < 3 && (
            <button className="btn h-7 text-2xs" onClick={() => setIds((x) => Array.from(new Set([...x, ...frontier])))}>
              Expand one hop
            </button>
          )}
          {ids.length > 1 && (
            <button className="btn h-7 text-2xs" onClick={() => setIds([focus])}>
              Collapse
            </button>
          )}
          {hidden > 0 && <span className="text-2xs text-ink-2">{hidden} more not shown</span>}
        </div>
        {model && (
          <div className="absolute bottom-3 left-3">
            <Legend kinds={model.edges.map((e) => e.kind)} />
          </div>
        )}
      </div>
      {withPanel && model && data && (
        <EvidencePanel
          edge={edge}
          node={null}
          edges={model.edges}
          sources={data.sources}
          entity={entity}
          onSelectEdge={setSelEdge}
          onSelectNode={() => {}}
          onClose={() => setSelEdge(null)}
        />
      )}
    </div>
  );
}
