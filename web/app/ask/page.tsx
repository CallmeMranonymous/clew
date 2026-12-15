"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import type { AskResponse, PlannerStep } from "@/lib/types";
import { api, ApiError, USE_MOCKS } from "@/lib/api";
import { entityLookup } from "@/lib/format";
import { modelFromAnswer } from "@/lib/graph";
import { useWorkspace } from "@/lib/workspace";
import { PANEL, useReducedMotion } from "@/lib/motion";
import { ClewGraph } from "@/components/graph/ClewGraph";
import { Legend } from "@/components/graph/Legend";
import { EvidencePanel } from "@/components/evidence/EvidencePanel";
import { Summary } from "@/components/thread/Summary";
import { PlannerSteps, ThreadMark } from "@/components/thread/Thread";
import { ErrorState } from "@/components/ui/States";
import { suggestedQuestions } from "@/lib/suggestions";

type Phase = { kind: "idle" } | { kind: "loading"; steps: PlannerStep[] } | { kind: "done"; res: AskResponse } | { kind: "error"; message: string };

function AskWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const { dateParams, dateMode, date, workspace } = useWorkspace();
  const reduced = useReducedMotion();
  const q = params.get("q") ?? "";
  const [draft, setDraft] = useState(q);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [revealed, setRevealed] = useState(false);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  const [selNode, setSelNode] = useState<string | null>(null);
  const [selCite, setSelCite] = useState<number | null>(null);
  const [hoverEdge, setHoverEdge] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const run = useCallback(
    async (question: string) => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setSelEdge(null);
      setSelNode(null);
      setSelCite(null);
      setRevealed(false);
      setPhase({ kind: "loading", steps: [] });
      try {
        const res = await api.ask(
          { question, ...dateParams, workspace: workspace?.id },
          (s) => !ctrl.signal.aborted && setPhase((p) => (p.kind === "loading" ? { kind: "loading", steps: [...p.steps, s] } : p)),
          ctrl.signal,
        );
        if (!ctrl.signal.aborted) setPhase({ kind: "done", res });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setPhase({ kind: "error", message: e instanceof ApiError ? e.message : String(e) });
      }
    },
    [dateParams, workspace?.id],
  );

  useEffect(() => {
    setDraft(q);
    if (q) run(q);
    else setPhase({ kind: "idle" });
    // Re-run when the global date changes too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, date, dateMode]);

  const submit = (question: string) => {
    const s = question.trim();
    if (!s) return;
    if (s === q) run(s);
    else router.push(`/ask?q=${encodeURIComponent(s)}`);
  };

  const res = phase.kind === "done" ? phase.res : null;
  const model = useMemo(() => (res ? modelFromAnswer(res) : null), [res]);
  const entity = useMemo(() => entityLookup(res?.entities), [res]);
  const edge = model?.edges.find((e) => e.id === selEdge) ?? null;
  const node = !edge ? model?.nodes.find((n) => n.id === selNode) ?? null : null;
  const citation = !edge && !node && selCite != null ? res?.citations?.find((c) => c.id === selCite) ?? null : null;
  const hasGraph = !!model && model.nodes.length > 0;
  const suggested = suggestedQuestions(workspace?.id, USE_MOCKS);

  const selectEdge = (id: string | null) => {
    setSelEdge(id);
    if (id) {
      setSelNode(null);
      setSelCite(null);
    }
  };
  const selectNode = (id: string | null) => {
    setSelNode(id);
    if (id) {
      setSelEdge(null);
      setSelCite(null);
    }
  };
  const selectCite = (id: number | null) => {
    setSelCite(id);
    if (id != null) {
      setSelEdge(null);
      setSelNode(null);
    }
  };

  return (
    <div className="relative flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Question */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(draft);
          }}
          className="flex flex-col items-stretch gap-3 border-b border-rule px-4 pb-4 pt-5 sm:flex-row sm:items-end sm:gap-4 sm:px-8 sm:pt-6"
        >
          <label className="min-w-0 flex-1">
            <span className="eyebrow mb-1.5 block">Ask Clew</span>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="How is one entity connected to another? What changed? Who held a role on a date?"
              className="w-full border-0 border-b border-transparent bg-transparent pb-1 font-serif text-[1.25rem] leading-tight sm:text-[1.625rem] text-ink placeholder:text-ink-2 focus:border-ink-2 focus:outline-none"
            />
          </label>
          <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-start sm:pb-1.5">
            {date && (
              <span className="font-mono text-2xs text-ink-2">
                {dateMode}={date}
              </span>
            )}
            <button type="submit" className="btn-primary" disabled={!draft.trim()}>
              Follow the thread ↵
            </button>
          </div>
        </form>

        {phase.kind === "idle" && (
          <div className="grid flex-1 grid-cols-1 gap-10 overflow-auto px-4 sm:px-8 py-6 sm:py-10 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div>
              <p className="max-w-[46ch] font-serif text-[1.75rem] leading-snug text-ink">
                Every answer is a thread you can follow back to the sentence that supports it.
              </p>
              <p className="mt-3 max-w-[60ch] text-[0.9375rem] leading-relaxed text-ink-2">
                Clew walks a graph built from your sources. When a link is missing, it says which one, and stops there.
              </p>
              <div className="mt-8">
                <p className="eyebrow mb-3">{suggested.label}</p>
                <ul className="divide-y divide-rule border-y border-rule">
                  {suggested.questions.map((s) => (
                    <li key={s}>
                      <button onClick={() => submit(s)} className="group flex w-full items-center justify-between py-3 text-left">
                        <span className="font-serif text-[1.0625rem] text-ink group-hover:underline decoration-rule underline-offset-4">{s}</span>
                        <span className="ml-4 text-2xs text-ink-2 opacity-0 group-hover:opacity-100">Ask ↵</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <aside className="space-y-5 border-t border-rule pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              <p className="eyebrow">How to read a thread</p>
              {(
                [
                  ["answered", "Every hop is sourced and the verifier passed."],
                  ["partial", "Some of the answer is sourced; Clew names what is missing."],
                  ["refused", "The thread frays at the missing hop. Clew does not guess."],
                ] as const
              ).map(([s, d]) => (
                <div key={s} className="flex gap-3">
                  <ThreadMark status={s} width={64} className="mt-1" />
                  <div>
                    <p className="font-mono text-[0.75rem] uppercase tracking-[0.08em] text-ink">{s}</p>
                    <p className="text-[0.8125rem] leading-relaxed text-ink-2">{d}</p>
                  </div>
                </div>
              ))}
            </aside>
          </div>
        )}

        {phase.kind === "loading" && (
          <div className="flex flex-1 flex-col px-4 sm:px-8 py-8">
            <p className="eyebrow mb-3">Following the thread</p>
            <PlannerSteps steps={phase.steps} running />
            {phase.steps.length === 0 && !USE_MOCKS && <p className="mt-3 text-sm text-ink-2">Waiting for the planner…</p>}
            <div className="mt-10 flex-1 border-t border-dashed border-rule" aria-hidden />
          </div>
        )}

        {phase.kind === "error" && (
          <div className="px-4 sm:px-8 py-10">
            <ErrorState message={phase.message} onRetry={() => run(q)} />
          </div>
        )}

        {phase.kind === "done" && res && model && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {hasGraph ? (
              <div className="relative h-[54vh] min-h-[340px] shrink-0 border-b border-rule">
                <ClewGraph
                  model={model}
                  reveal
                  onRevealed={() => setRevealed(true)}
                  selectedEdge={selEdge}
                  selectedNode={selNode}
                  onSelectEdge={selectEdge}
                  onSelectNode={selectNode}
                  emphasis={hoverEdge ? [hoverEdge] : undefined}
                  ariaLabel={`Answer graph for: ${res.question ?? q}`}
                />
                <div className="pointer-events-none absolute left-4 top-3">
                  <p className="eyebrow">{res.route.replace("_", " ")} · {model.nodes.length} entities</p>
                </div>
                <div className="absolute bottom-3 left-3">
                  <Legend kinds={model.edges.map((e) => e.kind)} />
                </div>
              </div>
            ) : null}
            <AnimatePresence>
              {(revealed || !hasGraph || reduced) && (
                <motion.div key="summary" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={PANEL} className="px-4 sm:px-8 py-7">
                  <Summary
                    res={res}
                    model={model}
                    entity={entity}
                    selectedEdge={selEdge}
                    selectedCite={citation ? selCite : null}
                    onSelectEdge={selectEdge}
                    onSelectNode={selectNode}
                    onSelectCite={selectCite}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {model && res && (
        <EvidencePanel
          edge={edge}
          node={node}
          citation={citation}
          edges={model.edges}
          sources={res.sources}
          entity={entity}
          onSelectEdge={selectEdge}
          onSelectNode={selectNode}
          onHoverEvidence={setHoverEdge}
          onClose={() => {
            setSelEdge(null);
            setSelNode(null);
            setSelCite(null);
          }}
        />
      )}
    </div>
  );
}

export default function AskPage() {
  return (
    <Suspense>
      <AskWorkspace />
    </Suspense>
  );
}
