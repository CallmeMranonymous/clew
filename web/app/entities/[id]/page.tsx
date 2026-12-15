"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import clsx from "clsx";
import type { EntityProfile, Fact } from "@/lib/types";
import { api } from "@/lib/api";
import { entityLookup, fmtDate, TYPE_LABEL } from "@/lib/format";
import { factStart, standing } from "@/lib/dates";
import { useWorkspace } from "@/lib/workspace";
import { NodeGlyph } from "@/components/ui/NodeGlyph";
import { Quote } from "@/components/evidence/Quote";
import { Neighbourhood } from "@/components/graph/Neighbourhood";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui/States";

function FactRow({
  f,
  me,
  entity,
  open,
  onToggle,
  state,
  replacedBy,
}: {
  f: Fact;
  me: string;
  entity: (id: string) => { name: string; type: import("@/lib/types").EntityType; id: string };
  open: boolean;
  onToggle: () => void;
  state: ReturnType<typeof standing>;
  replacedBy?: Fact;
}) {
  const outgoing = f.from === me;
  const other = entity(outgoing ? f.to : f.from);
  const retired = f.status === "retired";
  return (
    <li className={clsx("py-2.5", retired && "pl-5")}>
      <div className="flex items-start gap-3">
        {retired && <span aria-hidden className="-ml-5 mt-[0.7rem] w-4 shrink-0 border-t border-dashed border-ink-3" />}
        <button onClick={onToggle} aria-expanded={open} className="group flex min-w-0 flex-1 items-baseline gap-2 text-left">
          <span className={clsx("font-mono text-[0.75rem] text-ink-2", retired && "line-through decoration-ink-3")}>{outgoing ? "→" : "←"}</span>
          <Link
            href={`/entities/${encodeURIComponent(other.id)}`}
            onClick={(e) => e.stopPropagation()}
            className={clsx(
              "inline-flex items-center gap-1.5 text-[0.9375rem] font-medium hover:underline decoration-rule underline-offset-2",
              retired || state !== "holds" ? "text-ink-2" : "text-ink",
              retired && "line-through decoration-ink-3",
            )}
          >
            <NodeGlyph type={other.type} />
            {other.name}
          </Link>
          {retired && <span className="font-mono text-2xs text-ink-2">retired {fmtDate(f.valid_to)}</span>}
          {!retired && state === "not_yet" && <span className="font-mono text-2xs text-ink-2">not yet on this date</span>}
          {!retired && state === "ended" && <span className="font-mono text-2xs text-ink-2">ended</span>}
          <span className="ml-auto shrink-0 font-mono text-2xs text-ink-2 group-hover:text-ink">
            {f.valid_from ? fmtDate(f.valid_from) : <span title="No source gives a start date">undated</span>} · source {open ? "▴" : "▾"}
          </span>
        </button>
      </div>
      {retired && replacedBy && (
        <p className="mt-1 text-[0.8125rem] text-ink-2">
          Replaced by {entity(replacedBy.from).name} <span className="rel">{replacedBy.rel}</span> {entity(replacedBy.to).name}
        </p>
      )}
      {open && (
        <div className="mt-2.5 border-l border-rule pl-4">
          <Quote quote={f.quote} phrase={f.phrase} as="p" className="!text-[1rem]" />
          <p className="mt-1.5 font-mono text-2xs text-ink-2">
            {fmtDate(f.published_at)} ·{" "}
            <Link className="hover:text-ink hover:underline" href={`/sources/${encodeURIComponent(f.source_id)}`}>
              {f.source_id}
            </Link>
          </p>
        </div>
      )}
    </li>
  );
}

