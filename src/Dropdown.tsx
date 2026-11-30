/** The menu bar dropdown: who to reach out to now, who's coming up, and the way to Settings. */
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { api, type Person, type View } from "./api";
import { Avatar } from "./components/Avatar";
import { UndoProvider } from "./components/UndoBar";
import { DoneButton } from "./DoneButton";
import { UpdateLine } from "./components/UpdateLine";
import { WhenLine } from "./components/WhenLine";
import { formatDay } from "./date";
import { useView } from "./useView";

/** How many upcoming people the dropdown lists. */
const UPCOMING = 5;

function DueRow({
  person,
  today,
  doneRef,
  onDoneStart,
  onDoneFailed,
}: {
  person: Person;
  today: string;
  doneRef: (el: HTMLButtonElement | null) => void;
  onDoneStart: () => void;
  onDoneFailed: () => void;
}) {
  return (
    <li className="person-row" data-testid="due-person" data-overdue={person.overdue}>
      <Avatar name={person.name} />
      <div className="person-text">
        <div className="person-name">{person.name}</div>
        <WhenLine person={person} today={today} />
      </div>
      <DoneButton
        person={person}
        today={today}
        buttonRef={doneRef}
        onStart={onDoneStart}
        onEnd={(ok) => {
          if (!ok) onDoneFailed();
        }}
      />
    </li>
  );
}

export function UpcomingRow({ person, today }: { person: Person; today: string }) {
  return (
    <li className="person-row" data-testid="upcoming-person">
      <Avatar name={person.name} />
      <div className="person-text">
        <div className="person-name">{person.name}</div>
        <WhenLine person={person} today={today} />
      </div>
    </li>
  );
}

