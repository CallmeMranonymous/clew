"use client";

import clsx from "clsx";
import { motion } from "framer-motion";
import type { AskResponse, Citation, Claim, EntityRef } from "@/lib/types";
import type { GEdge } from "@/lib/graph";
import { citeMark, fmtInt, fmtMs, fmtUsd } from "@/lib/format";
import { useReducedMotion, PANEL } from "@/lib/motion";
import { NodeGlyph } from "@/components/ui/NodeGlyph";
import { Quote } from "@/components/evidence/Quote";
import { PlannerSteps, StatusBadge, ThreadMark } from "./Thread";

/** Source citation numbers, in order of first appearance along the path. */
export function citationIndex(res: AskResponse): Map<string, number> {
  const m = new Map<string, number>();
  for (const h of res.path) if (!m.has(h.source_id)) m.set(h.source_id, m.size + 1);
  for (const c of res.citations ?? []) if (!m.has(c.source_id)) m.set(c.source_id, m.size + 1);
  for (const c of res.context ?? []) if (!m.has(c.source_id)) m.set(c.source_id, m.size + 1);
  return m;
}

/** Sources that back the answer itself: path hops and quoted passages, not context. */
export function supportingSources(res: AskResponse): Set<string> {
  return new Set([...res.path.map((p) => p.source_id), ...(res.citations ?? []).map((c) => c.source_id)]);
}

type Marker = { key: string; n: number; label: string; kind: "fact" | "passage"; onClick: () => void; selected: boolean };

/** One verified claim, followed by a marker per piece of evidence it cites. */
function ClaimLine({ claim, markers }: { claim: Claim; markers: Marker[] }) {
  return (
    <>
      {claim.text}
      {markers.map((m) => (
        <button
          key={m.key}
          onClick={m.onClick}
          aria-pressed={m.selected}
          aria-label={m.label}
          title={m.label}
          className={clsx(
            "ml-0.5 inline-block rounded-sm px-0.5 align-super font-sans text-[0.8125rem] leading-none transition-colors",
            m.kind === "fact" ? "text-thread hover:bg-thread-wash" : "text-ink hover:bg-sunken",
            m.selected && (m.kind === "fact" ? "bg-thread-wash" : "bg-sunken"),
          )}
        >
          {citeMark(m.n)}
        </button>
      ))}{" "}
    </>
  );
}

function EntityChip({ e, missing, onClick }: { e: EntityRef; missing?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-[0.8125rem] font-medium transition-colors",
        missing ? "border-dashed border-ink-3 bg-sunken italic text-ink-2" : "border-rule bg-raised text-ink hover:border-ink-2",
      )}
    >
      <NodeGlyph type={e.type} className={missing ? "text-ink-3" : undefined} />
      {e.name}
    </button>
  );
}

