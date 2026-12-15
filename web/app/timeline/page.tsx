"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import clsx from "clsx";
import type { DiffResponse, Fact, TimelineResponse } from "@/lib/types";
import { api } from "@/lib/api";
import { entityLookup, fmtDate } from "@/lib/format";
import { factStart, standing } from "@/lib/dates";
import { modelFromFacts, type EdgeKind } from "@/lib/graph";
import { useWorkspace } from "@/lib/workspace";
import { ClewGraph } from "@/components/graph/ClewGraph";
import { Legend } from "@/components/graph/Legend";
import { EvidencePanel, RelLine } from "@/components/evidence/EvidencePanel";
import { Quote } from "@/components/evidence/Quote";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/States";

function Tabs({ tab }: { tab: "scrub" | "diff" }) {
  const router = useRouter();
  return (
    <div role="tablist" aria-label="Timeline view" className="flex gap-6">
      {(
        [
          ["scrub", "Timeline"],
          ["diff", "What changed"],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          role="tab"
          aria-selected={tab === k}
          onClick={() => router.replace(`/timeline${k === "diff" ? "?view=diff" : ""}`)}
          className={clsx("-mb-px border-b-2 pb-2 text-[0.9375rem] transition-colors", tab === k ? "border-thread text-ink" : "border-transparent text-ink-2 hover:text-ink")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────── Scrubber ───────────────────────── */

function Scrubber({ data }: { data: TimelineResponse }) {
  const { dateMode, setDateMode } = useWorkspace();
  const dates = useMemo(() => {
    const ds = Array.from(new Set(data.events.map((e) => (dateMode === "known_at" ? data.facts.find((f) => f.id === e.fact_id)!.published_at : e.date)))).sort();
    return ds;
  }, [data, dateMode]);
  const [idx, setIdx] = useState(dates.length - 1);
  const prev = useRef<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  useEffect(() => setIdx(dates.length - 1), [dates.length]);
  const date = dates[Math.max(0, Math.min(idx, dates.length - 1))];
  const entity = useMemo(() => entityLookup(data.entities), [data]);

  const { model, changes } = useMemo(() => {
    const before = prev.current;
    const window = (d?: string) => !!d && !!before && (before < date ? d > before && d <= date : d > date && d <= before);
    const visible = data.facts.filter((f) => standing(f, dateMode, date) !== "not_yet");
    const kindOf = (f: Fact): EdgeKind => {
      const st = standing(f, dateMode, date);
      if (st === "ended") return "retired";
      const started = dateMode === "known_at" ? f.published_at : factStart(f);
      if (window(started)) return data.facts.some((x) => x.superseded_by === f.id) ? "revised" : "added";
      return "direct";
    };
    const active = new Set(visible.filter((f) => standing(f, dateMode, date) === "holds").flatMap((f) => [f.from, f.to]));
    const m = modelFromFacts(visible, data.entities, {
      kindOf,
      allNodes: data.entities,
      roleOf: (id) => (active.has(id) ? "focus" : visible.some((f) => f.from === id || f.to === id) ? "context" : "dormant"),
      layout: "fcose",
    });
    const onDate = data.facts
      .map((f) => {
        const start = dateMode === "known_at" ? f.published_at : factStart(f);
        if (start === date) return { f, change: data.facts.some((x) => x.superseded_by === f.id) ? ("revised" as const) : ("added" as const) };
        if (f.valid_to === date) return { f, change: "retired" as const };
        return null;
      })
      .filter(Boolean) as { f: Fact; change: "added" | "revised" | "retired" }[];
    return { model: m, changes: onDate };
  }, [data, date, dateMode]);

  useEffect(() => {
    prev.current = date;
  }, [date]);

  const edge = model.edges.find((e) => e.id === selEdge) ?? null;

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-rule px-4 sm:px-8 py-4">
          <div className="flex flex-wrap items-center gap-4">
            <div role="radiogroup" aria-label="Read the graph" className="flex h-8 overflow-hidden rounded border border-rule bg-raised">
              {(["as_of", "known_at"] as const).map((m) => (
                <button key={m} role="radio" aria-checked={dateMode === m} onClick={() => setDateMode(m)} className={clsx("px-2.5 font-mono text-[0.75rem]", dateMode === m ? "bg-ink text-raised" : "text-ink-2 hover:text-ink")}>
                  {m}
                </button>
              ))}
            </div>
            <p className="font-serif text-xl text-ink">
              {dateMode === "as_of" ? "The world on " : "What the corpus knew on "}
              <span className="font-mono text-[1.0625rem]">{fmtDate(date)}</span>
            </p>
            <div className="ml-auto flex gap-1">
              <button className="btn h-7" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx <= 0} aria-label="Previous change">
                ← Previous
              </button>
              <button className="btn h-7" onClick={() => setIdx((i) => Math.min(dates.length - 1, i + 1))} disabled={idx >= dates.length - 1} aria-label="Next change">
                Next →
              </button>
            </div>
          </div>
          {/* Scrubber: one tick per date on which something changed */}
          <div className="relative mt-4 pb-5">
            <input
              type="range"
              min={0}
              max={dates.length - 1}
              step={1}
              value={idx}
              onChange={(e) => setIdx(Number(e.target.value))}
              aria-label="Date"
              aria-valuetext={fmtDate(date)}
              className="clew-range w-full"
            />
            <ol aria-hidden className="pointer-events-none absolute inset-x-0 top-5 flex justify-between px-[7px]">
              {dates.map((d, i) => (
                <li key={d} className="relative flex w-0 flex-col items-center">
                  <span className={clsx("h-1.5 w-px", i <= idx ? "bg-ink" : "bg-ink-3")} />
                  {(i === 0 || i === dates.length - 1 || i === idx) && (
                    <span className={clsx("absolute top-2 whitespace-nowrap font-mono text-2xs", i === idx ? "text-ink" : "text-ink-2", i === 0 ? "left-0" : i === dates.length - 1 && "right-0")}>{d}</span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="relative min-h-[360px] flex-1">
          <ClewGraph model={model} selectedEdge={selEdge} onSelectEdge={setSelEdge} ariaLabel={`Graph on ${date}`} />
          <div className="absolute bottom-3 left-3">
            <Legend kinds={["direct", "retired", "ghost"]} />
          </div>
        </div>

        <section aria-label="Changes on this date" className="border-t border-rule px-4 sm:px-8 py-5">
          <p className="eyebrow mb-2">Changed on {fmtDate(date)}</p>
          {changes.length === 0 ? (
            <p className="text-sm text-ink-2">No dated change on this step.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {changes.map(({ f, change }) => (
                <li key={f.id + change} className="flex items-center gap-4 py-2">
                  <span className="w-16 font-mono text-2xs uppercase tracking-[0.08em] text-ink-2">{change}</span>
                  <button onClick={() => setSelEdge(`f:${f.id}`)} className={clsx("text-left", change === "retired" && "line-through decoration-ink-3")}>
                    <RelLine from={f.from} rel={f.rel} to={f.to} entity={entity} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <EvidencePanel edge={edge} node={null} edges={model.edges} sources={data.sources} entity={entity} onSelectEdge={setSelEdge} onSelectNode={() => {}} onClose={() => setSelEdge(null)} />
    </div>
  );
}

/* ───────────────────────── What changed ───────────────────────── */

function Diff({ data }: { data: TimelineResponse }) {
  const all = Array.from(new Set(data.events.map((e) => e.date))).sort();
  const [since, setSince] = useState(all[0] ? addDays(all[0], -1) : "2021-01-01");
  const [until, setUntil] = useState(all[all.length - 1] ?? "2024-12-31");
  const [res, setRes] = useState<DiffResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setRes(null);
    setError(null);
    if (since >= until) return setError("The start date must be before the end date.");
    api.diff(since, until).then((r) => live && setRes(r)).catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [since, until]);

  const entity = useMemo(() => entityLookup(res?.entities ?? data.entities), [res, data]);
  const model = useMemo(() => {
    if (!res) return null;
    const kinds = new Map<string, EdgeKind>();
    res.added.forEach((f) => kinds.set(f.id, "added"));
    res.retired.forEach((f) => kinds.set(f.id, "retired"));
    res.revised.forEach((r) => {
      kinds.set(r.before.id, "retired");
      kinds.set(r.after.id, "revised");
    });
    const facts = [...res.added, ...res.retired, ...res.revised.flatMap((r) => [r.before, r.after])];
    return modelFromFacts(facts, res.entities, { kindOf: (f) => kinds.get(f.id) ?? "direct", layout: "fcose" });
  }, [res]);
  const edge = model?.edges.find((e) => e.id === selEdge) ?? null;
  const total = res ? res.added.length + res.retired.length + res.revised.length : 0;

  const Row = ({ f, label }: { f: Fact; label?: string }) => (
    <li
      onMouseEnter={() => setHover(`f:${f.id}`)}
      onMouseLeave={() => setHover(null)}
      className="py-3"
    >
      <button onClick={() => setSelEdge(`f:${f.id}`)} aria-pressed={selEdge === `f:${f.id}`} className="w-full text-left">
        <span className={clsx(label === "before" && "line-through decoration-ink-3")}>
          <RelLine from={f.from} rel={f.rel} to={f.to} entity={entity} />
        </span>
        <Quote quote={f.quote} phrase={f.phrase} as="p" className="mt-1.5 !text-[0.9375rem] text-ink-2" />
        <span className="mt-1 block font-mono text-2xs text-ink-2">
          {res?.sources.find((s) => s.id === f.source_id)?.publisher} · {f.published_at}
        </span>
      </button>
    </li>
  );

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="grid min-w-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="relative min-h-[420px] border-r border-rule">
          {model && model.nodes.length > 0 && (
            <ClewGraph model={model} selectedEdge={selEdge} onSelectEdge={setSelEdge} emphasis={hover ? [hover] : undefined} ariaLabel="Changes between the two dates" />
          )}
          {model && (
            <div className="absolute bottom-3 left-3">
              <Legend kinds={["direct", "retired", "ghost"]} />
            </div>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto px-6 py-5">
          <fieldset className="mb-5 flex flex-wrap items-end gap-3">
            <legend className="sr-only">Date range</legend>
            <label className="text-2xs text-ink-2">
              Since
              <input type="date" value={since} onChange={(e) => setSince(e.target.value)} className="field mt-1 block h-8 font-mono text-[0.8125rem]" />
            </label>
            <label className="text-2xs text-ink-2">
              Until
              <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="field mt-1 block h-8 font-mono text-[0.8125rem]" />
            </label>
          </fieldset>
          {error && <ErrorState message={error} />}
          {!res && !error && <LoadingRows rows={4} label="Computing changes" />}
          {res && total === 0 && <EmptyState title="Nothing changed in this window.">No facts were added, revised or retired between these dates.</EmptyState>}
          {res && total > 0 && (
            <div className="space-y-7">
              {res.revised.length > 0 && (
                <section>
                  <p className="eyebrow mb-1">Revised · {res.revised.length}</p>
                  <ul className="divide-y divide-rule">
                    {res.revised.map((r) => (
                      <li key={r.after.id} className="py-1">
                        <ul>
                          <Row f={r.before} label="before" />
                          <Row f={r.after} />
                        </ul>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {res.added.length > 0 && (
                <section>
                  <p className="eyebrow mb-1">Added · {res.added.length}</p>
                  <ul className="divide-y divide-rule">{res.added.map((f) => <Row key={f.id} f={f} />)}</ul>
                </section>
              )}
              {res.retired.length > 0 && (
                <section>
                  <p className="eyebrow mb-1">Retired · {res.retired.length}</p>
                  <ul className="divide-y divide-rule">{res.retired.map((f) => <Row key={f.id} f={f} label="before" />)}</ul>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
      {model && res && (
        <EvidencePanel edge={edge} node={null} edges={model.edges} sources={res.sources} entity={entity} onSelectEdge={setSelEdge} onSelectNode={() => {}} onClose={() => setSelEdge(null)} />
      )}
    </div>
  );
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function TimelineInner() {
  const view = useSearchParams().get("view") === "diff" ? "diff" : "scrub";
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setError(null);
    api.timeline().then(setData).catch((e) => setError(String(e)));
  };
  useEffect(load, []);
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-end justify-between gap-x-6 border-b border-rule px-4 pt-5 sm:px-8 sm:pt-6">
        <div>
          <p className="eyebrow mb-1.5">Timeline</p>
          <h1 className="mb-3 font-serif text-[1.375rem] leading-tight sm:text-[1.75rem] text-ink">{view === "diff" ? "What changed between two dates" : "How the graph moved over time"}</h1>
        </div>
        <Tabs tab={view} />
      </header>
      {error && <div className="p-8"><ErrorState message={error} onRetry={load} /></div>}
      {!data && !error && <div className="p-8"><LoadingRows rows={5} label="Loading timeline" /></div>}
      {data && data.events.length === 0 && <div className="p-8"><EmptyState title="No dated facts yet.">The timeline fills in as sources with dates are ingested.</EmptyState></div>}
      {data && data.events.length > 0 && (view === "diff" ? <Diff data={data} /> : <Scrubber data={data} />)}
    </div>
  );
}

export default function TimelinePage() {
  return (
    <Suspense>
      <TimelineInner />
    </Suspense>
  );
}