/** The list itself, under `ReachOut`'s Undo line. */
function ReachOutList({
  view,
  addHint,
  showAll,
  afterDue,
}: {
  view: View;
  addHint: ReactNode;
  showAll?: () => void;
  afterDue?: ReactNode;
}) {
  const due = view.people.filter((p) => p.due);
  const later = view.people.filter((p) => !p.due);
  const upcoming = later.slice(0, UPCOMING);

  // A Done moves its row out of "Reach out now", taking the focused button with it. Focus then goes
  // to the Done button of the row that took its place (or the one before it), or to the
  // caught-up message when nobody is left, so keyboard users don't land back at the top.
  const doneButtons = useRef(new Map<number, HTMLButtonElement>());
  const caughtUp = useRef<HTMLParagraphElement>(null);
  const doneAt = useRef<{ id: number; index: number } | null>(null);
  useEffect(() => {
    const pending = doneAt.current;
    if (!pending || due.some((p) => p.id === pending.id)) return;
    doneAt.current = null;
    // Only if focus was lost with the row; never take it from somewhere the user moved it.
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = due[Math.min(pending.index, due.length - 1)];
    (next ? doneButtons.current.get(next.id) : caughtUp.current)?.focus();
  });

  return (
    <div className="dropdown-body">
      {view.unreadableFile && (
        <p className="banner" role="alert">
          Your saved list couldn't be read, so Friendship Reminder started fresh. The old file was kept at{" "}
          <span className="file-path">{view.unreadableFile}</span>.
        </p>
      )}
      {view.people.length === 0 ? (
        <div className="empty">
          <strong>Nobody here yet</strong>
          {addHint}
        </div>
      ) : (
        <>
          <section className="dropdown-section" aria-labelledby="due-label">
            <h2 className="section-label" id="due-label">
              Reach out now
            </h2>
            {due.length === 0 ? (
              <p className="caught-up" ref={caughtUp} tabIndex={-1}>
                You're all caught up.
              </p>
            ) : (
              <ul className="list due-list">
                {due.map((p, index) => (
                  <DueRow
                    key={p.id}
                    person={p}
                    today={view.today}
                    doneRef={(el) => {
                      if (el) doneButtons.current.set(p.id, el);
                      else doneButtons.current.delete(p.id);
                    }}
                    onDoneStart={() => (doneAt.current = { id: p.id, index })}
                    onDoneFailed={() => {
                      if (doneAt.current?.id === p.id) doneAt.current = null;
                    }}
                  />
                ))}
              </ul>
            )}
          </section>
          {afterDue}
          {upcoming.length > 0 && (
            <section className="dropdown-section" aria-labelledby="upcoming-label">
              <h2 className="section-label" id="upcoming-label">
                Coming up
              </h2>
              <ul className="list">
                {upcoming.map((p) => (
                  <UpcomingRow key={p.id} person={p} today={view.today} />
                ))}
              </ul>
              {showAll && later.length > upcoming.length && (
                <button type="button" className="btn btn-quiet btn-sm show-all" onClick={showAll}>
                  All {view.people.length} people…
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Who to reach out to now and who's coming up: the dropdown's list, and the iPhone's Today tab.
 * `addHint` says where to add people. `showAll`, when given, is a last line under "Coming up" for when
 * it can't list everyone: it opens the whole list. `afterDue` shows under "Reach out now", over "Coming up"
 * (the iPhone's notifications card).
 */
export function ReachOut(props: Parameters<typeof ReachOutList>[0]) {
  return (
    // Done's Undo shows in a line under the list.
    <UndoProvider>
      <ReachOutList {...props} />
    </UndoProvider>
  );
}

export function DropdownContent({ view }: { view: View }) {
  return (
    <>
      <ReachOut
        view={view}
        addHint={
          <>
            Add the people you want to keep up with, and Friendship Reminder will remind you when it's time.
            <button
              type="button"
              className="btn btn-outline empty-action"
              onClick={() => api.openPreferences("addPerson")}
            >
              Add people…
            </button>
          </>
        }
        showAll={() => api.openPreferences("people")}
      />
      <UpdateLine />
      <footer className="dropdown-footer">
        <button className="btn btn-quiet btn-sm" onClick={() => api.openPreferences()}>
          Settings…
        </button>
        <button className="btn btn-quiet btn-sm" onClick={() => api.quit()}>
          Quit Friendship Reminder
        </button>
      </footer>
    </>
  );
}

/**
 * The controls the arrow keys move between: the Done buttons, the list's own buttons and the footer's,
 * in order. With "Keyboard navigation" off in macOS (the default), Tab in WebKit skips buttons, so
 * these keys are how the keyboard reaches them.
 */
function stops(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("button:not(:disabled)")].filter((b) => !b.closest("dialog"));
}

/**
 * Keys for the dropdown, as in a Mac menu: Up and Down move between its buttons, Home and End to the
 * first and last (Return or Space presses the focused one), Command-comma opens Settings, Command-Q
 * quits, and Escape hides it.
 */
function onDropdownKey(e: KeyboardEvent, root: HTMLElement | null) {
  // Escape in Done's question closes just the question (it stops the key there).
  if (e.key === "Escape") {
    api.hideDropdown();
    return;
  }
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.shiftKey) return;
  if (e.metaKey) {
    if (e.key === ",") {
      e.preventDefault();
      api.openPreferences();
    } else if (e.key === "q" || e.key === "Q") {
      e.preventDefault();
      api.quit();
    }
    return;
  }
  if (!root || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  // Done's question (a dialog) and any field keep their own keys.
  const from = e.target instanceof HTMLElement ? e.target : null;
  if (from?.closest("dialog, input, textarea, select")) return;
  const all = stops(root);
  if (all.length === 0) return;
  e.preventDefault();
  const at = from ? all.indexOf(from) : -1;
  const to =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? all.length - 1
        : at < 0
          ? e.key === "ArrowDown"
            ? 0
            : all.length - 1
          : e.key === "ArrowDown"
            ? Math.min(at + 1, all.length - 1)
            : Math.max(at - 1, 0);
  all[to]!.focus();
  all[to]!.scrollIntoView?.({ block: "nearest" });
}

/** Room round Done's question while it's open, in points (it sits inset from the window's edges). */
const QUESTION_ROOM = 24;

/**
 * Fits the window to the list, so a short list isn't a tall empty window: it sends the height the
 * list needs, and the shell keeps it between its least and most (past which the list scrolls). In
 * the browser, the frame that stands in for the window follows (styles.css has the same limits).
 */
function useFitHeight(main: RefObject<HTMLElement | null>) {
  // What was sent last (none yet).
  const last = useRef(-1);
  useLayoutEffect(() => {
    const root = main.current;
    if (!root) return;
    const fit = () => {
      const parts = [...root.children] as HTMLElement[];
      // The list's own height: its box stretches no further than its content, up to the window's.
      const height = parts.reduce((sum, el) => {
        // Margins too: the box's height leaves them out.
        const style = getComputedStyle(el);
        const margins = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
        return sum + margins + (el.classList.contains("dropdown-body") ? el.scrollHeight : el.offsetHeight);
      }, 0);
      // Done's question sits over the list, in a layer of its own that adds nothing to the height:
      // while it is open, the window is tall enough for it too.
      const question = root.querySelector<HTMLElement>("dialog[open]");
      const want = Math.round(Math.max(height, question ? question.scrollHeight + QUESTION_ROOM : 0));
      if (want === last.current) return;
      last.current = want;
      api.fitDropdown(want).then(
        // In the browser, the frame that stands in for the window takes the height the app would.
        (got) => {
          if (document.documentElement.classList.contains("in-browser")) {
            document.documentElement.style.setProperty("--dropdown-height", `${got}px`);
          }
        },
        // Not resized (the window not ready yet, say): the same height is asked for again next time.
        () => {
          if (last.current === want) last.current = -1;
        },
      );
    };
    fit();
    // A row coming or going (a Done) resizes its list, and the Undo line its region: the observer
    // sees both (where there is one; jsdom, in tests, has none). Only when a part itself comes or goes (the list in place of "Loading…", a section
    // for the first person due) are the parts to watch looked up again.
    const PARTS =
      ".dropdown-header, .dropdown-body > *, .dropdown-section > *, .undo-region, .update-line, .dropdown-footer, dialog[open]";
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    const watchAll = () => {
      if (!watch) return;
      watch.disconnect();
      for (const el of root.querySelectorAll(PARTS)) watch.observe(el);
    };
    watchAll();
    const changes = new MutationObserver((records) => {
      const partsChanged = records.some(
        (r) =>
          r.type === "childList" &&
          (r.target === root || (r.target instanceof Element && r.target.matches(".dropdown-body, .dropdown-section"))),
      );
      // Done's question opened or closed: watched while open, so the observer sees it resize (the
      // date picker coming in, an error).
      const question = records.some((r) => r.attributeName === "open");
      if (partsChanged || question) {
        watchAll();
        fit();
      }
    });
    changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      watch?.disconnect();
      changes.disconnect();
    };
  }, [main]);
}

export function Dropdown() {
  const { view, loadError } = useView();
  const main = useRef<HTMLElement>(null);
  useFitHeight(main);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onDropdownKey(e, main.current);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="dropdown" ref={main}>
      <header className="dropdown-header">
        <h1 className="wordmark">Friendship Reminder</h1>
        {view && <span className="muted">{formatDay(view.today, view.today)}</span>}
      </header>
      {view ? (
        <DropdownContent view={view} />
      ) : (
        <p className="empty" role={loadError ? "alert" : undefined}>
          {loadError ?? "Loading…"}
        </p>
      )}
    </main>
  );
}
