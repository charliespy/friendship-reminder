/**
 * On iPhone, the app asks iOS to send notifications only once the user taps to turn them on: this
 * card, on Today, says what they are first. It shows once the list has people (and notifications
 * are on in Settings). "Not now" hides it until the app opens again; the second "Not now" for good
 * (on this iPhone), leaving it to Settings.
 */
import { useState } from "react";
import type { View } from "./api";
import { useFocusWhenGone } from "./useFocusWhenGone";
import { NOTIFY_TEXT, offersToAsk, type NotificationAccessState } from "./useNotificationAccess";

/** Where this iPhone keeps how many times "Not now" was pressed. */
const LATER_KEY = "notify-card-not-now";

/** How many times "Not now" was pressed on this iPhone (0 when it can't be read). */
function laterCount(): number {
  try {
    return Number(localStorage.getItem(LATER_KEY)) || 0;
  } catch {
    return 0;
  }
}

function countLater() {
  try {
    localStorage.setItem(LATER_KEY, String(laterCount() + 1));
  } catch {
    // Not kept: the card comes back next time, as before.
  }
}

/** `afterClose`: where focus goes when the card goes away with its focused button. */
export function NotifyCard({
  view,
  notify,
  afterClose,
}: {
  view: View;
  notify: NotificationAccessState;
  afterClose: () => HTMLElement | null;
}) {
  // Hidden for now, or for good after a second "Not now".
  const [later, setLater] = useState(() => laterCount() >= 2);
  const shown = !later && offersToAsk(view, notify.access);
  const focus = useFocusWhenGone(shown, afterClose);
  const notNow = () => {
    countLater();
    setLater(true);
  };
  if (!shown) return null;
  return (
    <section className="card notify-card" aria-labelledby="notify-title" {...focus}>
      <h3 id="notify-title">Get a notification on the day</h3>
      <p className="muted">{NOTIFY_TEXT}</p>
      {notify.error && (
        <p className="error" role="alert">
          {notify.error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-quiet" disabled={notify.busy} onClick={notNow}>
          Not now
        </button>
        <button type="button" className="btn btn-primary" disabled={notify.busy} onClick={notify.allow}>
          Turn on notifications
        </button>
      </div>
    </section>
  );
}
