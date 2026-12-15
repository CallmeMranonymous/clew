"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Core, ElementDefinition, EdgeSingular, NodeSingular, Position, StylesheetJson } from "cytoscape";
import type { GEdge, GraphModel } from "@/lib/graph";
import { useReducedMotion, HOP_MS } from "@/lib/motion";
import { TYPE_LABEL } from "@/lib/format";

type Props = {
  model: GraphModel;
  selectedEdge?: string | null;
  selectedNode?: string | null;
  onSelectEdge?: (id: string | null) => void;
  onSelectNode?: (id: string | null) => void;
  /** Animate the answer path hop by hop when the model changes. */
  reveal?: boolean;
  onRevealed?: () => void;
  /** Extra edges to emphasise (e.g. hovered evidence, diff rows). */
  emphasis?: string[];
  ariaLabel: string;
  className?: string;
};

const GAP_X = 230;
const ROW_Y = 150;

function tokens() {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(n).trim();
  return {
    surface: v("--surface"),
    raised: v("--raised"),
    sunken: v("--sunken"),
    ink: v("--ink"),
    ink2: v("--ink-2"),
    ink3: v("--ink-3"),
    rule: v("--rule"),
    thread: v("--thread"),
    wash: v("--thread-wash"),
    sans: v("--font-sans"),
    mono: v("--font-mono"),
  };
}

function stylesheet(k: { current: number }): StylesheetJson {
  const fs = (base: number) => () => base * k.current;
  const t = tokens();
  return [
    {
      selector: "node",
      style: {
        width: 30,
        height: 30,
        "background-color": t.raised,
        "border-width": 1.25,
        "border-color": t.ink2,
        label: "data(name)",
        "font-family": t.sans,
        "font-size": fs(12) as never,
        "font-weight": 500,
        color: t.ink,
        "text-valign": "bottom",
        "text-halign": "center",
        "text-margin-y": 7,
        "text-wrap": "wrap",
        "text-max-width": "130px",
        "text-background-color": t.surface,
        "text-background-opacity": 0.92,
        "text-background-padding": "2px",
        "transition-property": "opacity, border-color, border-width",
        "transition-duration": 0.18,
      },
    },
    { selector: "node[type = 'person']", style: { shape: "ellipse" } },
    { selector: "node[type = 'organization']", style: { shape: "rectangle", width: 32, height: 26 } },
    { selector: "node[type = 'fund']", style: { shape: "diamond", width: 34, height: 34 } },
    { selector: "node[type = 'event']", style: { shape: "hexagon", width: 34, height: 28 } },
    { selector: "node[type = 'location']", style: { shape: "triangle", width: 32, height: 28 } },
    { selector: "node[type = 'product']", style: { shape: "barrel", width: 34, height: 26 } },
    { selector: "node.path", style: { "border-color": t.thread, "border-width": 2, "font-weight": 600 } },
    { selector: "node.focus", style: { "border-color": t.ink, "border-width": 2, "font-weight": 600 } },
    { selector: "node.context", style: { "border-color": t.ink3, color: t.ink2, "font-size": fs(11.5) as never } },
    {
      selector: "node.missing",
      style: { "border-style": "dashed", "border-color": t.ink3, "background-color": t.sunken, color: t.ink2, "font-style": "italic" },
    },
    {
      selector: "edge",
      style: {
        width: 1.25,
        "curve-style": "bezier",
        "line-color": t.ink,
        "target-arrow-shape": "triangle",
        "target-arrow-color": t.ink,
        "arrow-scale": 0.8,
        label: "data(rel)",
        "font-family": t.mono,
        "font-size": fs(10.5) as never,
        color: t.ink,
        "text-rotation": "none",
        "text-background-color": t.surface,
        "text-background-opacity": 0.92,
        "text-background-padding": "1px",
        "transition-property": "opacity, line-color, width",
        "transition-duration": 0.18,
      },
    },
    {
      selector: "edge.path",
      style: { width: 2.5, "line-color": t.thread, "target-arrow-color": t.thread, color: t.thread, "font-weight": 600, "z-index": 10, "text-rotation": "autorotate", "text-margin-y": -10 },
    },
    { selector: "edge.direct", style: { width: 1.5, "line-color": t.ink, "target-arrow-color": t.ink } },
    {
      selector: "edge.secondary",
      style: { width: 1, "line-color": t.ink3, "target-arrow-color": t.ink3, color: t.ink2, "font-size": fs(10) as never },
    },
    {
      selector: "edge.retired",
      style: {
        width: 1,
        "line-style": "dashed",
        "line-dash-pattern": [5, 4],
        "line-color": t.ink3,
        "target-arrow-color": t.ink3,
        "target-arrow-fill": "hollow",
        color: t.ink2,
        label: "data(retiredLabel)",
      },
    },
    {
      selector: "edge.undated",
      style: { width: 1.5, "line-style": "dashed", "line-dash-pattern": [7, 4], "line-color": t.ink2, "target-arrow-color": t.ink2, label: "data(undatedLabel)", color: t.ink2 },
    },
    {
      selector: "edge.missing",
      style: {
        width: 1.25,
        "line-style": "dotted",
        "line-color": t.ink3,
        "target-arrow-shape": "none",
        color: t.ink2,
        label: "data(missingLabel)",
        "font-style": "italic",
        "text-rotation": "autorotate",
        "text-margin-y": -10,
      },
    },
    {
      selector: "edge.ghost",
      style: {
        width: 1,
        "line-style": "dotted",
        "line-color": t.ink3,
        "target-arrow-shape": "vee",
        "target-arrow-color": t.ink3,
        "arrow-scale": 0.6,
        "curve-style": "unbundled-bezier",
        "control-point-distances": [-40],
        "font-family": t.sans,
        "font-size": fs(10) as never,
        "font-style": "italic",
        color: t.ink2,
      },
    },
    { selector: "edge.added", style: { width: 1.75, "line-color": t.ink, "target-arrow-color": t.ink } },
    { selector: "edge.revised", style: { width: 1.75, "line-color": t.ink, "target-arrow-color": t.ink, "line-style": "solid" } },
    { selector: "node.dormant", style: { opacity: 0.32, "border-style": "dashed", "border-color": t.ink3, color: t.ink2 } },
    { selector: ".dim", style: { opacity: 0.18 } },
    {
      selector: "node.selected",
      style: { "border-color": t.thread, "border-width": 3, "underlay-color": t.wash, "underlay-opacity": 1, "underlay-padding": 6, "underlay-shape": "ellipse" },
    },
    {
      selector: "edge.selected",
      style: { width: 3.5, "line-color": t.thread, "target-arrow-color": t.thread, color: t.thread, "underlay-color": t.wash, "underlay-opacity": 1, "underlay-padding": 5, "z-index": 20 },
    },
    {
      selector: "edge.emph",
      style: { "underlay-color": t.wash, "underlay-opacity": 1, "underlay-padding": 5 },
    },
    {
      selector: ".kfocus",
      style: { "overlay-color": t.ink, "overlay-opacity": 0.08, "overlay-padding": 8 },
    },
    { selector: ".hidden", style: { opacity: 0 } },
  ];
}

