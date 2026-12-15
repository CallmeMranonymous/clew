"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import type { GEdge, GNode } from "@/lib/graph";
import type { Citation, EntityRef, Fact, SourceRef } from "@/lib/types";
import { api } from "@/lib/api";
import { fmtDate, TYPE_LABEL } from "@/lib/format";
import { PANEL, useReducedMotion } from "@/lib/motion";
import { NodeGlyph } from "@/components/ui/NodeGlyph";
import { ThreadMark } from "@/components/thread/Thread";
import { Quote } from "./Quote";

type Props = {
  edge: GEdge | null;
  node: GNode | null;
  /** A quoted passage cited by a verified claim (evidence that is not a typed relation). */
  citation?: Citation | null;
  edges: GEdge[];
  sources: SourceRef[];
  entity: (id: string) => EntityRef;
  onSelectEdge: (id: string | null) => void;
  onSelectNode: (id: string | null) => void;
  onHoverEvidence?: (edgeId: string | null) => void;
  onClose: () => void;
};

export function RelLine({ from, rel, to, entity, kind }: { from: string; rel: string; to: string; entity: (id: string) => EntityRef; kind?: GEdge["kind"] }) {
  const a = entity(from);
  const b = entity(to);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-1.5 font-medium text-ink">
        <NodeGlyph type={a.type} />
        {a.name}
      </span>
      <span className={kind === "path" ? "rel font-semibold text-thread" : "rel text-ink"}>
        —{rel}→
      </span>
      <span className="inline-flex items-center gap-1.5 font-medium text-ink">
        <NodeGlyph type={b.type} />
        {b.name}
      </span>
    </span>
  );
}

function SourceMeta({ s, sourceId, date }: { s?: SourceRef; sourceId: string; date: string }) {
  return (
    <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[0.8125rem]">
      <dt className="text-ink-2">Publisher</dt>
      <dd className="text-ink">{s?.publisher ?? "Unknown publisher"}</dd>
      <dt className="text-ink-2">Published</dt>
      <dd className="font-mono text-[0.75rem] text-ink">{date}</dd>
      {s?.title && (
        <>
          <dt className="text-ink-2">Article</dt>
          <dd>
            {s.url ? (
              <a href={s.url} target="_blank" rel="noreferrer" className="text-ink underline decoration-rule underline-offset-2 hover:decoration-ink">
                {s.title}
              </a>
            ) : (
              <span className="text-ink">{s.title}</span>
            )}
          </dd>
        </>
      )}
      <dt className="text-ink-2">Source id</dt>
      <dd className="break-all font-mono text-[0.6875rem] text-ink-2">
        <Link href={`/sources/${encodeURIComponent(sourceId)}`} className="hover:text-ink hover:underline">
          {sourceId}
        </Link>
      </dd>
    </dl>
  );
}

function RelatedFromSource({ sourceId, exclude, edges, entity, onSelectEdge }: { sourceId: string; exclude: string[]; edges: GEdge[]; entity: (id: string) => EntityRef; onSelectEdge: (id: string) => void }) {
  const [facts, setFacts] = useState<Fact[] | null>(null);
  useEffect(() => {
    let live = true;
    setFacts(null);
    api.source(sourceId).then((s) => live && setFacts(s?.facts ?? [])).catch(() => live && setFacts([]));
    return () => {
      live = false;
    };
  }, [sourceId]);
  if (facts === null) return <p className="text-2xs text-ink-2">Loading facts from this source…</p>;
  const others = facts.filter((f) => !exclude.includes(f.id));
  if (!others.length) return <p className="text-[0.8125rem] text-ink-2">No other facts were extracted from this source.</p>;
  return (
    <ul className="divide-y divide-rule">
      {others.map((f) => {
        const inGraph = edges.find((e) => e.fact_ids.includes(f.id));
        return (
          <li key={f.id} className="py-2">
            {inGraph ? (
              <button onClick={() => onSelectEdge(inGraph.id)} className="text-left hover:underline decoration-rule underline-offset-2">
                <RelLine from={f.from} rel={f.rel} to={f.to} entity={entity} />
              </button>
            ) : (
              <RelLine from={f.from} rel={f.rel} to={f.to} entity={entity} />
            )}
            {f.status === "retired" && <span className="ml-2 font-mono text-2xs text-ink-2">retired</span>}
          </li>
        );
      })}
    </ul>
  );
}

