"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { SourceDoc } from "@/lib/types";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/States";

export default function SourcesPage() {
  const [rows, setRows] = useState<SourceDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [publisher, setPublisher] = useState("all");
  const [q, setQ] = useState("");
  const load = () => {
    setError(null);
    setRows(null);
    api.sources().then(setRows).catch((e) => setError(String(e)));
  };
  useEffect(load, []);
  const publishers = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.publisher))).sort(), [rows]);
  const shown = (rows ?? []).filter((r) => (publisher === "all" || r.publisher === publisher) && (!q || r.title.toLowerCase().includes(q.toLowerCase())));
  const totalFacts = (rows ?? []).reduce((n, r) => n + r.facts.length, 0);

  return (
    <div className="px-4 sm:px-6 lg:px-10 pb-20 pt-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-1.5">Sources</p>
          <h1 className="font-serif text-[1.625rem] sm:text-[2rem] leading-tight text-ink">What the graph is built from</h1>
          {rows && (
            <p className="mt-1 font-mono text-[0.75rem] text-ink-2">
              {rows.length} sources · {totalFacts} facts extracted
            </p>
          )}
        </div>
        <div className="flex w-full gap-3 sm:w-auto">
          <select value={publisher} onChange={(e) => setPublisher(e.target.value)} aria-label="Publisher" className="field h-9">
            <option value="all">All publishers</option>
            {publishers.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title" aria-label="Filter sources by title" className="field min-w-0 flex-1 sm:w-60 sm:flex-none" />
        </div>
      </header>
      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <LoadingRows rows={6} label="Loading sources" />}
      {rows && rows.length === 0 && (
        <EmptyState title="No sources yet.">
          Add articles, PDFs or a feed in <Link className="underline" href="/ingestion">Ingestion</Link>.
        </EmptyState>
      )}
      {rows && rows.length > 0 && shown.length === 0 && <EmptyState title="Nothing matches." />}
      {shown.length > 0 && (
        <ol className="divide-y divide-rule border-y border-rule">
          {shown.map((s) => (
            <li key={s.id}>
              <Link href={`/sources/${encodeURIComponent(s.id)}`} className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1 py-4 sm:grid-cols-[110px_minmax(0,1fr)_auto]">
                <span className="col-span-2 font-mono text-[0.75rem] text-ink-2 sm:col-span-1">{fmtDate(s.published_at)}</span>
                <span className="min-w-0">
                  <span className="block font-serif text-[1.125rem] text-ink group-hover:underline decoration-rule underline-offset-4">{s.title}</span>
                  <span className="mt-0.5 block text-[0.8125rem] text-ink-2">{s.publisher}</span>
                </span>
                <span className="font-mono text-[0.75rem] text-ink">
                  {s.facts.length} fact{s.facts.length === 1 ? "" : "s"}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