function elementsFor(model: GraphModel): ElementDefinition[] {
  const nodes: ElementDefinition[] = model.nodes.map((n) => ({
    group: "nodes",
    data: { id: n.id, name: n.name, type: n.type },
    classes: n.role,
  }));
  const edges: ElementDefinition[] = model.edges.map((e) => ({
    group: "edges",
    data: {
      id: e.id,
      source: e.from,
      target: e.to,
      rel: e.kind === "ghost" ? "replaced by" : e.rel,
      retiredLabel: `${e.rel} · retired`,
      undatedLabel: `${e.rel} · undated`,
      missingLabel: `${e.rel} ?`,
      kind: e.kind,
      order: e.order ?? -1,
    },
    classes: e.kind,
  }));
  return [...nodes, ...edges];
}

/** Left-to-right sentence layout: the answer reads like a sentence; context hangs above and below. */
function sentencePositions(model: GraphModel): Record<string, Position> {
  const pos: Record<string, Position> = {};
  const seq = model.sentence ?? [];
  let x = 0;
  seq.forEach((id, i) => {
    if (i > 0) {
      const prev = seq[i - 1];
      const hop = model.edges.find((e) => (e.from === prev && e.to === id) || (e.to === prev && e.from === id));
      x += hop?.kind === "missing" ? GAP_X * 1.5 : GAP_X;
    }
    pos[id] = { x, y: 0 };
  });
  if (model.layout === "ranked" && model.ranks) {
    const cols = new Map<number, string[]>();
    for (const n of model.nodes) {
      const r = model.ranks[n.id] ?? 0;
      cols.set(r, [...(cols.get(r) ?? []), n.id]);
    }
    for (const [r, ids] of cols) ids.forEach((id, i) => (pos[id] = { x: r * GAP_X, y: (i - (ids.length - 1) / 2) * ROW_Y }));
    return pos;
  }
  const slots = new Map<string, { up: number; down: number }>();
  let guard = 0;
  while (Object.keys(pos).length < model.nodes.length && guard++ < 50) {
    let progressed = false;
    for (const e of model.edges) {
      if (e.kind === "ghost") continue;
      const [a, b] = [e.from, e.to];
      const anchor = pos[a] && !pos[b] ? a : pos[b] && !pos[a] ? b : null;
      if (!anchor) continue;
      const other = anchor === a ? b : a;
      const s = slots.get(anchor) ?? { up: 0, down: 0 };
      const up = e.kind === "retired";
      const k = up ? ++s.up : ++s.down;
      slots.set(anchor, s);
      const spread = ((k - 1) % 2 === 0 ? 1 : -1) * Math.ceil((k - 1) / 2) * 0.45 * GAP_X;
      const depth = pos[anchor].y === 0 ? 1 : Math.sign(pos[anchor].y) || 1;
      pos[other] = {
        x: pos[anchor].x + spread + (pos[anchor].y !== 0 ? GAP_X * 0.55 : 0),
        y: up ? -ROW_Y * k : pos[anchor].y + ROW_Y * depth * (pos[anchor].y === 0 ? 1 : 1),
      };
      progressed = true;
    }
    if (!progressed) break;
  }
  // Anything left (disconnected) goes on a row below.
  let lx = 0;
  for (const n of model.nodes) if (!pos[n.id]) pos[n.id] = { x: (lx += GAP_X), y: ROW_Y * 3 };
  return pos;
}

