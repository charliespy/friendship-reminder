/**
 * The line under a person's name that says when to reach out: "Missed Sat, Nov 14 · next Sat,
 * Nov 21", "Aim for Sat, Nov 21", or "In 4 weeks · Mon, Dec 14" (`whenParts`), after `before` when
 * given ("Monthly · aim for …" in People). Only the missed day is coloured. On iPhone a missed row's
 * days lose their weekdays ("Missed Nov 14 · next Nov 21"), so the line fits beside Done.
 */
import type { Person } from "../api";
import { whenParts } from "../date";
import { onPhone } from "../platform";

/** A phrase as it reads where it stands: capitalised to open the line, not after a "·". */
function placed(text: string, opens: boolean): string {
  const first = text.charAt(0);
  return (opens ? first.toUpperCase() : first.toLowerCase()) + text.slice(1);
}

export function WhenLine({ person, today, before }: { person: Person; today: string; before?: string }) {
  const phone = onPhone();
  const { missed, rest } = whenParts(person, today, phone);
  const when = placed(rest, !before && !missed);
  const missedText = missed && placed(missed, !before);
  // The whole line on hover, with the weekdays (the Mac's line can be cut short in a narrow window).
  const full = phone ? whenParts(person, today) : { missed, rest };
  const title = [before, full.missed && placed(full.missed, !before), placed(full.rest, !before && !full.missed)]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="person-meta" title={title}>
      {before && `${before} · `}
      {missedText && <span className="missed">{missedText}</span>}
      {missedText && " · "}
      {when}
    </div>
  );
}
