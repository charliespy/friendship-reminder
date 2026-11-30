/**
 * What a window was asked to show: the person a link from a contact card opened the app on (the app
 * shows them in People), or on the Mac, People or its Add person from the dropdown.
 */
import { useEffect, useRef, useState } from "react";
import { api, type ShowRequest } from "./api";

/**
 * A person to show, and when the link came (so the same person twice shows twice). `id` is null when
 * the card's link was to someone no longer in the list.
 */
export interface Shown {
  id: number | null;
  at: number;
}

/** What a link to someone no longer in the list says. */
export const NOT_IN_LIST = "That person isn't in your list on this device.";

/**
 * `onShow` runs as a request comes in (to open the People tab, say).
 *
 * Asks once when the window opens (the link may have started the app) and again whenever the app
 * says a request came in. The app hands each request to one window only.
 */
export function useShowRequest(onShow?: (request: ShowRequest) => void): Shown | null {
  const [shown, setShown] = useState<Shown | null>(null);
  // The latest callback, without asking again each time it changes.
  const callback = useRef(onShow);
  useEffect(() => {
    callback.current = onShow;
  });
  useEffect(() => {
    let live = true;
    const take = () =>
      api.takeShowRequest().then(
        (request) => {
          if (!live || request == null) return;
          if (request.show === "person") setShown({ id: request.id, at: Date.now() });
          else if (request.show === "missingPerson") setShown({ id: null, at: Date.now() });
          callback.current?.(request);
        },
        () => {},
      );
    take();
    const unlisten = api.onShowRequest(take);
    return () => {
      live = false;
      unlisten.then(
        (f) => f(),
        () => {},
      );
    };
  }, []);
  return shown;
}