function EdgeBody({ edge, edges, sources, entity, onSelectEdge, onHoverEvidence }: Omit<Props, "node" | "onClose" | "onSelectNode"> & { edge: GEdge }) {
  const src = (id: string) => sources.find((s) => s.id === id);
  const replacedRetired = edges.filter((e) => e.kind === "retired" && e.superseded_by && edge.fact_ids.includes(e.superseded_by));
  const replacement = edge.superseded_by ? edges.find((e) => e.fact_ids.includes(edge.superseded_by!)) : undefined;

  if (edge.kind === "missing") {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <ThreadMark status="refused" width={64} className="mt-1" />
          <p className="font-serif text-lg leading-snug text-ink">Not established by any source.</p>
        </div>
        <p className="text-sm leading-relaxed text-ink-2">{edge.note}</p>
        <div className="border-t border-dashed border-ink-3 pt-3">
          <p className="eyebrow mb-1.5">What would establish it</p>
          <p className="text-sm text-ink">
            A source stating that <span className="font-medium">{entity(edge.from).name}</span>{" "}
            <span className="rel">{edge.rel}</span> <span className="font-medium">{entity(edge.to).name}</span>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {edge.kind === "retired" && (
        <p className="border-l-2 border-dashed border-ink-3 pl-3 text-sm text-ink-2">
          Retired{edge.retired_at ? <> on <span className="font-mono text-[0.75rem] text-ink">{fmtDate(edge.retired_at)}</span></> : null}.
          {replacement && (
            <>
              {" "}
              Replaced by{" "}
              <button className="text-ink underline decoration-rule underline-offset-2 hover:decoration-ink" onClick={() => onSelectEdge(replacement.id)}>
                {entity(replacement.from).name} <span className="rel">{replacement.rel}</span> {entity(replacement.to).name}
              </button>
              .
            </>
          )}
        </p>
      )}
      {edge.kind === "undated" && (
        <p className="border-l-2 border-dashed border-ink-2 pl-3 text-sm text-ink-2">
          This relation is sourced, but no source gives the date it began, so it cannot answer a question about time.
        </p>
      )}

      <section aria-label="Supporting sources">
        <p className="eyebrow mb-3">
          {edge.evidence.length === 1 ? "Supporting source" : `${edge.evidence.length} supporting sources, oldest first`}
        </p>
        <ol className="space-y-5">
          {edge.evidence.map((ev, i) => (
            <li key={`${ev.source_id}-${i}`} onMouseEnter={() => onHoverEvidence?.(edge.id)} onMouseLeave={() => onHoverEvidence?.(null)}>
              <Quote quote={ev.quote} phrase={ev.phrase} />
              <SourceMeta s={src(ev.source_id)} sourceId={ev.source_id} date={fmtDate(ev.published_at)} />
            </li>
          ))}
        </ol>
      </section>

      {replacedRetired.length > 0 && (
        <section aria-label="Facts this replaced">
          <p className="eyebrow mb-2">This replaced</p>
          <ul className="space-y-3">
            {replacedRetired.map((r) => (
              <li key={r.id} className="border-l-2 border-dashed border-ink-3 pl-3">
                <button onClick={() => onSelectEdge(r.id)} className="text-left">
                  <span className="text-ink-2 line-through decoration-ink-3">
                    <RelLine from={r.from} rel={r.rel} to={r.to} entity={entity} />
                  </span>
                </button>
                {r.retired_at && <p className="mt-1 font-mono text-2xs text-ink-2">retired {fmtDate(r.retired_at)}</p>}
                {r.evidence[0] && <Quote quote={r.evidence[0].quote} phrase={r.evidence[0].phrase} as="p" className="mt-1.5 !text-[0.9375rem] text-ink-2" />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Related facts from the same source">
        <p className="eyebrow mb-2">Also in this source</p>
        <RelatedFromSource sourceId={edge.evidence[0].source_id} exclude={edge.fact_ids} edges={edges} entity={entity} onSelectEdge={onSelectEdge} />
      </section>
    </div>
  );
}

/** Link to the full article with the cited span highlighted. */
export function spanHref(sourceId: string, start: number, end: number) {
  return `/sources/${encodeURIComponent(sourceId)}?start=${start}&end=${end}`;
}

function CitationBody({ citation, sources, edges, entity, onSelectEdge }: { citation: Citation; sources: SourceRef[]; edges: GEdge[]; entity: (id: string) => EntityRef; onSelectEdge: (id: string) => void }) {
  const s = sources.find((x) => x.id === citation.source_id);
  return (
    <div className="space-y-6">
      <section aria-label="Quoted passage">
        <Quote quote={citation.quote} />
        <SourceMeta s={s} sourceId={citation.source_id} date={fmtDate(citation.published_at)} />
        <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-2">
          Quoted word for word from the article (characters {citation.start}–{citation.end}). The verifier checked the claim against this text; it is not a stored relation in the graph.
        </p>
        <Link href={spanHref(citation.source_id, citation.start, citation.end)} className="btn mt-3">
          Read in context →
        </Link>
      </section>
      <section aria-label="Facts extracted from the same source">
        <p className="eyebrow mb-2">Facts from this source</p>
        <RelatedFromSource sourceId={citation.source_id} exclude={[]} edges={edges} entity={entity} onSelectEdge={onSelectEdge} />
      </section>
    </div>
  );
}

function NodeBody({ node, edges, entity, onSelectEdge }: { node: GNode; edges: GEdge[]; entity: (id: string) => EntityRef; onSelectEdge: (id: string) => void }) {
  const touching = edges.filter((e) => (e.from === node.id || e.to === node.id) && e.kind !== "ghost");
  return (
    <div className="space-y-5">
      <ul className="divide-y divide-rule border-y border-rule">
        {touching.map((e) => (
          <li key={e.id} className="py-2.5">
            <button onClick={() => onSelectEdge(e.id)} className="w-full text-left">
              <RelLine from={e.from} rel={e.rel} to={e.to} entity={entity} kind={e.kind} />
              <span className="mt-0.5 block font-mono text-2xs text-ink-2">
                {e.kind === "missing" ? "not established" : `${e.evidence.length} source${e.evidence.length === 1 ? "" : "s"}${e.kind === "retired" ? " · retired" : ""}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {node.role !== "missing" && (
        <Link href={`/entities/${encodeURIComponent(node.id)}`} className="btn">
          Open full profile →
        </Link>
      )}
    </div>
  );
}

export function EvidencePanel(props: Props) {
  const { edge, node, citation, entity, onClose } = props;
  const reduced = useReducedMotion();
  const open = !!(edge || node || citation);
  const src = citation ? props.sources.find((x) => x.id === citation.source_id) : undefined;
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          key="panel"
          aria-label={edge ? "Evidence" : citation ? "Quoted passage" : "Entity"}
          initial={reduced ? false : { x: 24, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { x: 24, opacity: 0 }}
          transition={PANEL}
          className="flex h-full w-full shrink-0 sm:w-[400px] flex-col border-l border-rule bg-raised max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:z-30 xl:w-[440px]"
        >
          <header className="flex items-start justify-between gap-3 border-b border-rule px-5 py-4">
            <div className="min-w-0">
              <p className="eyebrow mb-1.5">{edge ? (edge.kind === "missing" ? "Missing hop" : "Evidence") : citation ? "Passage" : TYPE_LABEL[node!.type]}</p>
              {edge ? (
                <RelLine from={edge.from} rel={edge.rel} to={edge.to} entity={entity} kind={edge.kind} />
              ) : citation ? (
                <h2 className="font-serif text-lg leading-snug text-ink">{src?.title ?? citation.source_id}</h2>
              ) : (
                <h2 className="flex items-center gap-2 font-serif text-xl text-ink">
                  <NodeGlyph type={node!.type} size={14} />
                  {node!.name}
                </h2>
              )}
            </div>
            <button onClick={onClose} className="btn-quiet -mr-1.5 shrink-0" aria-label="Close panel">
              Close
            </button>
          </header>
          <motion.div
            key={edge?.id ?? (citation ? `cite-${citation.id}` : node?.id)}
            initial={reduced ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={PANEL}
            className="min-h-0 flex-1 overflow-y-auto px-5 py-5"
          >
            {edge ? (
              <EdgeBody {...props} edge={edge} />
            ) : citation ? (
              <CitationBody citation={citation} sources={props.sources} edges={props.edges} entity={entity} onSelectEdge={props.onSelectEdge} />
            ) : (
              <NodeBody node={node!} edges={props.edges} entity={entity} onSelectEdge={props.onSelectEdge} />
            )}
          </motion.div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
