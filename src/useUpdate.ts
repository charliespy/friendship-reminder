/**
 * What's known about a new version of the Mac app, kept up to date as the app looks (src-tauri's
 * updates.rs, by friends-core's rules), and the way to look now or install it. `status` is null on
 * iPhone (TestFlight and the App Store update it) and until the Mac is ready. `error` is why what
 * this window asked for didn't work, or an install that failed (every window shows that), until
 * the app's next change.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type UpdateStatus } from "./api";
import { useAction } from "./useView";

export function useUpdate() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const action = useAction();
  const { setError } = action;
  // The newest view heard (events and answers can arrive in any order): an older one is dropped.
  const newest = useRef(-1);
  const take = useCallback(
    (s: UpdateStatus) => {
      if (s.seq <= newest.current) return;
      // Something changed since: what went wrong before is the app's to say now.
      if (newest.current >= 0) setError(null);
      newest.current = s.seq;
      // Not ready yet (the app hasn't started looking after updates): nothing to show.
      setStatus(s.current ? s : null);
    },
    [setError],
  );
  useEffect(() => {
    let live = true;
    // Listening first, then asking, so a change in between isn't missed. No such command (the
    // iPhone): nothing to show.
    const unlisten = Promise.resolve().then(() => api.onUpdateChanged((s) => live && take(s)));
    unlisten.catch(() => {});
    unlisten
      .then(() => api.updateStatus())
      .then(
        (s) => live && take(s),
        () => {},
      );
    return () => {
      live = false;
      unlisten.then(
        (f) => f(),
        () => {},
      );
    };
  }, [take]);
  const { run } = action;
  const check = useCallback(() => run(async () => take(await api.checkForUpdate())), [run, take]);
  // The app restarts into the new version when this works; it says it's installing meanwhile.
  const install = useCallback(
    () =>
      run(async () => {
        await api.installUpdate();
        take(await api.updateStatus());
      }),
    [run, take],
  );
  return { status, error: action.error ?? status?.installError ?? null, check, install };
}
