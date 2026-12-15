"use client";

import clsx from "clsx";
import { motion } from "framer-motion";
import type { PlannerStep, Status } from "@/lib/types";
import { useReducedMotion, EASE_THREAD } from "@/lib/motion";

/**
 * The thread mark: one visual for the three answer states.
 * answered = solid thread; partial = dashed; refused = frays at the missing hop
 * and ends in a dotted line to a dashed, empty target.
 */
export function ThreadMark({ status, width = 120, className }: { status: Status; width?: number; className?: string }) {
  const h = 18;
  const mid = h / 2;
  const end = width - 8;
  return (
    <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} aria-hidden className={clsx("shrink-0", className)}>
      <circle cx={5} cy={mid} r={3.5} fill="var(--raised)" stroke={status === "refused" ? "var(--ink)" : "var(--thread)"} strokeWidth={1.25} />
      {status === "answered" && (
        <>
          <line x1={9} y1={mid} x2={end - 4} y2={mid} stroke="var(--thread)" strokeWidth={2} />
          <circle cx={end} cy={mid} r={3.5} fill="var(--raised)" stroke="var(--thread)" strokeWidth={1.25} />
        </>
      )}
      {status === "partial" && (
        <>
          <line x1={9} y1={mid} x2={end - 4} y2={mid} stroke="var(--thread)" strokeWidth={2} strokeDasharray="6 4" />
          <circle cx={end} cy={mid} r={3.5} fill="var(--raised)" stroke="var(--thread)" strokeWidth={1.25} />
        </>
      )}
      {status === "refused" && (
        <>
          {/* intact thread, then strands that split apart at the missing hop */}
          <line x1={9} y1={mid} x2={width * 0.42} y2={mid} stroke="var(--ink)" strokeWidth={1.75} />
          <path d={`M${width * 0.42} ${mid} q ${width * 0.08} -1 ${width * 0.15} -5`} stroke="var(--ink)" strokeWidth={0.9} fill="none" />
          <path d={`M${width * 0.42} ${mid} q ${width * 0.09} 0 ${width * 0.16} 1`} stroke="var(--ink)" strokeWidth={0.9} fill="none" />
          <path d={`M${width * 0.42} ${mid} q ${width * 0.07} 1 ${width * 0.13} 5`} stroke="var(--ink)" strokeWidth={0.9} fill="none" />
          <line x1={width * 0.62} y1={mid} x2={end - 5} y2={mid} stroke="var(--ink-3)" strokeWidth={1.25} strokeDasharray="1.5 3" strokeLinecap="round" />
          <circle cx={end} cy={mid} r={3.5} fill="var(--sunken)" stroke="var(--ink-3)" strokeWidth={1.25} strokeDasharray="2 1.6" />
        </>
      )}
    </svg>
  );
}

const STATUS_COPY: Record<Status, string> = {
  answered: "Answered",
  partial: "Partial",
  refused: "Refused",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      className={clsx(
        "inline-flex h-6 items-center gap-2 rounded-sm border px-2 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.1em]",
        status === "answered" && "border-thread text-thread",
        status === "partial" && "border-dashed border-thread text-thread",
        status === "refused" && "border-dashed border-ink-2 text-ink",
      )}
    >
      <ThreadMark status={status} width={30} />
      {STATUS_COPY[status]}
    </span>
  );
}

/** Planner steps as chips that appear one by one while the answer is computed. */
export function PlannerSteps({ steps, running }: { steps: PlannerStep[]; running?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <ol className="flex flex-wrap items-center gap-y-2" aria-label="Planner steps" aria-live={running ? "polite" : undefined}>
      {steps.map((s, i) => (
        <motion.li
          key={`${i}-${s.label}`}
          initial={reduced ? false : { opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.2, ease: EASE_THREAD }}
          className="flex items-center"
        >
          {i > 0 && <span aria-hidden className="mx-1.5 text-ink-2">→</span>}
          <span className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-rule bg-raised px-2 font-mono text-[0.6875rem] text-ink">
            <span className="text-ink-2">{s.op}</span>
            <span>{s.label}</span>
          </span>
        </motion.li>
      ))}
      {running && (
        <li className="ml-2 flex items-center" aria-hidden>
          <span className="inline-block h-px w-6 bg-ink-3" />
        </li>
      )}
    </ol>
  );
}
