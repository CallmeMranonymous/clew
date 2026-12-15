"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { USE_MOCKS } from "@/lib/api";
import { WorkspaceSwitcher } from "@/components/shell/TopBar";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/ask", label: "Ask Clew" },
  { href: "/graph", label: "Graph" },
  { href: "/entities", label: "Entities" },
  { href: "/timeline", label: "Timeline" },
  { href: "/sources", label: "Sources" },
  { href: "/ingestion", label: "Ingestion" },
];

export function Wordmark() {
  return (
    <Link href="/" className="group flex items-center gap-2" aria-label="Clew, overview">
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden className="text-thread">
        {/* a ball of thread with its loose end leading out */}
        <circle cx="8" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.25" />
        <path d="M3.5 9.5c3 1.5 6 1.5 9 0M3.2 12.5c3 1.4 6.2 1.4 9.4-.2M5.5 6.5c2 3 2.2 6.5.4 10" fill="none" stroke="currentColor" strokeWidth="0.9" />
        <path d="M13.6 12.8c2.4.8 3.6 2.6 6.4 2.2" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
      </svg>
      <span className="font-serif text-[1.35rem] font-semibold leading-none tracking-tight text-ink">Clew</span>
    </Link>
  );
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <nav aria-label="Primary" className="flex h-full w-[200px] shrink-0 md:w-[188px] flex-col border-r border-rule bg-surface">
      <div className="flex h-14 items-center justify-between border-b border-rule px-5">
        <Wordmark />
        {onClose && (
          <button onClick={onClose} className="btn-quiet -mr-2 h-9 w-9 justify-center text-lg" aria-label="Close navigation">
            ×
          </button>
        )}
      </div>
      <ul className="flex flex-col py-3">
        {NAV.map((n) => (
          <li key={n.href}>
            <Link
              href={n.href}
              aria-current={active(n.href) ? "page" : undefined}
              className={clsx(
                "relative flex h-9 items-center px-5 text-[0.875rem] transition-colors",
                active(n.href) ? "font-medium text-ink" : "text-ink-2 hover:text-ink",
              )}
            >
              {active(n.href) && <span aria-hidden className="absolute inset-y-2 left-0 w-[2px] bg-thread" />}
              {n.label}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-auto border-t border-rule px-5 py-4">
        {/* The top bar only has room for the workspace picker from xl up. */}
        <div className="mb-4 xl:hidden">
          <WorkspaceSwitcher stacked />
        </div>
        <Link href="/system" className="text-2xs text-ink-2 hover:text-ink">
          Design system
        </Link>
        {USE_MOCKS && (
          <p className="mt-2 text-2xs leading-snug text-ink-2">
            Showing <span className="font-medium text-ink">sample data</span>. All entities and publishers are fictional.
          </p>
        )}
      </div>
    </nav>
  );
}
