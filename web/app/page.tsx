"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AskResponse, DiffResponse, SourceDoc } from "@/lib/types";
import { api, USE_MOCKS } from "@/lib/api";
import { entityLookup, fmtDate } from "@/lib/format";
import { useWorkspace } from "@/lib/workspace";
import { StatusBadge } from "@/components/thread/Thread";
import { RelLine } from "@/components/evidence/EvidencePanel";
import { ErrorState, LoadingRows } from "@/components/ui/States";
import { SAMPLE_QUESTIONS } from "@/mocks";

export default function Overview() {
  const { workspace } = useWorkspace();
  const [sources, setSources] = useState<SourceDoc[] | null>(null);
  const [changes, setChanges] = useState<DiffResponse | null>(null);
  const [recent, setRecent] = useState<AskResponse[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .sources()
      .then(async (s) => {
        setSources(s);
        const latest = s[0]?.published_at;
        if (latest) {
          const d = new Date(latest + "T00:00:00Z");
          d.setUTCMonth(d.getUTCMonth() - 6);
          setChanges(await api.diff(d.toISOString().slice(0, 10), latest));
        }
      })
      .catch((e) => setError(String(e)));
    // Recent investigations: in sample mode, the sample questions; with the API, its history endpoint would go here.
    if (USE_MOCKS) Promise.all(SAMPLE_QUESTIONS.map((q) => api.ask({ question: q }))).then(setRecent).catch(() => setRecent([]));
    else setRecent([]);
  }, []);

  const entity = useMemo(() => entityLookup(changes?.entities), [changes]);
  const facts = (sources ?? []).reduce((n, s) => n + s.facts.length, 0);
  const publishers = new Set((sources ?? []).map((s) => s.publisher)).size;

  return (
    <div className="px-4 sm:px-6 lg:px-10 pb-20 pt-8">
      <header className="grid grid-cols-1 gap-6 border-b border-rule pb-7 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <p className="eyebrow mb-2">Workspace</p>
          <h1 className="font-serif text-[1.875rem] sm:text-[2.5rem] leading-tight text-ink">{workspace?.name ?? "—"}</h1>
          <p className="mt-2 max-w-[60ch] text-[0.9375rem] text-ink-2">
            Ask a question, follow the thread, check the sentence. When the sources run out, Clew says so.
          </p>
        </div>
        {sources && (
          <dl className="flex gap-6 self-start sm:gap-10 lg:self-end font-mono text-[0.75rem]">
            <div><dt className="text-ink-2">sources</dt><dd className="text-2xl text-ink">{sources.length}</dd></div>
            <div><dt className="text-ink-2">publishers</dt><dd className="text-2xl text-ink">{publishers}</dd></div>
            <div><dt className="text-ink-2">facts</dt><dd className="text-2xl text-ink">{facts}</dd></div>
          </dl>
        )}
      </header>
      {error && <div className="mt-6"><ErrorState message={error} /></div>}

      <div className="mt-8 grid grid-cols-1 gap-12 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section aria-label="Recent investigations">
          <div className="mb-3 flex items-baseline justify-between">
            <p className="eyebrow">{USE_MOCKS ? "Investigations · sample" : "Recent investigations"}</p>
            <Link href="/ask" className="text-[0.8125rem] text-ink-2 hover:text-ink">New question →</Link>
          </div>
          {!recent && <LoadingRows rows={4} />}
          {recent && recent.length === 0 && <p className="text-sm text-ink-2">No investigations yet. <Link href="/ask" className="underline">Ask Clew</Link>.</p>}
          {recent && recent.length > 0 && (
            <ol className="divide-y divide-rule border-y border-rule">
              {recent.map((r) => (
                <li key={r.question}>
                  <Link href={`/ask?q=${encodeURIComponent(r.question ?? "")}`} className="group block py-4">
                    <span className="flex items-center gap-3">
                      <StatusBadge status={r.status} />
                      <span className="font-mono text-2xs text-ink-2">{r.route}</span>
                    </span>
                    <span className="mt-2 block font-serif text-[1.1875rem] leading-snug text-ink group-hover:underline decoration-rule underline-offset-4">{r.question}</span>
                    {r.status !== "refused" ? (
                      <span className="mt-1 line-clamp-2 block text-[0.875rem] text-ink-2">{r.answer}</span>
                    ) : (
                      <span className="mt-1 block text-[0.875rem] text-ink-2">Missing: <span className="rel">{r.missing?.[0]?.rel}</span></span>
                    )}
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>

        <div className="space-y-10">
          <section aria-label="Recent changes">
            <div className="mb-3 flex items-baseline justify-between">
              <p className="eyebrow">Changed in the last six months of coverage</p>
              <Link href="/timeline?view=diff" className="text-[0.8125rem] text-ink-2 hover:text-ink">What changed →</Link>
            </div>
            {!changes && !error && <LoadingRows rows={3} />}
            {changes && (
              <ul className="divide-y divide-rule border-y border-rule">
                {[
                  ...changes.revised.map((r) => ({ k: "revised", f: r.after, before: r.before })),
                  ...changes.added.map((f) => ({ k: "added", f, before: undefined })),
                  ...changes.retired.map((f) => ({ k: "retired", f, before: undefined })),
                ]
                  .slice(0, 6)
                  .map(({ k, f, before }) => (
                    <li key={k + f.id} className="py-2.5">
                      <p className="mb-1 font-mono text-2xs uppercase tracking-[0.08em] text-ink-2">
                        {k} · {fmtDate(f.valid_from ?? f.published_at)}
                      </p>
                      {before && (
                        <p className="text-ink-2 line-through decoration-ink-3"><RelLine from={before.from} rel={before.rel} to={before.to} entity={entity} /></p>
                      )}
                      <RelLine from={f.from} rel={f.rel} to={f.to} entity={entity} />
                    </li>
                  ))}
              </ul>
            )}
          </section>

          <section aria-label="Latest sources">
            <div className="mb-3 flex items-baseline justify-between">
              <p className="eyebrow">Latest sources</p>
              <Link href="/sources" className="text-[0.8125rem] text-ink-2 hover:text-ink">All sources →</Link>
            </div>
            {!sources && <LoadingRows rows={3} />}
            <ul className="divide-y divide-rule border-y border-rule">
              {(sources ?? []).slice(0, 4).map((s) => (
                <li key={s.id} className="py-2.5">
                  <Link href={`/sources/${encodeURIComponent(s.id)}`} className="group block">
                    <span className="font-serif text-[1rem] text-ink group-hover:underline decoration-rule underline-offset-2">{s.title}</span>
                    <span className="block text-[0.8125rem] text-ink-2">{s.publisher} · <span className="font-mono text-2xs">{s.published_at}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