let registered = false;

/** Fit everything, but never blow a small graph up past a readable size. */
function fitClamped(cy: Core) {
  cy.fit(undefined, 56);
  if (cy.zoom() > 1.15) {
    cy.zoom(1.15);
    cy.center();
  }
}

export function ClewGraph({
  model,
  selectedEdge,
  selectedNode,
  onSelectEdge,
  onSelectNode,
  reveal,
  onRevealed,
  emphasis,
  ariaLabel,
  className,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [ready, setReady] = useState(false);
  const reduced = useReducedMotion();
  const timers = useRef<number[]>([]);
  const laidOut = useRef(false);
  /** Labels grow as the graph zooms out, so they stay readable (≥ ~10px on screen). */
  const labelK = useRef(1);
  const [kfocus, setKfocus] = useState<number>(-1);
  const [announce, setAnnounce] = useState("");
  const [frays, setFrays] = useState<{ id: string; x1: number; y1: number; x2: number; y2: number; visible: boolean }[]>([]);
  const cbs = useRef({ onSelectEdge, onSelectNode, onRevealed });
  cbs.current = { onSelectEdge, onSelectNode, onRevealed };

  // Keyboard order: along the answer path (node, edge, node, …), then everything else.
  const focusOrder = useMemo(() => {
    const out: string[] = [];
    const seq = model.sentence ?? [];
    seq.forEach((id, i) => {
      out.push(id);
      const next = seq[i + 1];
      if (next) {
        const e = model.edges.find((x) => (x.from === id && x.to === next) || (x.to === id && x.from === next));
        if (e) out.push(e.id);
      }
    });
    for (const n of model.nodes) if (!out.includes(n.id)) out.push(n.id);
    for (const e of model.edges) if (!out.includes(e.id) && e.kind !== "ghost") out.push(e.id);
    return out;
  }, [model]);

  // Create Cytoscape once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cytoscape = (await import("cytoscape")).default;
      if (!registered) {
        const dagre = (await import("cytoscape-dagre")).default;
        const fcose = (await import("cytoscape-fcose")).default;
        cytoscape.use(dagre);
        cytoscape.use(fcose);
        registered = true;
      }
      await document.fonts?.ready;
      if (cancelled || !host.current) return;
      const cy = cytoscape({
        container: host.current,
        style: stylesheet(labelK),
        minZoom: 0.35,
        maxZoom: 2.2,
        wheelSensitivity: 0.25,
        boxSelectionEnabled: false,
        autoungrabify: false,
      });
      cy.on("tap", "edge", (ev) => {
        const e = ev.target as EdgeSingular;
        if (e.data("kind") === "ghost") return;
        cbs.current.onSelectEdge?.(e.id());
      });
      cy.on("tap", "node", (ev) => cbs.current.onSelectNode?.((ev.target as NodeSingular).id()));
      cy.on("tap", (ev) => {
        if (ev.target === cy) {
          cbs.current.onSelectEdge?.(null);
          cbs.current.onSelectNode?.(null);
        }
      });
      cy.on("mouseover", "node", (ev) => {
        const n = ev.target as NodeSingular;
        cy.elements().addClass("dim");
        n.closedNeighborhood().removeClass("dim");
        host.current!.style.cursor = "pointer";
      });
      cy.on("mouseout", "node", () => {
        cy.elements().removeClass("dim");
        host.current!.style.cursor = "";
      });
      const rescale = () => {
        const k = Math.min(2.4, Math.max(1, 0.92 / cy.zoom()));
        if (Math.abs(k - labelK.current) > 0.04) {
          labelK.current = k;
          cy.style().update();
        }
      };
      cy.on("zoom", rescale);
      cy.on("mouseover", "edge", () => (host.current!.style.cursor = "pointer"));
      cy.on("mouseout", "edge", () => (host.current!.style.cursor = ""));
      cyRef.current = cy;
      // Refit when the panel opens or the window resizes.
      let t: number | undefined;
      const ro = new ResizeObserver(() => {
        cy.resize();
        clearTimeout(t);
        t = window.setTimeout(() => fitClamped(cy), 60);
      });
      ro.observe(host.current);
      cy.on("destroy", () => ro.disconnect());
      // The refused thread frays where the missing hop starts: an SVG overlay tracks those edges.
      const updateFrays = () => {
        const out: typeof frays = [];
        cy.edges(".missing").forEach((e) => {
          const a = e.source().renderedPosition();
          const b = e.target().renderedPosition();
          const op = Number(e.source().style("opacity"));
          out.push({ id: e.id(), x1: a.x, y1: a.y, x2: b.x, y2: b.y, visible: op > 0.5 && !e.hasClass("dim") });
        });
        const key = JSON.stringify(out);
        if (key !== lastFrays) {
          lastFrays = key;
          setFrays(out);
        }
      };
      let lastFrays = "[]";
      cy.on("render", () => requestAnimationFrame(updateFrays));
      setReady(true);
    })();
    return () => {
      cancelled = true;
      timers.current.forEach(clearTimeout);
      cyRef.current?.destroy();
      cyRef.current = null;
    };
  }, []);

  // Sync the model: diff elements so timeline changes animate instead of redrawing.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !ready) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const els = elementsFor(model);
    const nextIds = new Set(els.map((e) => e.data.id as string));
    const prevNodeIds = new Set(cy.nodes().map((n) => n.id()));
    const nodeSetChanged =
      model.nodes.length !== prevNodeIds.size || model.nodes.some((n) => !prevNodeIds.has(n.id));
    const animateChanges = !reveal && !reduced && cy.elements().length > 0 && !nodeSetChanged;

    const leaving = cy.elements().filter((el) => !nextIds.has(el.id()));
    const added: string[] = [];
    const becameRetired: string[] = [];
    const revised: string[] = [];

    cy.batch(() => {
      if (animateChanges) {
        leaving.animate({ style: { opacity: 0 } }, { duration: 220, complete: () => leaving.remove() });
      } else {
        leaving.remove();
      }
      for (const def of els) {
        const id = def.data.id as string;
        const existing = cy.getElementById(id);
        if (existing.nonempty()) {
          const prevKind = existing.data("kind");
          existing.data(def.data);
          existing.classes(def.classes as string);
          if (def.group === "edges" && prevKind !== def.data.kind) {
            if (def.data.kind === "retired") becameRetired.push(id);
            if (def.data.kind === "revised") revised.push(id);
          }
        } else {
          cy.add(def);
          if (def.group === "edges") added.push(id);
        }
      }
    });

    if (nodeSetChanged || !laidOut.current) {
      runLayout(cy, model);
      laidOut.current = true;
    }

    if (reveal && !reduced) {
      revealPath(cy, model);
    } else {
      if (animateChanges) {
        added.forEach((id) => drawEdge(cy, id, HOP_MS));
        revised.forEach((id) => drawEdge(cy, id, HOP_MS));
        becameRetired.forEach((id) => {
          const e = cy.getElementById(id);
          e.style("opacity", 1);
          e.animate({ style: { opacity: 0.55 } }, { duration: 320 });
        });
      }
      cbs.current.onRevealed?.();
    }
    setKfocus(-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, ready]);

  function runLayout(cy: Core, m: GraphModel) {
    if (m.layout === "sentence" || m.layout === "ranked") {
      const pos = sentencePositions(m);
      cy.layout({ name: "preset", positions: (n: NodeSingular) => pos[n.id()], fit: true, padding: 56 } as never).run();
    } else if (m.layout === "dagre") {
      cy.layout({ name: "dagre", rankDir: "LR", nodeSep: 50, rankSep: 140, fit: true, padding: 56 } as never).run();
    } else {
      const focus = m.nodes.find((n) => n.role === "focus");
      cy.layout({
        name: "fcose",
        animate: false,
        randomize: true,
        quality: "proof",
        nodeRepulsion: 14000,
        idealEdgeLength: 120,
        nodeSeparation: 90,
        edgeElasticity: 0.3,
        gravity: 0.15,
        fixedNodeConstraint: focus ? [{ nodeId: focus.id, position: { x: 0, y: 0 } }] : undefined,
        fit: true,
        padding: 56,
      } as never).run();
    }
    fitClamped(cy);
  }

  /** Draw an edge from source to target by animating its dash offset. */
  function drawEdge(cy: Core, id: string, ms: number, onDone?: () => void) {
    const e = cy.getElementById(id) as EdgeSingular;
    if (e.empty()) return onDone?.();
    const s = e.source().position();
    const t = e.target().position();
    const len = Math.max(1, Math.hypot(t.x - s.x, t.y - s.y));
    e.style({ opacity: 1, "line-style": "dashed", "line-dash-pattern": [len, len], "line-dash-offset": len, "text-opacity": 0, "target-arrow-shape": "none" } as never);
    const start = performance.now();
    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const step = (now: number) => {
      if (!cyRef.current || e.removed()) return;
      const p = Math.min(1, (now - start) / ms);
      e.style("line-dash-offset", len * (1 - ease(p)));
      if (p < 1) requestAnimationFrame(step);
      else {
        e.removeStyle("line-style line-dash-pattern line-dash-offset text-opacity target-arrow-shape opacity");
        onDone?.();
      }
    };
    requestAnimationFrame(step);
  }

  /** Nodes appear as the thread reaches them; context and the summary follow. */
  function revealPath(cy: Core, m: GraphModel) {
    const seq = m.sentence ?? [];
    const pathEdges = m.edges
      .filter((e) => e.kind === "path" || (e.kind === "missing" && seq.length))
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    cy.elements().style("opacity", 0);
    const show = (id: string) => cy.getElementById(id).animate({ style: { opacity: 1 } }, { duration: 160 });
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    let t = 0;
    if (seq[0]) at(t, () => show(seq[0]));
    t += 160;
    pathEdges.forEach((e, i) => {
      const nextNode = seq[i + 1] ?? e.to;
      at(t, () => drawEdge(cy, e.id, HOP_MS, () => show(nextNode)));
      t += HOP_MS + 60;
    });
    const shown = new Set([...seq, ...pathEdges.map((e) => e.id)]);
    at(t, () => {
      cy.elements()
        .filter((el) => !shown.has(el.id()))
        .animate({ style: { opacity: 1 } }, { duration: 240 });
    });
    at(t + 280, () => {
      cy.elements().removeStyle("opacity");
      cbs.current.onRevealed?.();
    });
  }

  // Selection classes.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !ready) return;
    cy.elements().removeClass("selected");
    if (selectedEdge) cy.getElementById(selectedEdge).addClass("selected");
    if (selectedNode) cy.getElementById(selectedNode).addClass("selected");
  }, [selectedEdge, selectedNode, ready, model]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !ready) return;
    cy.elements().removeClass("emph");
    emphasis?.forEach((id) => cy.getElementById(id).addClass("emph"));
  }, [emphasis, ready, model]);

  // Keyboard focus ring + announcement.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !ready) return;
    cy.elements().removeClass("kfocus");
    const id = focusOrder[kfocus];
    if (!id) return;
    const el = cy.getElementById(id);
    el.addClass("kfocus");
    if (el.isNode()) {
      const n = model.nodes.find((x) => x.id === id);
      setAnnounce(n ? `${n.name}, ${TYPE_LABEL[n.type]}. Enter to open.` : "");
    } else {
      const e = model.edges.find((x) => x.id === id) as GEdge | undefined;
      const name = (nid: string) => model.nodes.find((x) => x.id === nid)?.name ?? nid;
      if (e)
        setAnnounce(
          e.kind === "missing"
            ? `${name(e.from)} ${e.rel} ${name(e.to)}: not established by any source.`
            : `${name(e.from)} ${e.rel} ${name(e.to)}, ${e.evidence.length} source${e.evidence.length === 1 ? "" : "s"}. Enter for evidence.`,
        );
    }
  }, [kfocus, focusOrder, ready, model]);

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (!focusOrder.length) return;
    if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
      ev.preventDefault();
      setKfocus((k) => (k + 1) % focusOrder.length);
    } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
      ev.preventDefault();
      setKfocus((k) => (k <= 0 ? focusOrder.length - 1 : k - 1));
    } else if (ev.key === "Enter" || ev.key === " ") {
      const id = focusOrder[kfocus];
      if (!id) return;
      ev.preventDefault();
      if (model.nodes.some((n) => n.id === id)) onSelectNode?.(id);
      else onSelectEdge?.(id);
    } else if (ev.key === "Escape") {
      onSelectEdge?.(null);
      onSelectNode?.(null);
    } else if (ev.key === "0") {
      if (cyRef.current) fitClamped(cyRef.current);
    }
  };

  return (
    <div className={className ?? "relative h-full w-full"}>
      <div
        ref={host}
        role="application"
        aria-roledescription="graph"
        aria-label={`${ariaLabel}. Use arrow keys to move between entities and relationships, Enter to open, Escape to clear.`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={() => kfocus < 0 && setKfocus(0)}
        onBlur={() => setKfocus(-1)}
        className="absolute inset-0 focus-visible:outline-offset-[-2px]"
      />
      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        {frays.map((f) => {
          const dx = f.x2 - f.x1;
          const dy = f.y2 - f.y1;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const nx = -uy;
          const ny = ux;
          const start = 20;
          const split = Math.min(len * 0.38, 120);
          const sx = f.x1 + ux * start;
          const sy = f.y1 + uy * start;
          const px = f.x1 + ux * split;
          const py = f.y1 + uy * split;
          const strand = (spread: number, reach: number) => {
            const ex = px + ux * reach + nx * spread;
            const ey = py + uy * reach + ny * spread;
            const cx = px + ux * reach * 0.5 + nx * spread * 0.2;
            const cy2 = py + uy * reach * 0.5 + ny * spread * 0.2;
            return `M${px},${py} Q${cx},${cy2} ${ex},${ey}`;
          };
          return (
            <g key={f.id} style={{ opacity: f.visible ? 1 : 0, transition: "opacity 160ms" }}>
              <line x1={sx} y1={sy} x2={px} y2={py} stroke="var(--ink)" strokeWidth={1.75} />
              <path d={strand(-7, 22)} stroke="var(--ink)" strokeWidth={0.9} fill="none" />
              <path d={strand(1, 26)} stroke="var(--ink)" strokeWidth={0.9} fill="none" />
              <path d={strand(8, 20)} stroke="var(--ink)" strokeWidth={0.9} fill="none" />
            </g>
          );
        })}
      </svg>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      <div className="absolute bottom-3 right-3 flex gap-1">
        <button className="btn h-7 px-2 text-2xs" onClick={() => cyRef.current?.zoom({ level: (cyRef.current?.zoom() ?? 1) * 1.2, renderedPosition: { x: host.current!.clientWidth / 2, y: host.current!.clientHeight / 2 } })} aria-label="Zoom in">
          +
        </button>
        <button className="btn h-7 px-2 text-2xs" onClick={() => cyRef.current?.zoom({ level: (cyRef.current?.zoom() ?? 1) / 1.2, renderedPosition: { x: host.current!.clientWidth / 2, y: host.current!.clientHeight / 2 } })} aria-label="Zoom out">
          −
        </button>
        <button className="btn h-7 px-2 text-2xs" onClick={() => cyRef.current && fitClamped(cyRef.current)}>
          Fit
        </button>
      </div>
    </div>
  );
}
