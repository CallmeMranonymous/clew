import { NodeGlyph } from "@/components/ui/NodeGlyph";
import { PlannerSteps, StatusBadge, ThreadMark } from "@/components/thread/Thread";
import { Quote } from "@/components/evidence/Quote";
import { Legend } from "@/components/graph/Legend";
import { EmptyState, ErrorState, InsufficientEvidence, LoadingRows } from "@/components/ui/States";
import { TYPE_LABEL } from "@/lib/format";
import type { EntityType } from "@/lib/types";

export const metadata = { title: "Design system · Clew" };

const SWATCHES = [
  { name: "surface", v: "#F7F4EC", note: "Page background (ivory)" },
  { name: "raised", v: "#FBF9F4", note: "Panels, inputs, nodes" },
  { name: "sunken", v: "#EFEBE1", note: "Wells, hover, missing targets" },
  { name: "ink", v: "#1C1D1F", note: "Primary text · 15.4:1 on surface" },
  { name: "ink-2", v: "#4A4B4F", note: "Secondary text · 7.9:1" },
  { name: "ink-3", v: "#7A7A78", note: "Marks and muted lines only · 3.9:1, not for small text" },
  { name: "rule", v: "#DDD7C9", note: "1px dividers" },
  { name: "thread", v: "#8C6A1F", note: "Proven paths and selection only · 4.55:1 on surface, 4.76:1 on raised; never as text on sunken" },
  { name: "thread-wash", v: "#EFE6D0", note: "Behind highlighted phrases and selections; text on it stays ink" },
  { name: "verified", v: "#2F6B4F", note: "Only where the backend verifier passed · 5.7:1" },
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="grid grid-cols-1 gap-6 border-t border-rule py-10 lg:grid-cols-[200px_minmax(0,1fr)]">
      <h2 className="eyebrow pt-1">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function SystemPage() {
  const types: EntityType[] = ["person", "organization", "fund", "event", "location", "product"];
  return (
    <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-10 pb-24 pt-10">
      <header className="mb-8 max-w-[64ch]">
        <p className="eyebrow mb-2">Clew · design system</p>
        <h1 className="font-serif text-[2.25rem] leading-tight text-ink">Calm, precise, auditable.</h1>
        <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">
          Every token used in the product is on this page. Gold is a claim: it marks a proven path or the current selection, nothing else.
          Green is a result: it appears only where the verifier passed.
        </p>
      </header>

      <Section id="color" title="Colour">
        <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {SWATCHES.map((s) => (
            <li key={s.name} className="flex items-center gap-4 border-b border-rule py-3">
              <span className="h-10 w-10 shrink-0 rounded-sm border border-rule" style={{ background: `var(--${s.name})` }} />
              <span className="min-w-0">
                <span className="flex items-baseline gap-2">
                  <span className="font-mono text-[0.8125rem] text-ink">{s.name}</span>
                  <span className="font-mono text-2xs text-ink-2">{s.v}</span>
                </span>
                <span className="block text-[0.8125rem] text-ink-2">{s.note}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="type" title="Type">
        <div className="space-y-6">
          <div>
            <p className="font-mono text-2xs text-ink-2">serif · Source Serif 4 · findings and headlines</p>
            <p className="mt-1 font-serif text-[1.75rem] leading-snug text-ink">Mira Kesselring is chief executive of Corvane Holdings.</p>
          </div>
          <div>
            <p className="font-mono text-2xs text-ink-2">serif · quoted source sentences, so they read like documents</p>
            <Quote className="mt-1" quote="Corvane Holdings completed its acquisition of Halvard Logistics on Thursday, bringing Brightwater Maritime's fleet under the same group." phrase="completed its acquisition of Halvard Logistics" />
          </div>
          <div>
            <p className="font-mono text-2xs text-ink-2">sans · Inter Tight · interface</p>
            <p className="mt-1 text-[0.9375rem] text-ink">Open full profile · Add RSS feed · Workspace · 3 supporting sources</p>
          </div>
          <div>
            <p className="font-mono text-2xs text-ink-2">mono · JetBrains Mono · relations, ids, dates, metrics</p>
            <p className="mt-1 font-mono text-[0.8125rem] text-ink">ACQUIRED · CEO_OF · person:mira-kesselring · 2024-01-18 · 2.84 s · $0.0041</p>
          </div>
        </div>
      </Section>

      <Section id="nodes" title="Entity types">
        <ul className="flex flex-wrap gap-x-10 gap-y-4">
          {types.map((t) => (
            <li key={t} className="flex items-center gap-2.5">
              <NodeGlyph type={t} size={22} />
              <span className="text-sm text-ink">{TYPE_LABEL[t]}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-[64ch] text-[0.8125rem] text-ink-2">
          Shapes carry the type, so colour stays free for meaning. Nodes on a proven path get a thread-gold outline; missing targets are dashed on sunken.
        </p>
      </Section>

      <Section id="edges" title="Edges">
        <Legend kinds={["path", "direct", "secondary", "retired", "undated", "missing", "ghost"]} />
        <p className="mt-4 max-w-[64ch] text-[0.8125rem] text-ink-2">
          Every relationship edge carries a source id and a quote. The two exceptions are marked as such: <span className="italic">not established</span> (a hop the
          planner needed but no source supports) and <span className="italic">replaced by</span> (links a retired fact to the fact that replaced it).
        </p>
      </Section>

      <Section id="threads" title="Thread states">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {(
            [
              ["answered", "Solid thread. Every hop sourced."],
              ["partial", "Dashed thread, plus what is missing."],
              ["refused", "Frays at the missing hop, then a dotted line to a dashed target."],
            ] as const
          ).map(([s, d]) => (
            <div key={s} className="space-y-3">
              <ThreadMark status={s} width={180} />
              <StatusBadge status={s} />
              <p className="text-[0.8125rem] text-ink-2">{d}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="planner" title="Planner steps">
        <PlannerSteps
          steps={[
            { op: "resolve_entity", label: "resolve Mira Kesselring" },
            { op: "find_path", label: "find path, depth ≤ 4" },
            { op: "filter_date", label: "filter as_of today" },
            { op: "verify", label: "verify 3 claims" },
          ]}
        />
        <p className="mt-3 text-[0.8125rem] text-ink-2">Shown one by one while Clew works, in place of a spinner.</p>
      </Section>

      <Section id="verified" title="Verification">
        <p className="font-mono text-[0.75rem]">
          <span className="text-ink-2">claims verified </span>
          <span className="text-verified">3/3 · verifier passed</span>
        </p>
        <p className="mt-2 font-mono text-[0.75rem]">
          <span className="text-ink-2">claims verified </span>
          <span className="text-ink">2/3 · verifier did not pass</span>
        </p>
      </Section>

      <Section id="states" title="States">
        <div className="space-y-10">
          <div>
            <p className="font-mono text-2xs text-ink-2 mb-2">loading</p>
            <LoadingRows rows={3} />
          </div>
          <div>
            <p className="font-mono text-2xs text-ink-2">empty</p>
            <EmptyState title="No sources yet.">Add articles or an RSS feed in Ingestion, and Clew will build the graph from them.</EmptyState>
          </div>
          <div>
            <p className="font-mono text-2xs text-ink-2 mb-2">error</p>
            <ErrorState message="Could not reach the Clew API at http://localhost:8000." />
          </div>
          <div>
            <p className="font-mono text-2xs text-ink-2 mb-2">insufficient evidence</p>
            <InsufficientEvidence>No source establishes BOARD_MEMBER_OF between Ines Varga and Halvard Logistics.</InsufficientEvidence>
          </div>
        </div>
      </Section>

      <Section id="motion" title="Motion">
        <ul className="space-y-1.5 text-[0.875rem] text-ink-2">
          <li><span className="font-mono text-[0.75rem] text-ink">300ms / hop</span> · path edges draw source to target, easeInOut; nodes appear as the thread reaches them; the summary comes last.</li>
          <li><span className="font-mono text-[0.75rem] text-ink">200–250ms</span> · panels slide and fade.</li>
          <li><span className="font-mono text-[0.75rem] text-ink">timeline</span> · added edges draw in; retired edges dash and fade; revised edges re-draw.</li>
          <li>No perpetual animation. With reduced motion, every change is instant.</li>
        </ul>
      </Section>
    </div>
  );
}
