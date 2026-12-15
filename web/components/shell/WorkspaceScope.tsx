"use client";

import { useWorkspace } from "@/lib/workspace";
import { LoadingRows } from "@/components/ui/States";

/**
 * Renders the page only once the workspace is known, and remounts it when the workspace
 * changes, so every page fetches from the workspace shown in the picker.
 */
export function WorkspaceScope({ children }: { children: React.ReactNode }) {
  const { ready, workspace } = useWorkspace();
  if (!ready)
    return (
      <div className="px-10 py-10">
        <LoadingRows rows={4} label="Loading workspace" />
      </div>
    );
  return <div key={workspace?.id ?? "none"} className="contents">{children}</div>;
}
