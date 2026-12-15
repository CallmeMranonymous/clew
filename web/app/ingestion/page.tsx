"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import type { IngestJob, IngestStatus } from "@/lib/types";
import { api, USE_MOCKS } from "@/lib/api";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/States";

const STAGES: IngestStatus[] = ["queued", "fetching", "extracting", "resolving", "done"];

function StatusCell({ job }: { job: IngestJob }) {
  if (job.status === "failed")
    return (
      <span className="text-[0.8125rem]">
        <span className="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ink">failed</span>
        {job.error && <span className="block text-2xs text-ink-2">{job.error}</span>}
      </span>
    );
  const at = STAGES.indexOf(job.status);
  return (
    <span className="flex items-center gap-2" aria-label={`Status: ${job.status}`}>
      <span aria-hidden className="flex items-center">
        {STAGES.map((s, i) => (
          <span key={s} className="flex items-center">
            {i > 0 && <span className={clsx("h-px w-3", i <= at ? "bg-ink" : "border-t border-dashed border-ink-3")} />}
            <span className={clsx("h-1.5 w-1.5 rounded-full border", i <= at ? "border-ink bg-ink" : "border-ink-3 bg-surface")} />
          </span>
        ))}
      </span>
      <span className="font-mono text-[0.75rem] text-ink">{job.status}</span>
    </span>
  );
}

export default function IngestionPage() {
  const [jobs, setJobs] = useState<IngestJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [rss, setRss] = useState("");
  const [url, setUrl] = useState("");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [ingestOff, setIngestOff] = useState(false);

  const load = () => {
    setError(null);
    api.ingestJobs().then(setJobs).catch((e) => setError(String(e)));
  };
  useEffect(load, []);
  useEffect(() => {
    api.health().then((h) => setIngestOff(h.ingest_enabled === false)).catch(() => {});
  }, []);

  const submit = async (input: { files?: File[]; rss?: string; url?: string }) => {
    setBusy(true);
    setSubmitError(null);
    try {
      const created = await api.ingest(input);
      setJobs((j) => [...created, ...(j ?? [])]);
      setRss("");
      setUrl("");
    } catch (e) {
      setSubmitError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const done = (jobs ?? []).filter((j) => j.status === "done");
  const facts = done.reduce((n, j) => n + (j.facts_extracted ?? 0), 0);

  return (
    <div className="px-4 sm:px-6 lg:px-10 pb-20 pt-8">
      <header className="mb-8">
        <p className="eyebrow mb-1.5">Ingestion</p>
        <h1 className="font-serif text-[1.625rem] sm:text-[2rem] leading-tight text-ink">Add sources</h1>
        <p className="mt-1 max-w-[64ch] text-[0.9375rem] text-ink-2">
          Every fact Clew extracts keeps the source id and the sentence it came from. Nothing enters the graph without one.
        </p>
      </header>

      {ingestOff && (
        <p role="status" className="mb-6 max-w-[72ch] border-l-2 border-ink-2 pl-3 text-[0.9375rem] leading-relaxed text-ink-2">
          <span className="font-medium text-ink">This is a read-only public demo.</span> Adding sources is turned off here, so the graph
          stays exactly as benchmarked. Run Clew locally to ingest your own articles, feeds and PDFs.
        </p>
      )}

      <fieldset disabled={ingestOff} className={clsx("grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_380px]", ingestOff && "opacity-60")}>
        <section aria-label="Upload">
          <div
            onDragOver={(e) => (e.preventDefault(), setDrag(true))}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (ingestOff) return;
              const files = Array.from(e.dataTransfer.files);
              if (files.length) submit({ files });
            }}
            className={clsx("flex flex-col items-start gap-3 rounded border border-dashed px-6 py-8 transition-colors", drag ? "border-ink bg-raised" : "border-ink-3")}
          >
            <p className="font-serif text-xl text-ink">Drop articles or PDFs here</p>
            <p className="text-[0.8125rem] text-ink-2">PDF, HTML, Markdown or plain text. Each file becomes one source.</p>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".pdf,.html,.htm,.md,.txt"
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length) submit({ files });
                e.target.value = "";
              }}
            />
            <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
              Choose files
            </button>
          </div>
          {USE_MOCKS && (
            <p className="mt-2 text-2xs text-ink-2">Sample mode: uploads are listed as queued but not processed. Connect the Clew API to extract facts.</p>
          )}
          {submitError && <div className="mt-3"><ErrorState message={submitError} /></div>}
        </section>

        <section aria-label="Feeds and links" className="space-y-6">
          <form onSubmit={(e) => (e.preventDefault(), rss.trim() && submit({ rss: rss.trim() }))}>
            <label className="text-2xs text-ink-2" htmlFor="rss">RSS or Atom feed</label>
            <div className="mt-1 flex gap-2">
              <input id="rss" value={rss} onChange={(e) => setRss(e.target.value)} type="url" placeholder="https://…/feed.xml" className="field flex-1 font-mono text-[0.8125rem]" />
              <button className="btn" disabled={!rss.trim() || busy}>Add feed</button>
            </div>
          </form>
          <form onSubmit={(e) => (e.preventDefault(), url.trim() && submit({ url: url.trim() }))}>
            <label className="text-2xs text-ink-2" htmlFor="url">Single article URL</label>
            <div className="mt-1 flex gap-2">
              <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} type="url" placeholder="https://…" className="field flex-1 font-mono text-[0.8125rem]" />
              <button className="btn" disabled={!url.trim() || busy}>Add</button>
            </div>
          </form>
        </section>
      </fieldset>

      <section aria-label="Ingestion jobs" className="mt-12">
        <div className="mb-3 flex items-baseline justify-between">
          <p className="eyebrow">Sources and status</p>
          {jobs && (
            <p className="font-mono text-[0.75rem] text-ink-2">
              {done.length} done · {facts} facts extracted
            </p>
          )}
        </div>
        {error && <ErrorState message={error} onRetry={load} />}
        {!jobs && !error && <LoadingRows rows={5} label="Loading jobs" />}
        {jobs && jobs.length === 0 && <EmptyState title="Nothing ingested yet.">Upload a file or add a feed above.</EmptyState>}
        {jobs && jobs.length > 0 && (
          <div className="overflow-x-auto">
          <table className="w-full text-left text-[0.875rem]">
            <thead>
              <tr className="border-b border-rule text-2xs uppercase tracking-[0.08em] text-ink-2">
                <th className="py-2 pr-4 font-medium">Source</th>
                <th className="hidden py-2 pr-4 font-medium sm:table-cell">Kind</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 text-right font-medium">Facts</th>
                <th className="hidden py-2 text-right font-medium md:table-cell">Entities</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="max-w-[150px] truncate py-2.5 sm:max-w-[260px] lg:max-w-[460px] pr-4 text-ink">{j.label}</td>
                  <td className="hidden py-2.5 pr-4 font-mono text-[0.75rem] text-ink-2 sm:table-cell">{j.kind}</td>
                  <td className="py-2.5 pr-4"><StatusCell job={j} /></td>
                  <td className="py-2.5 pr-4 text-right font-mono text-[0.75rem]">{j.facts_extracted ?? "—"}</td>
                  <td className="hidden py-2.5 text-right font-mono text-[0.75rem] md:table-cell">{j.entities_found ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  );
}
