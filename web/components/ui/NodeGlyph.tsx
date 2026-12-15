import type { EntityType } from "@/lib/types";

/**
 * Small inline glyph matching each entity type's node shape in the graph:
 * person ellipse, organization rectangle, fund diamond, event hexagon,
 * location triangle, product barrel.
 */
export function NodeGlyph({ type, size = 12, className }: { type: EntityType; size?: number; className?: string }) {
  const s = size;
  const common = { fill: "var(--raised)", stroke: "currentColor", strokeWidth: 1.25 };
  let shape: React.ReactNode;
  switch (type) {
    case "person":
      shape = <circle cx={s / 2} cy={s / 2} r={s / 2 - 1} {...common} />;
      break;
    case "organization":
      shape = <rect x={1} y={2} width={s - 2} height={s - 4} rx={1} {...common} />;
      break;
    case "fund":
      shape = <polygon points={`${s / 2},1 ${s - 1},${s / 2} ${s / 2},${s - 1} 1,${s / 2}`} {...common} />;
      break;
    case "event": {
      const q = s / 4;
      shape = <polygon points={`${q},1 ${s - q},1 ${s - 1},${s / 2} ${s - q},${s - 1} ${q},${s - 1} 1,${s / 2}`} {...common} />;
      break;
    }
    case "location":
      shape = <polygon points={`${s / 2},1 ${s - 1},${s - 1} 1,${s - 1}`} {...common} />;
      break;
    case "product":
      shape = <rect x={1} y={1.5} width={s - 2} height={s - 3} rx={s / 3} {...common} />;
      break;
  }
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden className={className ?? "shrink-0 text-ink"}>
      {shape}
    </svg>
  );
}
