/**
 * "Marked Maya Chen as done · Undo": a short status line after a change that is easy to make by
 * mistake (a Done, removing blocked dates), with a way to take it back. It stays a few seconds, longer
 * while the pointer or focus is on it, and the next change replaces it.
 *
 * `UndoProvider` draws the line under what it wraps; anything inside offers an undo with
 * `useOfferUndo()`. Outside a provider there is nothing to offer it to, and nothing shows.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "../api";

/** How long the line stays, in milliseconds. */
export const UNDO_MS = 8000;

export interface UndoOffer {
  /** What was done: "Marked Maya Chen as done". */
  message: string;
  /** Takes it back. */
  undo: () => Promise<unknown>;
  /**
   * Where focus goes once it is taken back (the Undo button goes away with the line): a selector for
   * the control that stands for what came back, e.g. the person's Done button. The first one on
   * screen wins; it may take a moment to appear, with the new view.
   */
  focus?: string;
}

const UndoContext = createContext<((offer: UndoOffer) => void) | null>(null);

/** Offers an undo to the nearest `UndoProvider`, or `null` when there is none. */
export function useOfferUndo() {
  return useContext(UndoContext);
}

/** Focuses the first control on screen matching `selector`, trying for a second while the view catches up. */
function focusWhenShown(selector: string) {
  let tries = 0;
  const attempt = () => {
    // Never take focus from somewhere the user moved it.
    if (document.activeElement && document.activeElement !== document.body) return;
    const el = [...document.querySelectorAll<HTMLElement>(selector)].find(
      (e) => e.getClientRects().length > 0 || !e.closest("[hidden]"),
    );
    if (el && !el.matches(":disabled")) {
      el.focus();
      return;
    }
    if (++tries < 20) setTimeout(attempt, 50);
  };
  setTimeout(attempt, 0);
}

export function UndoProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<(UndoOffer & { key: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The line waits while the pointer or focus is on it, so it never goes from under someone reading
  // it or about to press Undo.
  const [held, setHeld] = useState(false);
  const seq = useRef(0);
  const bar = useRef<HTMLDivElement>(null);

  const offerUndo = useCallback((o: UndoOffer) => {
    setOffer({ ...o, key: ++seq.current });
    setError(null);
  }, []);

  useEffect(() => {
    if (!offer || held || busy) return;
    const timer = setTimeout(() => setOffer(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [offer, held, busy, error]);

  const undo = async () => {
    if (!offer) return;
    const taken = offer.key;
    const hadFocus = bar.current?.contains(document.activeElement) ?? false;
    setBusy(true);
    setError(null);
    try {
      await offer.undo();
      // Only this offer's line goes: a change made while the undo ran keeps its own.
      setOffer((o) => (o?.key === taken ? null : o));
      setHeld(false);
      if (hadFocus && offer.focus) focusWhenShown(offer.focus);
    } catch (e) {
      if (seq.current === taken) setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <UndoContext.Provider value={offerUndo}>
      {children}
      {/* Always there, so screen readers announce what comes into it. */}
      <div
        className="undo-region"
        role="status"
        ref={bar}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={(e) => {
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setHeld(false);
        }}
      >
        {offer && (
          <div className="undo-bar" key={offer.key} data-testid="undo-bar">
            <span className="undo-message">{error ? `Couldn't undo: ${error}` : offer.message}</span>
            <button type="button" className="btn btn-quiet btn-sm undo-button" disabled={busy} onClick={undo}>
              Undo
            </button>
          </div>
        )}
      </div>
    </UndoContext.Provider>
  );
}
