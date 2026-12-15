"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import type { EntityRef, EntityType } from "@/lib/types";
import { api } from "@/lib/api";
import { TYPE_LABEL } from "@/lib/format";
import { NodeGlyph } from "@/components/ui/NodeGlyph";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/States";

type Row = EntityRef & { facts: number; summary?: string };

export default function EntitiesPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<EntityType | "all">("all");
  const [q, setQ] = useState("");

  const load = () => {
    setError(null);
    setRows(null);
    api.listEntities().then(setRows).catch((e) => setError(String(e)));
  };
  useEffect(load, []);

  const counts = useMemo(() => {
    const c: Partial<Record<EntityType, number>> = {};
    rows?.forEach((r) => (c[r.type] = (c[r.type] ?? 0) + 1));
    return c;
  }, [rows]);

  const shown = (rows ?? [])
    .filter((r) => type === "all" || r.type === type)
    .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.facts - a.facts || a.name.localeCompare(b.name));

  return (
    <div className="px-4 sm:px-6 lg:px-10 pb-20 pt-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-1.5">Entities</p>
          <h1 className="font-serif text-[1.625rem] sm:text-[2rem] leading-tight text-ink">Everyone and everything in the graph</h1>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name" aria-label="Filter entities by name" className="field w-64" />
      </header>

      <div role="tablist" aria-label="Entity type" className="mb-4 flex flex-wrap gap-x-5 border-b border-rule">
        {(["all", "person", "organization", "fund", "event", "location", "product"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={type === t}
            onClick={() => setType(t)}
            className={clsx(
              "-mb-px flex items-center gap-1.5 border-b-2 pb-2 text-[0.875rem] transition-colors",
              type === t ? "border-thread text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t !== "all" && <NodeGlyph type={t} />}
            {t === "all" ? "All" : TYPE_LABEL[t]}
            {rows && <span className="font-mono text-2xs text-ink-2">{t === "all" ? rows.length : counts[t] ?? 0}</span>}
          </button>
        ))}
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <LoadingRows rows={8} label="Loading entities" />}
      {rows && rows.length === 0 && <EmptyState title="No entities yet.">Add sources in Ingestion; entities appear as Clew extracts them.</EmptyState>}
      {rows && rows.length > 0 && shown.length === 0 && <EmptyState title="Nothing matches.">Try another name or type.</EmptyState>}
      {shown.length > 0 && (
        <table className="w-full text-left text-[0.875rem]">
          <thead>
            <tr className="border-b border-rule text-2xs uppercase tracking-[0.08em] text-ink-2">
              <th className="py-2 pr-4 font-medium">Name</th>
              <th className="hidden py-2 pr-4 font-medium sm:table-cell">Type</th>
              <th className="py-2 pr-4 text-right font-medium">Facts</th>
              <th className="hidden py-2 font-medium md:table-cell">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {shown.map((r) => (
              <tr key={r.id} className="group">
                <td className="py-2.5 pr-4">
                  <Link href={`/entities/${encodeURIComponent(r.id)}`} className="inline-flex items-center gap-2 font-medium text-ink group-hover:underline decoration-rule underline-offset-2">
                    <NodeGlyph type={r.type} />
                    {r.name}
                  </Link>
                  {r.summary && <p className="mt-1 text-[0.8125rem] leading-snug text-ink-2 md:hidden">{r.summary}</p>}
                </td>
                <td className="hidden py-2.5 pr-4 text-ink-2 sm:table-cell">{TYPE_LABEL[r.type]}</td>
                <td className="py-2.5 pr-4 text-right font-mono text-[0.75rem] text-ink">{r.facts}</td>
                <td className="hidden py-2.5 text-ink-2 md:table-cell">{r.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
