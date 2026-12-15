"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Workspace } from "./types";
import { api, setApiWorkspace } from "./api";

/** `as_of`: the world on a date. `known_at`: what the corpus knew on that date. */
export type DateMode = "as_of" | "known_at";

interface WorkspaceState {
  workspaces: Workspace[];
  workspace: Workspace | null;
  /** False until the workspace list has loaded (or failed to), so pages don't fetch the wrong one. */
  ready: boolean;
  setWorkspace: (id: string) => void;
  dateMode: DateMode;
  setDateMode: (m: DateMode) => void;
  /** ISO date, or null for "now / latest". */
  date: string | null;
  setDate: (d: string | null) => void;
  /** Request params for the API, from the global date control. */
  dateParams: { as_of?: string; known_at?: string };
}

const Ctx = createContext<WorkspaceState | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [wsId, setWsId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [dateMode, setDateMode] = useState<DateMode>("as_of");
  const [date, setDate] = useState<string | null>(null);

  useEffect(() => {
    api
      .workspaces()
      .then((ws) => {
        setWorkspaces(ws);
        const saved = typeof window !== "undefined" ? localStorage.getItem("clew.ws") : null;
        const id = ws.find((w) => w.id === saved)?.id ?? ws.find((w) => w.id === "default")?.id ?? ws[0]?.id ?? null;
        setApiWorkspace(id);
        setWsId(id);
      })
      .catch(() => setWorkspaces([]))
      .finally(() => setReady(true));
  }, []);

  const setWorkspace = useCallback((id: string) => {
    setApiWorkspace(id);
    setWsId(id);
    localStorage.setItem("clew.ws", id);
  }, []);

  const value = useMemo<WorkspaceState>(
    () => ({
      workspaces,
      workspace: workspaces.find((w) => w.id === wsId) ?? null,
      ready,
      setWorkspace,
      dateMode,
      setDateMode,
      date,
      setDate,
      dateParams: date ? { [dateMode]: date } : {},
    }),
    [workspaces, wsId, ready, setWorkspace, dateMode, date],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace outside WorkspaceProvider");
  return v;
}
