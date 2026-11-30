import type { ReactNode } from "react";
import { LineSymbol } from "./LineSymbol";

export interface GuideRow {
  title: string;
  text: string;
  /** The inside of a line symbol (paths on a 24-point grid). */
  symbol: ReactNode;
}

/**
 * A short list in the first-run guide (how the app works, what it does with Contacts): each row a
 * line symbol, a bold line, and a grey line under it, like iOS's welcome pages. `label` names the
 * list for screen readers.
 */
export function GuideRows({ rows, label }: { rows: GuideRow[]; label: string }) {
  return (
    <ul className="guide-how" aria-label={label}>
      {rows.map((row) => (
        <li key={row.title}>
          <LineSymbol>{row.symbol}</LineSymbol>
          <div>
            <strong>{row.title}</strong>
            <span>{row.text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
