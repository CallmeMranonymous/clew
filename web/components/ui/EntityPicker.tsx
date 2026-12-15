"use client";

import { useEffect, useId, useState } from "react";
import clsx from "clsx";
import type { EntityRef } from "@/lib/types";
import { api } from "@/lib/api";
import { TYPE_LABEL } from "@/lib/format";
import { NodeGlyph } from "./NodeGlyph";

export function EntityPicker({ label, value, onChange }: { label: string; value: EntityRef | null; onChange: (e: EntityRef | null) => void }) {
  const [q, setQ] = useState(value?.name ?? "");
  const [hits, setHits] = useState<EntityRef[]>([]);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const id = useId();

  useEffect(() => setQ(value?.name ?? ""), [value]);
  useEffect(() => {
    let live = true;
    if (!q.trim() || q === value?.name) return setHits([]);
    api.searchEntities(q).then((r) => live && (setHits(r), setCursor(0))).catch(() => live && setHits([]));
    return () => {
      live = false;
    };
  }, [q, value?.name]);

  const pick = (e: EntityRef) => {
    onChange(e);
    setOpen(false);
  };

  return (
    <div className="relative min-w-[240px] flex-1">
      <label htmlFor={id} className="mb-1 block text-2xs text-ink-2">
        {label}
      </label>
      <div className="relative">
        {value && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
            <NodeGlyph type={value.type} />
          </span>
        )}
        <input
          id={id}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            if (value) onChange(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setCursor((c) => Math.min(c + 1, hits.length - 1)));
            if (e.key === "ArrowUp") (e.preventDefault(), setCursor((c) => Math.max(c - 1, 0)));
            if (e.key === "Enter" && hits[cursor]) (e.preventDefault(), pick(hits[cursor]));
          }}
          role="combobox"
          aria-expanded={open && hits.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={hits[cursor] ? `${id}-${cursor}` : undefined}
          autoComplete="off"
          placeholder="Type a name"
          className={clsx("field w-full", value && "pl-8 font-medium")}
        />
      </div>
      {open && hits.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 rounded border border-rule bg-raised py-1 text-sm">
          {hits.map((h, i) => (
            <li
              key={h.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === cursor}
              onMouseDown={(e) => (e.preventDefault(), pick(h))}
              onMouseEnter={() => setCursor(i)}
              className={clsx("flex h-8 cursor-pointer items-center gap-2 px-3", i === cursor && "bg-sunken")}
            >
              <NodeGlyph type={h.type} />
              {h.name}
              <span className="ml-auto text-2xs text-ink-2">{TYPE_LABEL[h.type]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
