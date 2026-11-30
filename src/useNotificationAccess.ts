import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, type NotificationAccess, type View } from "./api";

/**
 * Whether the app may send notifications, read again whenever the app comes back on screen (the
 * user may have changed it in iOS Settings), and a way to ask. `access` is null until read, and
 * "unknown" when it couldn't be read.
 */
export function useNotificationAccess() {
  const [access, setAccess] = useState<NotificationAccess | "unknown" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each read takes a number, and an answer to ask moves it on: an answer older than the latest
  // is dropped, so a slow read can't undo what the user just allowed.
  const latest = useRef(0);

  useEffect(() => {
    let live = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      const n = ++latest.current;
      api.notificationAccess().then(
        (a) => {
          if (!live || n !== latest.current) return;
          setAccess(a);
          // Whatever went wrong asking before is behind us once iOS has answered.
          if (a !== "notAsked") setError(null);
        },
        // Settings offers to ask (asking again only answers what iOS decided).
        () => live && n === latest.current && setAccess("unknown"),
      );
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, []);

  /**
   * Shows iOS's question (the first time) and keeps the answer: busy meanwhile, and the error kept.
   * Resolves to the answer, or null when asking failed.
   */
  const allow = useCallback(async (): Promise<NotificationAccess | null> => {
    setBusy(true);
    setError(null);
    try {
      const answer = await api.allowNotifications();
      // The user's answer wins over any read started while iOS was asking.
      ++latest.current;
      setAccess(answer);
      return answer;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  /** Puts away what went wrong asking, when the user moves on from where it was shown. */
  const clearError = useCallback(() => setError(null), []);

  return { access, allow, busy, error, clearError };
}

export type NotificationAccessState = ReturnType<typeof useNotificationAccess>;

/**
 * Whether to offer turning notifications on (iOS hasn't been asked yet): only once there's someone to
 * be reminded about, with notifications on in Settings. Today's card and the guide's last page both
 * ask. The Mac always answers "allowed" (its notifications need no question, see desktop.rs), so it
 * never offers.
 */
export function offersToAsk(view: View, access: NotificationAccessState["access"]): boolean {
  return access === "notAsked" && view.settings.notifications && view.people.length > 0;
}

/** What a notification is, said before iOS asks. */
export const NOTIFY_TEXT =
  "Friendship Reminder can send a notification on the morning it's time to reach out to someone. Next, iOS asks whether to allow it.";
