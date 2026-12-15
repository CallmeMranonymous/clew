import type { Config } from "tailwindcss";

/**
 * Clew tokens. Every colour, font and radius used in the app lives here and in
 * app/globals.css (as CSS variables). Do not add values outside this file.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      surface: "var(--surface)",
      raised: "var(--raised)",
      sunken: "var(--sunken)",
      ink: "var(--ink)",
      "ink-2": "var(--ink-2)",
      "ink-3": "var(--ink-3)",
      rule: "var(--rule)",
      thread: "var(--thread)",
      "thread-wash": "var(--thread-wash)",
      verified: "var(--verified)",
    },
    fontFamily: {
      serif: ["var(--font-serif)"],
      sans: ["var(--font-sans)"],
      mono: ["var(--font-mono)"],
    },
    borderRadius: {
      none: "0",
      sm: "2px",
      DEFAULT: "4px",
      md: "6px",
      full: "9999px",
    },
    extend: {
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.02em" }],
      },
      transitionTimingFunction: {
        thread: "cubic-bezier(0.65, 0, 0.35, 1)",
      },
      boxShadow: {
        panel: "-1px 0 0 var(--rule)",
      },
    },
  },
  plugins: [],
};

export default config;
