"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import clsx from "clsx";
import type { EntityRef, SourceDoc } from "@/lib/types";
import { api } from "@/lib/api";
import { entityLookup, fmtDate } from "@/lib/format";
import { RelLine } from "@/components/evidence/EvidencePanel";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/States";

/** Splits the body into runs, marking each fact's supporting phrase (or sentence). */
const CITED = "__cited";

/** A cited span from the URL (?start=&end=), kept only when it lies inside the body. */
function citedSpan(body: string, start: string | null, end: string | null) {
  const a = Number(start);
  const b = Number(end);
  if (start == null || end == null || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > body.length || a >= b) return null;
  return { start: a, end: b };
}

function annotate(body: string, spans: { id: string; text: string }[], cited: { start: number; end: number } | null) {
  const marks: { start: number; end: number; ids: string[] }[] = cited ? [{ ...cited, ids: [CITED] }] : [];
  for (const s of spans) {
    const i = body.indexOf(s.text);
    if (i < 0) continue;
    marks.push({ start: i, end: i + s.text.length, ids: [s.id] });
  }
  const cuts = Array.from(new Set([0, body.length, ...marks.flatMap((m) => [m.start, m.end])])).sort((a, b) => a - b);
  const runs: { text: string; ids: string[] }[] = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const [a, b] = [cuts[k], cuts[k + 1]];
    runs.push({ text: body.slice(a, b), ids: marks.filter((m) => m.start <= a && m.end >= b).flatMap((m) => m.ids) });
  }
  return runs;
}

export default function SourcePage() {
  return (
    <Suspense>
      <SourceView />
    </Suspense>
  );
}

function SourceView() {
  const { id: raw } = useParams<{ id: string }>();
  const search = useSearchParams();
  const citedRef = useRef<HTMLElement | null>(null);
  const id = decodeURIComponent(raw);
  const [doc, setDoc] = useState<SourceDoc | null | undefined>(undefined);
  const [ents, setEnts] = useState<EntityRef[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);

  const load = () => {
    setDoc(undefined);
    setError(null);
    api
      .source(id)
      .then(async (d) => {
        setDoc(d);
        if (d) {
          const n = await api.neighbourhood(Array.from(new Set(d.facts.flatMap((f) => [f.from, f.to]))));
          setEnts(n.entities);
        }
      })
      .catch((e) => setError(String(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id]);

  const entity = useMemo(() => entityLookup(ents), [ents]);
  const cited = useMemo(() => (doc ? citedSpan(doc.body, search.get("start"), search.get("end")) : null), [doc, search]);
  const runs = useMemo(() => (doc ? annotate(doc.body, doc.facts.map((f) => ({ id: f.id, text: f.phrase ?? f.quote })), cited) : []), [doc, cited]);
  useEffect(() => {
    if (cited) citedRef.current?.scrollIntoView({ block: "center" });
  }, [cited, runs]);
  const firstCited = runs.findIndex((r) => r.ids.includes(CITED));

  if (error) return <div className="px-4 sm:px-6 lg:px-10 py-10"><ErrorState message={error} onRetry={load} /></div>;
  if (doc === undefined) return <div className="px-4 sm:px-6 lg:px-10 py-10"><LoadingRows rows={6} label="Loading source" /></div>;
  if (doc === null)
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-10">
        <EmptyState title="Source not found.">
          <span className="font-mono text-[0.75rem]">{id}</span> is not in this workspace. <Link href="/sources" className="underline">All sources</Link>.
        </EmptyState>
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-12 px-4 sm:px-6 lg:px-10 pb-20 pt-8 xl:grid-cols-[minmax(0,1fr)_420px]">
      <article>
        <p className="eyebrow mb-2">
          <Link href="/sources" className="hover:text-ink">Sources</Link> / {doc.publisher}
        </p>
        <h1 className="max-w-[30ch] font-serif text-[2.25rem] leading-tight text-ink">{doc.title}</h1>
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[0.8125rem]">
          <div className="flex gap-2"><dt className="text-ink-2">Publisher</dt><dd className="text-ink">{doc.publisher}</dd></div>
          <div className="flex gap-2"><dt className="text-ink-2">Published</dt><dd className="font-mono text-[0.75rem] text-ink">{fmtDate(doc.published_at)}</dd></div>
          {doc.url && (
            <div className="flex gap-2"><dt className="text-ink-2">Link</dt><dd><a href={doc.url} target="_blank" rel="noreferrer" className="text-ink underline decoration-rule underline-offset-2">{new URL(doc.url).host}</a></dd></div>
          )}
          <div className="flex gap-2"><dt className="text-ink-2">Source id</dt><dd className="font-mono text-[0.6875rem] text-ink-2">{doc.id}</dd></div>
        </dl>
        <div className="mt-8 max-w-[64ch] border-t border-rule pt-6">
          <p className="font-serif text-[1.1875rem] leading-[1.75] text-ink">
            {runs.map((r, i) => {
              const isCited = r.ids.includes(CITED);
              const factIds = r.ids.filter((x) => x !== CITED);
              if (isCited)
                return (
                  <mark key={i} ref={i === firstCited ? citedRef : undefined} data-cited className={clsx("bg-sunken text-ink underline decoration-ink decoration-1 underline-offset-4 [box-decoration-break:clone]", factIds.length && "bg-thread-wash")}>
                    {r.text}
                  </mark>
                );
              return factIds.length ? (
                <mark
                  key={i}
                  onMouseEnter={() => setActive(r.ids[0])}
                  onMouseLeave={() => setActive(null)}
                  className={clsx("px-0.5 text-ink transition-colors [box-decoration-break:clone]", r.ids.includes(active ?? "") ? "bg-thread-wash underline decoration-thread decoration-2 underline-offset-4" : "bg-thread-wash")}
                >
                  {r.text}
                </mark>
              ) : (
                <span key={i}>{r.text}</span>
              );
            })}
          </p>
          <p className="mt-6 text-2xs text-ink-2">
            Highlighted passages are the exact text each extracted fact cites.
            {cited && " The underlined passage is the one quoted in the answer you came from."}
          </p>
        </div>
      </article>

      <aside aria-label="Facts extracted from this source">
        <p className="eyebrow mb-3">Extracted facts · {doc.facts.length}</p>
        {doc.facts.length === 0 ? (
          <EmptyState title="No facts extracted.">Clew found no relationship this source states outright.</EmptyState>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {doc.facts.map((f) => (
              <li
                key={f.id}
                onMouseEnter={() => setActive(f.id)}
                onMouseLeave={() => setActive(null)}
                className={clsx("px-2 py-3 transition-colors", active === f.id && "bg-raised")}
              >
                <span className={clsx(f.status === "retired" && "text-ink-2 line-through decoration-ink-3")}>
                  <RelLine from={f.from} rel={f.rel} to={f.to} entity={entity} />
                </span>
                <p className="mt-1 font-mono text-2xs text-ink-2">
                  {f.valid_from ? `from ${fmtDate(f.valid_from)}` : "undated"}
                  {f.status === "retired" && <> · retired {fmtDate(f.valid_to)}</>}
                  {" · "}
                  <Link className="hover:text-ink hover:underline" href={`/entities/${encodeURIComponent(f.from)}`}>open {entity(f.from).name}</Link>
                </p>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
