/** Preferences › People: add, edit, mark done and delete the people Friendship Reminder reminds you about. */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { api, errorField, type IsoDate, type Person, type View } from "./api";
import { Avatar } from "./components/Avatar";
import { UndoProvider } from "./components/UndoBar";
import { ContactPicker, matches } from "./ContactPicker";
import { DoneButton } from "./DoneButton";
import { whenParts } from "./date";
import { FREQUENCIES, frequencyLabel } from "./format";
import type { Shown } from "./useShownPerson";
import { useAction } from "./useView";

interface Draft {
  name: string;
  frequencyDays: number;
  lastConnected: string;
}

/** The form's fields, named as the commands' arguments (what an error's `field` says). */
type FormField = "name" | "frequencyDays" | "lastConnected";
const FORM_FIELDS: readonly string[] = ["name", "frequencyDays", "lastConnected"];

/** From this many people on, a search field filters the list. */
const SEARCH_FROM = 13;

function PersonForm({
  initial,
  today,
  heading,
  submitLabel,
  onSubmit,
  onCancel,
  onImport,
  onDelete,
}: {
  initial: Draft;
  today: string;
  /** Shown over the fields, and names the form ("Edit Theo Marsh"); the submit label otherwise. */
  heading?: string;
  submitLabel: string;
  /** `opened` is the draft as the form first showed it. */
  onSubmit: (d: Draft, opened: Draft) => Promise<unknown>;
  onCancel: () => void;
  /** Add person only: offers picking people from Contacts instead of typing. */
  onImport?: () => void;
  /** Edit only: deletes the person, after asking. */
  onDelete?: () => Promise<unknown>;
}) {
  const [opened] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const { run, busy, error, setError } = useAction();
  // The field the error is about, when the core says (it shows under that field).
  const [errorFor, setErrorFor] = useState<FormField | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const id = useId();
  const headingId = `${id}-heading`;
  const errorId = `${id}-error`;
  // A save can finish after the form was closed another way (e.g. Edit on someone else); then
  // there's nothing left to close, and no focus to send back.
  const mounted = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  // Opened in place of a row further down: bring all of it into view.
  useEffect(() => {
    if (heading) formRef.current?.scrollIntoView?.({ block: "nearest" });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(async () => {
      try {
        await onSubmit({ ...draft, name: draft.name.trim() }, opened);
      } catch (err) {
        const field = errorField(err);
        setErrorFor(field && FORM_FIELDS.includes(field) ? (field as FormField) : null);
        throw err;
      }
    });
    if (ok && mounted.current) onCancel();
  };
  const change = (d: Partial<Draft>) => {
    setDraft({ ...draft, ...d });
    if (error && !busy) setError(null);
  };
  /** The error under `field`, and what its input needs to point at it. */
  const fieldError = (field: FormField) => (error && errorFor === field ? error : null);
  const describe = (field: FormField) =>
    fieldError(field) ? { "aria-invalid": true, "aria-describedby": errorId } : {};
  const errorLine = (text: string | null): ReactNode =>
    text && (
      <p className="error" role="alert" id={errorId}>
        {text}
      </p>
    );
  return (
    <form
      ref={formRef}
      className={heading ? "form-inline" : "card form-card"}
      onSubmit={submit}
      aria-label={heading ? undefined : submitLabel}
      aria-labelledby={heading ? headingId : undefined}
      noValidate
    >
      {heading && (
        <h3 className="form-heading" id={headingId}>
          {heading}
        </h3>
      )}
      {onImport && (
        <div className="import-row">
          <span className="choice-text">Add one or more people from your contacts.</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={onImport}>
            Add from Contacts…
          </button>
        </div>
      )}
      <div className="form-row person-fields">
        <div className="field-wrap field-name">
          <label className="field">
            <span>Name</span>
            <input
              className="input"
              value={draft.name}
              maxLength={100}
              autoFocus
              onChange={(e) => change({ name: e.target.value })}
              placeholder="Who do you want to keep up with?"
              {...describe("name")}
            />
          </label>
          {errorLine(fieldError("name"))}
        </div>
        <div className="field-wrap">
          <label className="field">
            <span>How often</span>
            <select
              className="input"
              value={draft.frequencyDays}
              onChange={(e) => change({ frequencyDays: Number(e.target.value) })}
              {...describe("frequencyDays")}
            >
              {FREQUENCIES.map((f) => (
                <option key={f.days} value={f.days}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          {errorLine(fieldError("frequencyDays"))}
        </div>
        <div className="field-wrap">
          <label className="field">
            <span>Last in touch</span>
            <input
              className="input"
              type="date"
              value={draft.lastConnected}
              max={today}
              min="1900-01-01"
              onChange={(e) => change({ lastConnected: e.target.value })}
              {...describe("lastConnected")}
            />
          </label>
          {errorLine(fieldError("lastConnected"))}
        </div>
      </div>
      {errorFor === null && errorLine(error)}
      {confirmingDelete ? (
        <div className="form-actions confirm-actions" role="group" aria-label={`Delete ${opened.name}`}>
          <span className="confirm-text">
            <strong>Delete {opened.name}?</strong> This can't be undone.
          </span>
          <button type="button" className="btn btn-quiet" autoFocus onClick={() => setConfirmingDelete(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() => onDelete && void run(onDelete).then((ok) => ok && setConfirmingDelete(false))}
          >
            Delete
          </button>
        </div>
      ) : (
        <div className="form-actions">
          {onDelete && (
            <button type="button" className="btn btn-quiet btn-destructive" onClick={() => setConfirmingDelete(true)}>
              Delete…
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !draft.name.trim() || !draft.lastConnected}>
            {submitLabel}
          </button>
        </div>
      )}
    </form>
  );
}

/** What a row says about the person: the frequency, then when to reach out (only "Missed…" in orange). */
function PersonText({ person, today }: { person: Person; today: string }) {
  const { missed, rest } = whenParts(person, today);
  const frequency = frequencyLabel(person.frequencyDays);
  const full = [frequency, missed, rest].filter(Boolean).join(" · ");
  return (
    <div className="person-text">
      <div className="person-name">
        <span className="person-name-text">{person.name}</span>
        {person.due &&
          (person.overdue ? <span className="tag tag-missed">Missed</span> : <span className="tag tag-due">Due</span>)}
      </div>
      <div className="person-meta" title={full}>
        {frequency} · {missed && <span className="missed">{missed}</span>}
        {missed && " · "}
        {rest}
      </div>
    </div>
  );
}

function PersonRow({
  person,
  today,
  highlighted,
  selecting,
  selected,
  onSelect,
  onEdit,
  onDoneStart,
  onDoneEnd,
  selectRef,
  doneRef,
  editRef,
}: {
  person: Person;
  today: string;
  /** Just opened from their contact card. */
  highlighted: boolean;
  /** Select mode: the whole row ticks the person, and Done and Edit step aside. */
  selecting: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onEdit: () => void;
  /** Called when Done is pressed, before the command runs. */
  onDoneStart: (on: IsoDate) => void;
  /** Called when the Done command has finished, with whether it worked. */
  onDoneEnd: (ok: boolean) => void;
  selectRef: (el: HTMLInputElement | null) => void;
  doneRef: (el: HTMLButtonElement | null) => void;
  editRef: (el: HTMLButtonElement | null) => void;
}) {
  const classes = ["list-row", "people-row"];
  if (highlighted) classes.push("is-highlighted");
  if (selecting) classes.push("is-selecting");
  if (selecting && selected) classes.push("is-selected");
  return (
    <li
      className={classes.join(" ")}
      data-testid="person-row"
      data-person-id={person.id}
      data-overdue={person.overdue}
    >
      {selecting ? (
        <label className="people-select">
          <input
            ref={selectRef}
            type="checkbox"
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
            aria-label={`Select ${person.name}`}
          />
          <Avatar name={person.name} />
          <PersonText person={person} today={today} />
        </label>
      ) : (
        <>
          <Avatar name={person.name} />
          <PersonText person={person} today={today} />
          <DoneButton person={person} today={today} buttonRef={doneRef} onStart={onDoneStart} onEnd={onDoneEnd} />
          <button ref={editRef} className="btn btn-quiet btn-sm" onClick={onEdit} aria-label={`Edit ${person.name}`}>
            Edit
          </button>
        </>
      )}
    </li>
  );
}

/** How long a person opened from their contact card stays highlighted. */
const HIGHLIGHT_MS = 2500;

/**
 * `shown`: a person to bring into view, opened from their contact card.
 * `focusAdd`: changes when another screen sends the user here to add someone (Today's "Add people"):
 * focus goes to Add person, or with adding open already, to where the form or picker starts.
 */
export function PeoplePane(props: { view: View; shown?: Shown | null; focusAdd?: number }) {
  return (
    <UndoProvider>
      <People {...props} />
    </UndoProvider>
  );
}

function People({
  view,
  shown = null,
  focusAdd = 0,
}: {
  view: View;
  shown?: Shown | null;
  focusAdd?: number;
}) {
  const [adding, setAdding] = useState(false);
  // The picker in place of the form: from Add person's "Add from Contacts" (Cancel goes back to
  // the form), or straight from the empty list's "Add from Contacts" (Cancel goes back to the list).
  const [importing, setImporting] = useState<false | "fromForm" | "direct">(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [query, setQuery] = useState("");
  const del = useAction();

  const empty = view.people.length === 0;
  const selecting = selectMode && !empty;
  const searchable = view.people.length >= SEARCH_FROM;
  const people = searchable && query.trim() ? view.people.filter((p) => matches(p.name, query)) : view.people;

  // Forget selections of people who are gone.
  const present = new Set(view.people.map((p) => p.id));
  const chosen = [...selected].filter((id) => present.has(id));
  const allChosen = people.length > 0 && people.every((p) => chosen.includes(p.id));

  // When a form closes, focus goes back to the button that opened it (Add person, or the person's
  // Edit), so keyboard and screen reader users don't land back at the top of the window. After a
  // delete, it goes to the checkbox (or, from the edit form, the Edit button) of the person who takes
  // the first deleted person's place (or the one before, if the deleted people were at the end), or
  // to the first way to add someone when nobody is left. After a Done, the list re-sorts and moves
  // the person's row, which drops focus: it goes back to their Done button in its new place.
  const section = useRef<HTMLElement>(null);

  // Opened from a contact card: scroll to the person and light up their row for a moment.
  const [faded, setFaded] = useState<Shown | null>(null);
  const highlighted = shown && shown !== faded ? shown.id : null;
  // Someone filtered out by a search wouldn't be there to show: a new person shown clears it.
  const [searchedFor, setSearchedFor] = useState(shown);
  if (shown !== searchedFor) {
    setSearchedFor(shown);
    if (shown) setQuery("");
  }
  useEffect(() => {
    if (!shown) return;
    section.current
      ?.querySelector<HTMLElement>(`[data-person-id="${shown.id}"]`)
      ?.scrollIntoView?.({ block: "center" });
    const timer = setTimeout(() => setFaded(shown), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  const addButton = useRef<HTMLButtonElement>(null);
  const selectButton = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<number, HTMLButtonElement>());
  const checkboxes = useRef(new Map<number, HTMLInputElement>());
  const doneButtons = useRef(new Map<number, HTMLButtonElement>());
  const returnFocus = useRef<
    | "add"
    | "select"
    | number
    | { deleted: number[]; next: number | null; to: "select" | "edit" }
    | { done: number; on: IsoDate; before: View; finished: boolean }
    | null
  >(null);
  // Opens adding: the form, or the picker (from the empty list, Cancel goes back to the list).
  const startAdding = (picker: false | "direct") => {
    setAdding(true);
    setImporting(picker);
    setEditing(null);
    setSelectMode(false);
  };
  useEffect(() => {
    if (!focusAdd) return;
    (
      addButton.current ??
      section.current?.querySelector<HTMLElement>("[data-focus], form input, .picker input, .empty-actions .btn")
    )?.focus();
  }, [focusAdd]);
  // Closes Contacts and adding altogether, back to the list with focus on Add person.
  const closeImport = () => {
    returnFocus.current = "add";
    setImporting(false);
    setAdding(false);
  };
  // Re-renders the pane when a Done command finishes (its busy state lives in the row).
  const [, setDoneFinished] = useState(0);
  useEffect(() => {
    const target = returnFocus.current;
    if (target === null) return;
    // The new view can arrive after the command returns: wait until it no longer shows the deleted
    // people. After a Done, the new view can come before or after the command returns (the macOS
    // app sends it first): wait for both, so the Done button is enabled again, and for a newer view
    // than the one Done was pressed in that shows the person as done on the day picked, is gone, or is a new day
    // (then the target is used up either way, so it can't take focus later).
    if (typeof target === "object" && "deleted" in target && target.deleted.some((id) => present.has(id))) return;
    if (typeof target === "object" && "done" in target) {
      const person = view.people.find((p) => p.id === target.done);
      const newDay = view.today !== target.before.today;
      if (!target.finished || view === target.before || (person && person.lastConnected !== target.on && !newDay)) {
        return;
      }
    }
    returnFocus.current = null;
    // Only if focus was lost; never take it from somewhere the user moved it.
    if (document.activeElement && document.activeElement !== document.body) return;
    // With nobody left, Add person is hidden: the empty list's first way to add someone, or the add
    // form's first field when it is open.
    const firstAdd = () =>
      addButton.current ?? section.current?.querySelector<HTMLElement>("form input, .empty-actions .btn");
    if (typeof target === "object" && "done" in target) {
      doneButtons.current.get(target.done)?.focus();
    } else if (typeof target === "object") {
      const map = target.to === "edit" ? editButtons.current : checkboxes.current;
      const next = target.next === null ? undefined : map.get(target.next);
      (next ?? firstAdd())?.focus();
    } else if (target === "add") {
      firstAdd()?.focus();
    } else if (target === "select") {
      selectButton.current?.focus();
    } else {
      editButtons.current.get(target)?.focus();
    }
  });

  const select = (id: number, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
    setConfirming(false);
    del.setError(null);
  };

  const selectAll = (on: boolean) => {
    const next = new Set(chosen);
    for (const p of people) {
      if (on) next.add(p.id);
      else next.delete(p.id);
    }
    setSelected(next);
    setConfirming(false);
    del.setError(null);
  };

  const startSelecting = () => {
    setSelectMode(true);
    setSelected(new Set());
    setConfirming(false);
    del.setError(null);
  };

  const stopSelecting = () => {
    // The Done button is about to turn back into Select; focus goes with it.
    if (section.current?.contains(document.activeElement)) returnFocus.current = "select";
    setSelectMode(false);
    setSelected(new Set());
    setConfirming(false);
    del.setError(null);
  };

  /** Who takes the first of `ids`' place once they're gone: the next person who stays, else the one before. */
  const successor = (ids: number[]) => {
    const list = view.people;
    const first = list.findIndex((p) => ids.includes(p.id));
    const stays = (p: Person) => !ids.includes(p.id);
    return (list.slice(first).find(stays) ?? list.slice(0, first).findLast(stays))?.id ?? null;
  };

  const deleteChosen = async () => {
    const next = successor(chosen);
    if (await del.run(() => api.deletePeople(chosen))) {
      returnFocus.current = { deleted: chosen, next, to: "select" };
      setSelected(new Set());
      setConfirming(false);
      // Close the edit form only if its person was deleted; another person's edit stays open.
      if (editing !== null && chosen.includes(editing)) setEditing(null);
    }
  };

  const deleteEditing = async (id: number) => {
    const next = successor([id]);
    await api.deletePeople([id]);
    returnFocus.current = { deleted: [id], next, to: "edit" };
    setEditing(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!selecting) return;
    const typing = (e.target as HTMLElement).matches?.("input:not([type=checkbox]), textarea, select");
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a" && !typing) {
      e.preventDefault();
      selectAll(true);
    } else if (e.key === "Escape" && !e.defaultPrevented && !(typing && query)) {
      e.preventDefault();
      stopSelecting();
    }
  };

  const editForm = (p: Person) => (
    <PersonForm
      key={p.id}
      initial={{ name: p.name, frequencyDays: p.frequencyDays, lastConnected: p.lastConnected }}
      today={view.today}
      heading={`Edit ${p.name}`}
      submitLabel="Save changes"
      onSubmit={(d, opened) =>
        api.updatePerson({
          id: p.id,
          name: d.name,
          frequencyDays: d.frequencyDays,
          ...(d.lastConnected !== opened.lastConnected && { lastConnected: d.lastConnected }),
        })
      }
      onCancel={() => ((returnFocus.current = p.id), setEditing(null))}
      onDelete={() => deleteEditing(p.id)}
    />
  );

  return (
    <section ref={section} aria-labelledby="people-title" onKeyDown={onKeyDown} className="people-pane">
      <header className="pane-header">
        <div>
          <h2 id="people-title">People</h2>
          <p>Who you want to keep up with, and how often.</p>
        </div>
        {!empty && !adding && editing === null && (
          <div className="pane-header-actions">
            <button
              ref={selectButton}
              type="button"
              className={selecting ? "btn btn-quiet select-toggle is-on" : "btn btn-quiet select-toggle"}
              onClick={selecting ? stopSelecting : startSelecting}
            >
              {selecting ? "Done" : "Select"}
            </button>
            {!selecting && (
              <button ref={addButton} id="add-person" className="btn btn-primary" onClick={() => startAdding(false)}>
                Add person
              </button>
            )}
          </div>
        )}
      </header>

      {adding &&
        (importing ? (
          <div className="form-card-spacing">
            <ContactPicker
              closeLabel="Cancel"
              onClose={importing === "direct" ? closeImport : () => setImporting(false)}
              onAdded={closeImport}
              onAddByName={() => setImporting(false)}
            />
          </div>
        ) : (
          <PersonForm
            initial={{ name: "", frequencyDays: 30, lastConnected: view.today }}
            today={view.today}
            submitLabel="Add person"
            onSubmit={(d) => api.addPerson(d)}
            onCancel={() => ((returnFocus.current = "add"), setAdding(false))}
            onImport={() => setImporting("fromForm")}
          />
        ))}

      {searchable && (
        <div className="people-search">
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Escape clears the search first; a second one leaves select mode.
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
            placeholder="Search"
            aria-label="Search people"
          />
        </div>
      )}

      {empty ? (
        !adding && (
          <div className="card empty">
            <strong>Nobody yet</strong>
            Add someone, and Friendship Reminder will remind you when it's time to reach out.
            <span className="empty-actions">
              {/* Takes Add person's place (and id, where the guide sends focus) while it is hidden. */}
              <button id="add-person" type="button" className="btn btn-primary" onClick={() => startAdding("direct")}>
                Add from Contacts…
              </button>
              <button type="button" className="btn btn-outline" onClick={() => startAdding(false)}>
                Add by name
              </button>
            </span>
          </div>
        )
      ) : people.length === 0 ? (
        <p className="card empty people-no-match" role="status">
          Nobody called “{query.trim()}”.
        </p>
      ) : (
        <ul className={selecting ? "list card people-list is-selecting" : "list card people-list"}>
          {people.map((p) =>
            editing === p.id && !selecting ? (
              <li key={p.id} className="list-row edit-row" data-testid="person-row" data-person-id={p.id}>
                {editForm(p)}
              </li>
            ) : (
              <PersonRow
                key={p.id}
                person={p}
                today={view.today}
                highlighted={highlighted === p.id}
                selecting={selecting}
                selected={chosen.includes(p.id)}
                onSelect={(on) => select(p.id, on)}
                onEdit={() => (setEditing(p.id), setAdding(false))}
                // `view` here is the one Done was pressed in.
                onDoneStart={(on) => (returnFocus.current = { done: p.id, on, before: view, finished: false })}
                onDoneEnd={(ok) => {
                  const target = returnFocus.current;
                  if (typeof target !== "object" || target === null || !("done" in target) || target.done !== p.id) return;
                  if (ok) {
                    target.finished = true;
                    setDoneFinished((n) => n + 1);
                  } else {
                    returnFocus.current = null;
                  }
                }}
                selectRef={(el) => {
                  if (el) checkboxes.current.set(p.id, el);
                  else checkboxes.current.delete(p.id);
                }}
                doneRef={(el) => {
                  if (el) doneButtons.current.set(p.id, el);
                  else doneButtons.current.delete(p.id);
                }}
                editRef={(el) => {
                  if (el) editButtons.current.set(p.id, el);
                  else editButtons.current.delete(p.id);
                }}
              />
            ),
          )}
        </ul>
      )}

      {selecting && (
        <div className="selection-bar" role="region" aria-label="Selected people">
          <span className="count">{chosen.length === 0 ? "None selected" : `${chosen.length} selected`}</span>
          {confirming ? (
            <>
              <span className="confirm-text">
                <strong>
                  Delete {chosen.length === 1 ? "1 person" : `${chosen.length} people`}?
                </strong>{" "}
                This can't be undone.
              </span>
              <button className="btn btn-quiet btn-sm" autoFocus onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button className="btn btn-danger btn-sm" disabled={del.busy} onClick={deleteChosen}>
                Delete
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-quiet btn-sm" disabled={people.length === 0} onClick={() => selectAll(!allChosen)}>
                {allChosen ? "Deselect all" : "Select all"}
              </button>
              <button
                className="btn btn-outline btn-sm"
                disabled={chosen.length === 0}
                onClick={() => setConfirming(true)}
              >
                Delete selected…
              </button>
            </>
          )}
          {del.error && <p className="error" role="alert">{del.error}</p>}
        </div>
      )}
    </section>
  );
}
