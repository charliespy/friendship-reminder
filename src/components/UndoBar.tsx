/**
 * "Marked Maya Chen as done · Undo": a short status line after a change that is easy to make by
 * mistake (a Done, removing blocked dates), with a way to take it back. It stays a few seconds, longer
 * while the pointer or focus is on it, and the next change replaces it.
 *
 * `UndoProvider` draws the line under what it wraps; anything inside offers an undo with
 * `useOfferUndo()`. Outside a provider there is nothing to offer it to, and nothing shows.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorKind, errorMessage, type Answer } from "../api";

/** How long the line stays, in milliseconds. */
export const UNDO_MS = 8000;

export interface UndoOffer {
  /** What was done: "Marked Maya Chen as done". */
  message: string;
  /**
   * Where focus goes once it is taken back (the Undo button goes away with the line): a selector for
   * the control that stands for what came back, e.g. the person's Done button. The first one on
   * screen wins; it may take a moment to appear, with the new view.
   */
  focus?: string;
}

const UndoContext = createContext<((offer: UndoOffer & { token: number }) => void) | null>(null);

/**
 * Offers Undo for the change a command answered with (`answer`, its view), to the nearest
 * `UndoProvider`. Nothing shows outside a provider, or when the change can't be taken back (the
 * answer has no token: a Done that changed nothing, say).
 */
export function useOfferUndo() {
  const offer = useContext(UndoContext);
  return useCallback(
    (answer: Answer | undefined, o: UndoOffer) => {
      if (offer && answer?.undoToken !== undefined) offer({ ...o, token: answer.undoToken });
    },
    [offer],
  );
}

/** How long focus waits for what came back to appear, in milliseconds (the new view is on its way). */
const FOCUS_WAIT_MS = 3000;

/**
 * Focuses the control on screen matching `selector` once it's there and enabled: now, or as `scope`
 * (the screen the Undo line belongs to) changes when the new view arrives, for a few seconds at most.
 * The last match wins: something put back comes after any just like it (a blocked range added back
 * goes after an identical one).
 */
function focusWhenShown(selector: string, scope: Element) {
  const attempt = (): boolean => {
    // Never take focus from somewhere the user moved it. Focus still on the line (its Undo button,
    // until the line goes) isn't that.
    const active = document.activeElement;
    const onLine = active instanceof Element && active.closest(".undo-region") !== null;
    if (active && active !== document.body && !onLine) return true;
    // On screen: one hidden by CSS or [hidden] has no boxes.
    const el = [...scope.querySelectorAll<HTMLElement>(selector)].findLast((e) => e.getClientRects().length > 0);
    if (!el || el.matches(":disabled")) return false;
    el.focus();
    return true;
  };
  if (attempt()) return;
  const watch = new MutationObserver(() => {
    if (attempt()) stop();
  });
  const timer = setTimeout(() => stop(), FOCUS_WAIT_MS);
  const stop = () => {
    watch.disconnect();
    clearTimeout(timer);
  };
  watch.observe(scope, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
}

export function UndoProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<(UndoOffer & { token: number; key: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The core refused it (the person changed since, say): trying again can't work.
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  // The line waits while the pointer or focus is on it, so it never goes from under someone reading
  // it or about to press Undo. Each holds it on its own: one leaving doesn't let go of the other's.
  const [held, setHeld] = useState(false);
  const pointerOn = useRef(false);
  const focusOn = useRef(false);
  const hold = useCallback((h: { pointer?: boolean; focus?: boolean }) => {
    if (h.pointer !== undefined) pointerOn.current = h.pointer;
    if (h.focus !== undefined) focusOn.current = h.focus;
    setHeld(pointerOn.current || focusOn.current);
  }, []);
  // The line went, or was taken away, from under the pointer or focus: no leave or blur comes for it.
  const letGo = useCallback(() => hold({ pointer: false, focus: false }), [hold]);
  const seq = useRef(0);
  const bar = useRef<HTMLDivElement>(null);

  const offerUndo = useCallback((o: UndoOffer & { token: number }) => {
    setOffer({ ...o, key: ++seq.current });
    setError(null);
    setRefused(false);
    // A line taken away with focus or the pointer on it gets no blur or leave: start the new one free.
    letGo();
  }, [letGo]);

  // A window that goes away (the menu bar list hiding) gets no pointer-leave or blur for the line:
  // let go of it then, so it can't stay up until the window comes back.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && letGo();
    window.addEventListener("blur", letGo);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("blur", letGo);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [letGo]);

  useEffect(() => {
    if (!offer || held || busy) return;
    const timer = setTimeout(() => {
      setOffer(null);
      letGo();
    }, UNDO_MS);
    return () => clearTimeout(timer);
  }, [offer, held, busy, letGo]);

  const undo = async () => {
    if (!offer) return;
    const taken = offer.key;
    const hadFocus = bar.current?.contains(document.activeElement) ?? false;
    setBusy(true);
    setError(null);
    try {
      // The core takes it back as it kept it.
      await api.undo(offer.token);
      // Only this offer's line goes: a change made while the undo ran keeps its own, and its hold.
      if (seq.current === taken) {
        setOffer(null);
        letGo();
      }
      const scope = bar.current?.parentElement;
      if (hadFocus && offer.focus && scope) focusWhenShown(offer.focus, scope);
    } catch (e) {
      if (seq.current === taken) {
        setError(errorMessage(e));
        // A save that failed can be tried again; anything else can't.
        const retry = errorKind(e) === "storage";
        setRefused(!retry);
        // A pointer still on the line keeps it while the reason is read, until it leaves. Focus keeps
        // it only on a button that can be pressed again: one switched off keeps focus without a blur,
        // so the line could never go.
        hold({ focus: retry && (bar.current?.contains(document.activeElement) ?? false) });
      }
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
        onPointerEnter={() => hold({ pointer: true })}
        // A pointer that rested here while the line was let go (a new line, the window back) holds
        // it again once it moves.
        onPointerMove={() => pointerOn.current || hold({ pointer: true })}
        onPointerLeave={() => hold({ pointer: false })}
        // A switched-off button (a refused Undo) can't hold it: focus coming back to it, with the
        // window, would keep the line up for good.
        onFocus={(e) => (e.target as Element).matches(":disabled") || hold({ focus: true })}
        onBlur={(e) => {
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) hold({ focus: false });
        }}
      >
        {offer && (
          <div className="undo-bar" key={offer.key} data-testid="undo-bar">
            <span className="undo-message">{error ? `Couldn't undo: ${error}` : offer.message}</span>
            <button
              type="button"
              className="btn btn-quiet btn-sm undo-button"
              disabled={busy || refused}
              onClick={undo}
            >
              Undo
            </button>
          </div>
        )}
      </div>
    </UndoContext.Provider>
  );
}
