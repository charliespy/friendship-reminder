import type { ReactNode } from "react";

/** A line symbol drawn like the tab bar's (24 pt, SF Symbols-style strokes), in a tinted rounded square. */
export function LineSymbol({ children }: { children: ReactNode }) {
  return (
    <span className="line-symbol" aria-hidden="true">
      <svg viewBox="0 0 24 24">{children}</svg>
    </span>
  );
}
