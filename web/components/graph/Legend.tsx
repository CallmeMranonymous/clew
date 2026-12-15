import type { EdgeKind } from "@/lib/graph";

const ITEMS: Record<Exclude<EdgeKind, "added" | "revised">, { label: string; dash?: string; color: string; width: number }> = {
  path: { label: "proven path", color: "var(--thread)", width: 2.5 },
  direct: { label: "direct", color: "var(--ink)", width: 1.5 },
  secondary: { label: "secondary", color: "var(--ink-3)", width: 1 },
  retired: { label: "retired", color: "var(--ink-3)", width: 1, dash: "5 4" },
  undated: { label: "undated", color: "var(--ink-2)", width: 1.5, dash: "7 4" },
  missing: { label: "not established", color: "var(--ink-3)", width: 1.25, dash: "1.5 3" },
  ghost: { label: "replaced by", color: "var(--ink-3)", width: 1, dash: "1 3" },
};

export function Legend({ kinds }: { kinds: EdgeKind[] }) {
  const shown = (Object.keys(ITEMS) as (keyof typeof ITEMS)[]).filter((k) => kinds.includes(k));
  if (!shown.length) return null;
  return (
    <ul aria-label="Legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-sm bg-surface px-2 py-1 text-2xs text-ink-2">
      {shown.map((k) => {
        const it = ITEMS[k];
        return (
          <li key={k} className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" y1="3" x2="22" y2="3" stroke={it.color} strokeWidth={it.width} strokeDasharray={it.dash} strokeLinecap={k === "missing" ? "round" : undefined} />
            </svg>
            {it.label}
          </li>
        );
      })}
    </ul>
  );
}
