"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/shell/Sidebar";
import { TopBar } from "@/components/shell/TopBar";

/**
 * The app frame. From md up the sidebar is always visible; below md it becomes a
 * drawer opened from the menu button in the top bar.
 */
export function Shell({ children }: { children: React.ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const path = usePathname();
  const drawerRef = useRef<HTMLDivElement>(null);

  // Close on navigation.
  useEffect(() => setNavOpen(false), [path]);

  useEffect(() => {
    if (!navOpen) return;
    drawerRef.current?.querySelector<HTMLElement>("a, button, select")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  return (
    <div className="flex h-full">
      <div className="hidden h-full md:block">
        <Sidebar />
      </div>
      {navOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div aria-hidden className="absolute inset-0 bg-ink opacity-30" onClick={() => setNavOpen(false)} />
          <div ref={drawerRef} className="absolute inset-y-0 left-0 max-w-[85vw]">
            <Sidebar onClose={() => setNavOpen(false)} />
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setNavOpen(true)} />
        <main id="main" className="min-h-0 flex-1 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
