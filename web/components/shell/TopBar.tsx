"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { api, USE_MOCKS } from "@/lib/api";
import { isQuestion, TYPE_LABEL } from "@/lib/format";
import type { EntityRef } from "@/lib/types";
import { useWorkspace } from "@/lib/workspace";
import { NodeGlyph } from "@/components/ui/NodeGlyph";

function UnifiedSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<EntityRef[]>([]);
  const [cursor, setCursor] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const question = isQuestion(q);

  useEffect(() => {
    let live = true;
    if (!q.trim() || question) {
      setHits([]);
      return;
    }
    api.searchEntities(q).then((r) => live && setHits(r)).catch(() => live && setHits([]));
    return () => {
      live = false;
    };
  }, [q, question]);

  useEffect(() => setCursor(0), [hits, question]);

  // "/" focuses search, as in most research tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const options: { key: string; label: React.ReactNode; go: () => void }[] = [];
  if (q.trim()) {
    if (question) {
      options.push({
        key: "ask",
        label: (
          <span className="flex w-full items-center justify-between">
            <span className="truncate">{q.trim()}</span>
            <span className="ml-4 shrink-0 font-medium text-ink">Ask Clew ↵</span>
          </span>
        ),
        go: () => router.push(`/ask?q=${encodeURIComponent(q.trim())}`),
      });
    } else {
      for (const h of hits) {
        options.push({
          key: h.id,
          label: (
            <span className="flex w-full items-center gap-2.5">
              <NodeGlyph type={h.type} size={14} />
              <span className="truncate">{h.name}</span>
              <span className="ml-auto text-2xs text-ink-2">{TYPE_LABEL[h.type]}</span>
            </span>
          ),
          go: () => router.push(`/entities/${encodeURIComponent(h.id)}`),
        });
      }
      options.push({
        key: "ask-anyway",
        label: (
          <span className="flex w-full items-center justify-between text-ink-2">
            <span>Ask as a question</span>
            <span className="font-medium text-ink">Ask Clew</span>
          </span>
        ),
        go: () => router.push(`/ask?q=${encodeURIComponent(q.trim())}`),
      });
    }
  }

  const choose = (i: number) => {
    options[i]?.go();
    setOpen(false);
    setQ("");
    inputRef.current?.blur();
  };

  return (
    <div className="relative min-w-0 flex-1">
      <label htmlFor="global-search" className="sr-only">
        Search entities or ask a question
      </label>
      <input
        id="global-search"
        ref={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(c + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(c - 1, 0));
          } else if (e.key === "Enter" && options.length) {
            e.preventDefault();
            choose(cursor);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-activedescendant={open && options[cursor] ? `${listId}-${cursor}` : undefined}
        placeholder="Search an entity, or ask a question"
        className="field w-full sm:pr-10"
        autoComplete="off"
      />
      <kbd className="pointer-events-none absolute hidden sm:block right-2.5 top-1/2 -translate-y-1/2 rounded-sm border border-rule px-1.5 font-mono text-2xs text-ink-2">
        /
      </kbd>
      {open && options.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 overflow-hidden rounded border border-rule bg-raised py-1 text-sm"
        >
          {question && <li className="eyebrow px-3 pb-1 pt-1.5">Question</li>}
          {!question && hits.length > 0 && <li className="eyebrow px-3 pb-1 pt-1.5">Entities</li>}
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === cursor}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
              onMouseEnter={() => setCursor(i)}
              className={clsx("flex h-9 cursor-pointer items-center px-3", i === cursor ? "bg-sunken text-ink" : "text-ink")}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WorkspaceSwitcher({ stacked = false }: { stacked?: boolean }) {
  const { workspaces, workspace, setWorkspace } = useWorkspace();
  return (
    <label className={clsx("flex text-sm", stacked ? "flex-col gap-1.5" : "items-center gap-2")}>
      <span className="eyebrow">Workspace</span>
      <select
        value={workspace?.id ?? ""}
        onChange={(e) => setWorkspace(e.target.value)}
        className={clsx("field h-8 pr-7", stacked && "w-full text-[0.8125rem]")}
        disabled={!workspaces.length}
      >
        {!workspaces.length && <option>Loading…</option>}
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DateControl() {
  const { dateMode, setDateMode, date, setDate } = useWorkspace();
  return (
    <fieldset className="flex min-w-0 items-center gap-2">
      <legend className="sr-only">Global date</legend>
      <div role="radiogroup" aria-label="Date mode" className="flex h-8 shrink-0 overflow-hidden rounded border border-rule bg-raised">
        {(["as_of", "known_at"] as const).map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={dateMode === m}
            onClick={() => setDateMode(m)}
            title={m === "as_of" ? "The world on a date" : "What the corpus knew on a date"}
            className={clsx(
              "px-2.5 font-mono text-[0.75rem] transition-colors",
              dateMode === m ? "bg-ink text-raised" : "text-ink-2 hover:text-ink",
            )}
          >
            {m}
          </button>
        ))}
      </div>
      <input
        type="date"
        aria-label={dateMode === "as_of" ? "The world as of" : "What the corpus knew at"}
        value={date ?? ""}
        onChange={(e) => setDate(e.target.value || null)}
        className="field h-8 w-[8.75rem] min-w-0 font-mono sm:w-[9.5rem] text-[0.8125rem]"
      />
      {date ? (
        <button onClick={() => setDate(null)} className="btn-quiet text-2xs">
          Now
        </button>
      ) : (
        <span className="w-9 text-2xs text-ink-2">latest</span>
      )}
    </fieldset>
  );
}

export function TopBar({ onMenu }: { onMenu?: () => void }) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule bg-surface px-4 py-2 sm:px-6 lg:h-14 lg:flex-nowrap lg:py-0">
      <div className="flex min-w-0 flex-1 items-center gap-3 lg:max-w-[560px]">
        {onMenu && (
          <button onClick={onMenu} className="btn-quiet -ml-1 h-9 w-9 shrink-0 justify-center md:hidden" aria-label="Open navigation">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
              <path d="M2 4.5h14M2 9h14M2 13.5h14" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        )}
        <UnifiedSearch />
      </div>
      <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-2 lg:ml-auto lg:w-auto lg:flex-nowrap">
        {USE_MOCKS && (
          <span className="order-last ml-auto whitespace-nowrap rounded-sm border border-dashed border-ink-2 px-2 py-0.5 text-2xs font-medium uppercase tracking-[0.08em] text-ink-2">
            Sample data
          </span>
        )}
        <div className="hidden xl:block">
          <WorkspaceSwitcher />
        </div>
        <DateControl />
      </div>
    </header>
  );
}