export default function EntityPage() {
  const { id: raw } = useParams<{ id: string }>();
  const id = decodeURIComponent(raw);
  const { dateMode, date, dateParams } = useWorkspace();
  const [profile, setProfile] = useState<EntityProfile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = () => {
    setProfile(undefined);
    setError(null);
    api.entity(id, dateParams).then(setProfile).catch((e) => setError(String(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id, date, dateMode]);

  const entity = useMemo(() => entityLookup(profile ? [profile.entity, ...profile.neighbours] : []), [profile]);

  const groups = useMemo(() => {
    if (!profile) return [];
    const m = new Map<string, Fact[]>();
    for (const f of profile.facts) m.set(f.rel, [...(m.get(f.rel) ?? []), f]);
    // Within a group: active facts first; each retired fact directly after the fact that replaced it.
    return [...m.entries()].map(([rel, facts]) => {
      const active = facts.filter((f) => f.status === "active");
      const retired = facts.filter((f) => f.status === "retired");
      const ordered: Fact[] = [];
      for (const a of active) {
        ordered.push(a);
        ordered.push(...retired.filter((r) => r.superseded_by === a.id));
      }
      ordered.push(...retired.filter((r) => !ordered.includes(r)));
      return { rel, facts: ordered };
    });
  }, [profile]);

  if (error) return <div className="px-4 sm:px-6 lg:px-10 py-10"><ErrorState message={error} onRetry={load} /></div>;
  if (profile === undefined)
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-10">
        <span className="mb-6 block h-8 w-72 rounded-sm bg-sunken" />
        <LoadingRows rows={6} label="Loading entity" />
      </div>
    );
  if (profile === null)
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-10">
        <EmptyState title="No entity with this id.">
          <span className="font-mono text-[0.75rem]">{id}</span> is not in this workspace&apos;s graph. <Link href="/entities" className="underline">Browse entities</Link>.
        </EmptyState>
      </div>
    );

  const e = profile.entity;
  const timeline = [...profile.facts].sort((a, b) => factStart(a).localeCompare(factStart(b)));
  const retiredCount = profile.facts.filter((f) => f.status === "retired").length;

  return (
    <div className="px-4 sm:px-6 lg:px-10 pb-20 pt-8">
      <header className="grid grid-cols-1 gap-6 border-b border-rule pb-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <p className="eyebrow mb-2 flex items-center gap-2">
            <NodeGlyph type={e.type} />
            {TYPE_LABEL[e.type]}
          </p>
          <h1 className="font-serif text-[1.875rem] sm:text-[2.5rem] leading-tight text-ink">{e.name}</h1>
          {e.summary && <p className="mt-2 max-w-[60ch] text-[0.9375rem] leading-relaxed text-ink-2">{e.summary}</p>}
          <p className="mt-3 font-mono text-[0.6875rem] text-ink-2">
            {e.id}
            {e.aliases.length > 0 && <> · also: {e.aliases.join(", ")}</>}
          </p>
        </div>
        <dl className="flex gap-6 self-start sm:gap-8 lg:self-end font-mono text-[0.75rem]">
          <div>
            <dt className="text-ink-2">facts</dt>
            <dd className="text-lg text-ink">{profile.facts.length}</dd>
          </div>
          <div>
            <dt className="text-ink-2">retired</dt>
            <dd className="text-lg text-ink">{retiredCount}</dd>
          </div>
          <div>
            <dt className="text-ink-2">sources</dt>
            <dd className="text-lg text-ink">{profile.sources.length}</dd>
          </div>
        </dl>
      </header>

      {date && (
        <p className="mt-4 border-l-2 border-thread pl-3 text-[0.8125rem] text-ink-2">
          Read <span className="font-mono text-ink">{dateMode}</span> <span className="font-mono text-ink">{date}</span>: facts that did not hold
          {dateMode === "known_at" ? " or were not yet published" : ""} on that date are marked.
        </p>
      )}

      <div className="mt-8 grid grid-cols-1 gap-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        <section aria-label="Connections">
          <p className="eyebrow mb-3">Connections, by relation</p>
          {groups.length === 0 ? (
            <EmptyState title="No connections yet.">No source has linked this entity to another.</EmptyState>
          ) : (
            <div className="space-y-7">
              {groups.map((g) => (
                <div key={g.rel}>
                  <h3 className="rel mb-1 border-b border-rule pb-1.5 text-ink">{g.rel}</h3>
                  <ul className="divide-y divide-rule">
                    {g.facts.map((f) => (
                      <FactRow
                        key={f.id}
                        f={f}
                        me={e.id}
                        entity={entity}
                        open={open === f.id}
                        onToggle={() => setOpen(open === f.id ? null : f.id)}
                        state={standing(f, dateMode, date)}
                        replacedBy={f.superseded_by ? profile.facts.find((x) => x.id === f.superseded_by) : undefined}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="space-y-10">
          <section aria-label="Neighbourhood">
            <p className="eyebrow mb-3">Neighbourhood</p>
            <Neighbourhood focus={e.id} height={380} />
          </section>

          <section aria-label="Fact timeline">
            <p className="eyebrow mb-3">Fact timeline</p>
            <ol className="relative border-l border-rule pl-5">
              {timeline.map((f) => (
                <li key={f.id} className="relative pb-4">
                  <span
                    aria-hidden
                    className={clsx(
                      "absolute -left-[24.5px] top-1.5 h-2 w-2 rounded-full border",
                      f.status === "retired" ? "border-dashed border-ink-3 bg-surface" : "border-ink bg-raised",
                    )}
                  />
                  <p className="font-mono text-2xs text-ink-2">
                    {f.valid_from ? fmtDate(f.valid_from) : `reported ${fmtDate(f.published_at)}`}
                    {f.valid_to && <> → {fmtDate(f.valid_to)}</>}
                  </p>
                  <p className={clsx("text-[0.875rem]", f.status === "retired" ? "text-ink-2 line-through decoration-ink-3" : "text-ink")}>
                    {entity(f.from).name} <span className="rel">{f.rel}</span> {entity(f.to).name}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-label="Sources">
            <p className="eyebrow mb-3">Sources</p>
            <ul className="divide-y divide-rule border-y border-rule">
              {profile.sources.map((s) => (
                <li key={s.id} className="py-2.5">
                  <Link href={`/sources/${encodeURIComponent(s.id)}`} className="group block">
                    <span className="font-serif text-[1rem] text-ink group-hover:underline decoration-rule underline-offset-2">{s.title}</span>
                    <span className="mt-0.5 block text-[0.8125rem] text-ink-2">
                      {s.publisher} · <span className="font-mono text-2xs">{s.published_at}</span>
                    </span>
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