/** The answer path written as a sentence of chips: A —REL→ B ←REL— C, with citation markers. */
export function PathChips({
  sequence,
  edges,
  entity,
  cites,
  selectedEdge,
  onSelectEdge,
  onSelectNode,
}: {
  sequence: string[];
  edges: GEdge[];
  entity: (id: string) => EntityRef;
  cites: Map<string, number>;
  selectedEdge?: string | null;
  onSelectEdge: (id: string) => void;
  onSelectNode: (id: string) => void;
}) {
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-2" aria-label="Relationship path">
      {sequence.map((id, i) => {
        const next = sequence[i + 1];
        const e = next ? edges.find((x) => (x.from === id && x.to === next) || (x.from === next && x.to === id)) : undefined;
        const isMissingTarget = edges.some((x) => x.kind === "missing" && x.to === id);
        const forward = e ? e.from === id : true;
        return (
          <li key={id} className="flex items-center gap-1">
            <EntityChip e={entity(id)} missing={isMissingTarget} onClick={() => onSelectNode(id)} />
            {e && (
              <button
                onClick={() => onSelectEdge(e.id)}
                aria-pressed={selectedEdge === e.id}
                aria-label={`${entity(e.from).name} ${e.rel} ${entity(e.to).name}${e.kind === "missing" ? ", not established" : ""}`}
                className={clsx(
                  "inline-flex h-7 items-center gap-1 rounded-sm px-1.5 font-mono text-[0.75rem] transition-colors",
                  e.kind === "path" && "font-semibold text-thread hover:bg-thread-wash",
                  e.kind === "missing" && "italic text-ink-2 hover:bg-sunken",
                  e.kind === "undated" && "text-ink hover:bg-sunken",
                  selectedEdge === e.id && "bg-thread-wash",
                )}
              >
                {e.kind === "missing" ? (
                  <>
                    <span aria-hidden className="tracking-[0.2em] text-ink-3">{forward ? "··" : "←·"}</span>
                    {e.rel}?
                    <span aria-hidden className="tracking-[0.2em] text-ink-3">{forward ? "··" : "··"}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden>{forward ? "—" : "←"}</span>
                    {e.rel}
                    <span aria-hidden>{forward ? "→" : "—"}</span>
                    {e.evidence.map((ev, k) => (
                      <sup key={k} className="ml-0.5 font-sans text-[0.75rem] font-normal">
                        {citeMark(cites.get(ev.source_id) ?? 0)}
                      </sup>
                    ))}
                  </>
                )}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function Receipt({ res }: { res: AskResponse }) {
  const v = res.verification;
  const rows: { k: string; v: React.ReactNode }[] = [];
  if (res.route) rows.push({ k: "route", v: res.route });
  if (res.planner_steps?.length) rows.push({ k: "planner steps", v: res.planner_steps.length });
  if (res.latency_ms != null) rows.push({ k: "latency", v: fmtMs(res.latency_ms) });
  if (res.cost_usd != null) rows.push({ k: "cost", v: fmtUsd(res.cost_usd) });
  if (res.tokens) rows.push({ k: "tokens in / out", v: `${fmtInt(res.tokens.in)} / ${fmtInt(res.tokens.out)}` });
  if (v && v.claims_total > 0)
    rows.push({
      k: "claims verified",
      v: (
        <span className={v.passed ? "text-verified" : "text-ink"}>
          {v.claims_verified}/{v.claims_total}
          {v.passed ? " · verifier passed" : " · verifier did not pass"}
        </span>
      ),
    });
  else if (v) rows.push({ k: "claims verified", v: <span className="text-ink-2">none made</span> });
  const tiers = Object.entries(res.tiers ?? {});
  if (!rows.length && !tiers.length) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 font-mono text-[0.71875rem]">
      {rows.map((r) => (
        <div key={r.k} className="contents">
          <dt className="text-ink-2">{r.k}</dt>
          <dd className="text-ink">{r.v}</dd>
        </div>
      ))}
      {tiers.length > 0 && (
        <>
          <dt className="text-ink-2">tiers</dt>
          <dd className="text-ink">{tiers.map(([k, t]) => `${k}=${t}`).join("  ")}</dd>
        </>
      )}
    </dl>
  );
}

export function Summary({
  res,
  model,
  entity,
  selectedEdge,
  selectedCite,
  onSelectEdge,
  onSelectNode,
  onSelectCite,
}: {
  res: AskResponse;
  model: { edges: GEdge[]; sentence?: string[] };
  entity: (id: string) => EntityRef;
  selectedEdge?: string | null;
  selectedCite?: number | null;
  onSelectEdge: (id: string) => void;
  onSelectNode: (id: string) => void;
  onSelectCite: (id: number) => void;
}) {
  const reduced = useReducedMotion();
  const cites = citationIndex(res);
  const pathSources = supportingSources(res);
  const passages = res.citations ?? [];
  const claims = res.status === "refused" ? [] : res.claims ?? [];
  const src = (id: string) => res.sources.find((x) => x.id === id);

  const markersFor = (c: Claim, ci: number): Marker[] => {
    const out: Marker[] = [];
    const seen = new Set<string>();
    for (const fid of c.fact_ids) {
      const e = model.edges.find((x) => x.fact_ids.includes(fid));
      if (!e || seen.has(e.id)) continue;
      seen.add(e.id);
      const ev = e.evidence.find((x) => x.fact_id === fid) ?? e.evidence[0];
      if (!ev) continue;
      out.push({
        key: `f${ci}-${fid}`,
        n: cites.get(ev.source_id) ?? 0,
        kind: "fact",
        label: `Relation: ${entity(e.from).name} ${e.rel} ${entity(e.to).name}`,
        onClick: () => onSelectEdge(e.id),
        selected: selectedEdge === e.id,
      });
    }
    for (const k of c.citations) {
      const p: Citation | undefined = passages[k];
      if (!p) continue;
      out.push({
        key: `p${ci}-${k}`,
        n: cites.get(p.source_id) ?? 0,
        kind: "passage",
        label: `Quoted passage from ${src(p.source_id)?.publisher ?? "source"}`,
        onClick: () => onSelectCite(p.id),
        selected: selectedCite === p.id,
      });
    }
    return out;
  };
  const missing = (res.missing ?? []).filter((m) => m.reason);

  return (
    <motion.section
      aria-label="Investigation summary"
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={PANEL}
      className="grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_300px]"
    >
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <StatusBadge status={res.status} />
          {res.status !== "refused" && (
            <span className="text-[0.8125rem] text-ink-2">
              {pathSources.size} supporting source{pathSources.size === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {res.status === "refused" ? (
          <p className="font-serif text-[1.375rem] leading-snug text-ink">The sources don&apos;t establish this.</p>
        ) : claims.length > 0 ? (
          // The answer is exactly its verified claims; each carries markers to its own evidence.
          <p className="max-w-[68ch] font-serif text-[1.375rem] leading-snug text-ink" aria-label="Answer, claim by claim, with citations">
            {claims.map((c, i) => (
              <ClaimLine key={i} claim={c} markers={markersFor(c, i)} />
            ))}
          </p>
        ) : (
          <p className="max-w-[68ch] font-serif text-[1.375rem] leading-snug text-ink">{res.answer}</p>
        )}

        {missing.length > 0 && (
          <ul className="mt-3 max-w-[68ch] space-y-2">
            {missing.map((m, i) => (
              <li key={i} className="flex gap-3 border-l border-dashed border-ink-2 pl-3 text-[0.9375rem] leading-relaxed text-ink-2">
                <span>
                  {m.rel && (
                    <span className="mr-1.5 font-medium text-ink">
                      Missing: <span className="rel">{m.rel}</span>.
                    </span>
                  )}
                  {m.reason}
                </span>
              </li>
            ))}
          </ul>
        )}

        {model.sentence && model.sentence.length > 1 && (
          <div className="mt-5">
            <PathChips
              sequence={model.sentence}
              edges={model.edges}
              entity={entity}
              cites={cites}
              selectedEdge={selectedEdge}
              onSelectEdge={onSelectEdge}
              onSelectNode={onSelectNode}
            />
          </div>
        )}
        {!model.sentence && model.edges.some((e) => e.kind === "path") && (
          <ul className="mt-5 space-y-1.5">
            {model.edges.filter((e) => e.kind === "path").map((e) => (
              <li key={e.id}>
                <PathChips sequence={[e.from, e.to]} edges={[e]} entity={entity} cites={cites} selectedEdge={selectedEdge} onSelectEdge={onSelectEdge} onSelectNode={onSelectNode} />
              </li>
            ))}
          </ul>
        )}

        {passages.length > 0 && (
          <section aria-label="Quoted passages" className="mt-6 max-w-[68ch]">
            <p className="eyebrow mb-2">Quoted passages · {passages.length}</p>
            <ol className="space-y-3">
              {passages.map((p) => {
                const s = src(p.source_id);
                return (
                  <li key={p.id}>
                    <button
                      onClick={() => onSelectCite(p.id)}
                      aria-pressed={selectedCite === p.id}
                      className={clsx(
                        "flex w-full gap-3 border-l-2 py-1 pl-3 text-left transition-colors",
                        selectedCite === p.id ? "border-ink bg-sunken" : "border-rule hover:border-ink-2",
                      )}
                    >
                      <span className="w-5 shrink-0 pt-0.5 text-[0.8125rem] text-ink">{citeMark(cites.get(p.source_id) ?? 0)}</span>
                      <span className="min-w-0">
                        <Quote quote={p.quote} as="p" className="line-clamp-3 !text-[0.9375rem]" />
                        <span className="mt-1 block text-[0.75rem] text-ink-2">
                          {s?.publisher ?? "Unknown publisher"}
                          <span className="font-mono text-[0.6875rem]"> · {p.published_at?.slice(0, 10)}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {cites.size > 0 && (
          <ol className="mt-5 space-y-1 border-t border-rule pt-3 text-[0.8125rem]">
            {[...cites.entries()].map(([sid, n]) => {
              const s = res.sources.find((x) => x.id === sid);
              const onPath = pathSources.has(sid);
              return (
                <li key={sid} className={clsx("flex gap-2", !onPath && "text-ink-2")}>
                  <span className="w-5 shrink-0 text-ink">{citeMark(n)}</span>
                  <span className="min-w-0">
                    <span className={onPath ? "text-ink" : ""}>{s?.publisher ?? "Unknown publisher"}</span>
                    {s?.title && <span className="font-serif italic"> · {s.title}</span>}
                    <span className="font-mono text-[0.6875rem] text-ink-2"> · {s?.published_at?.slice(0, 10) ?? ""}</span>
                    {!onPath && <span className="text-2xs"> · context</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <aside aria-label="Receipt" className="border-t border-rule pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
        <p className="eyebrow mb-2.5">Receipt</p>
        <Receipt res={res} />
        {res.planner_steps?.length ? (
          <div className="mt-4">
            <p className="eyebrow mb-2">Planner</p>
            <ol className="space-y-1 font-mono text-[0.6875rem] text-ink">
              {res.planner_steps.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <span className="w-4 text-ink-2">{i + 1}</span>
                  <span>
                    <span className="text-ink-2">{s.op}</span> {s.label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </aside>
    </motion.section>
  );
}

export { PlannerSteps, ThreadMark };
