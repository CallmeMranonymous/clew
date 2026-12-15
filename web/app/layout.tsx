import type { Metadata } from "next";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/source-serif-4/wght-italic.css";
import "@fontsource-variable/inter-tight";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { Shell } from "@/components/shell/Shell";
import { WorkspaceProvider } from "@/lib/workspace";
import { WorkspaceScope } from "@/components/shell/WorkspaceScope";

export const metadata: Metadata = {
  title: "Clew",
  description: "Source-grounded investigations. Every answer is a thread back to the sentence that supports it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="h-screen overflow-hidden">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-raised focus:px-3 focus:py-2">
          Skip to content
        </a>
        <WorkspaceProvider>
          <Shell>
            <WorkspaceScope>{children}</WorkspaceScope>
          </Shell>
        </WorkspaceProvider>
      </body>
    </html>
  );
}
