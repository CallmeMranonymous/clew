import clsx from "clsx";
import { ThreadMark } from "@/components/thread/Thread";

/** Calm loading placeholder: fine rules, no spinner, no shimmer loop. */
export function LoadingRows({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-rule border-y border-rule">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 py-3.5">
          <span className="h-2.5 w-24 rounded-sm bg-sunken" />
          <span className="h-2.5 rounded-sm bg-sunken" style={{ width: `${40 + ((i * 17) % 35)}%` }} />
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

export function EmptyState({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={clsx("max-w-[520px] py-10", className)}>
      <p className="font-serif text-xl text-ink">{title}</p>
      {children && <div className="mt-2 text-sm leading-relaxed text-ink-2">{children}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="max-w-[560px] border-l-2 border-ink py-2 pl-4">
      <p className="text-sm font-medium text-ink">Something failed on our side.</p>
      <p className="mt-1 font-mono text-[0.75rem] text-ink-2">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="btn mt-3">
          Try again
        </button>
      )}
    </div>
  );
}

/** Insufficient evidence is a finding, not an error. */
export function InsufficientEvidence({ title = "The sources don't establish this.", children }: { title?: string; children?: React.ReactNode }) {
  return (
    <div className="flex max-w-[640px] gap-4 py-2">
      <ThreadMark status="refused" width={84} className="mt-1.5" />
      <div>
        <p className="font-serif text-lg text-ink">{title}</p>
        {children && <div className="mt-1 text-sm leading-relaxed text-ink-2">{children}</div>}
      </div>
    </div>
  );
}
