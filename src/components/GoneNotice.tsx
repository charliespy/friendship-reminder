/** Says so when a contact card's link was to someone no longer in the list, over People. */
import { useEffect, useState } from "react";
import { NOT_IN_LIST, type Shown } from "../useShowRequest";

/** How long the notice stays. */
const NOTICE_MS = 10_000;

export function GoneNotice({ shown }: { shown: Shown | null }) {
  const [over, setOver] = useState<Shown | null>(null);
  useEffect(() => {
    if (shown?.id !== null) return;
    const timer = setTimeout(() => setOver(shown), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  // Always there, so a screen reader hears the notice as it comes in.
  return (
    <p className="notice" role="status">
      {shown && shown.id === null && shown !== over ? NOT_IN_LIST : ""}
    </p>
  );
}
