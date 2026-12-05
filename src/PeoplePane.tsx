/** Preferences › People: add, edit, mark done and delete the people Friendship Reminder reminds you about. */
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api, type IsoDate, type Person, type View } from "./api";
import { Avatar } from "./components/Avatar";
import { GoneNotice } from "./components/GoneNotice";
import { UndoProvider } from "./components/UndoBar";
import { WhenLine } from "./components/WhenLine";
import { ContactPicker, matches } from "./ContactPicker";
import { FileButton, FileImport } from "./FileImport";
import { DoneButton } from "./DoneButton";
import { FREQUENCIES, frequencyLabel } from "./format";
import type { Shown } from "./useShowRequest";
import { successor } from "./successor";
import { useFieldErrors } from "./useFieldErrors";
import { useAction } from "./useView";

interface Draft {
  name: string;
  frequencyDays: number;
  lastConnected: string;
}

/** The form's fields, named as the commands' arguments (what an error's `field` says). */
const FORM_FIELDS = ["name", "frequencyDays", "lastConnected"] as const;

/** From this many people on, a search field filters the list. */
const SEARCH_FROM = 13;

function PersonForm({
  initial,
  today,
  who,
  submitLabel,
  onSubmit,
  onCancel,
  onImport,
  onFile,
  onDelete,
}: {
  initial: Draft;
  today: string;
  /**
   * Edit only: the person. The form opens in place of their row, shows them at its top as the row
   * did, and is named "Edit Theo Marsh"; Add's form is named by its submit label.
   */
  who?: Person;
  submitLabel: string;
  /** `opened` is the draft as the form first showed it. */
  onSubmit: (d: Draft, opened: Draft) => Promise<unknown>;
  onCancel: () => void;
  /** Add person only: offers picking people from Contacts instead of typing. */
  onImport?: () => void;
  /** Add person only: offers adding the people in a file (a spreadsheet), the one picked. */
  onFile?: (file: File) => void;
  /** Edit only: deletes the person, after asking. */
  onDelete?: () => Promise<unknown>;
}) {
  const [opened] = useState(initial);
  // Edit's header shows the person, on the day, as they were when the row opened (as the fields do).
  // Set only for Edit.
  const [shown] = useState(() => who && { person: who, today });
  const [draft, setDraft] = useState(initial);
  const { run, busy, error, setError } = useAction();
  // Under the field the error is about, when the core says.
  const errors = useFieldErrors(FORM_FIELDS, error);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Cancel on the delete question sends focus back to Delete…, which comes back in its place.
  const backToDelete = useRef(false);
  // A save can finish after the form was closed another way (e.g. Edit on someone else); then
  // there's nothing left to close, and no focus to send back.
  const mounted = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  // Opened in place of a row further down: bring all of it into view.
  useEffect(() => {
    if (shown) formRef.current?.scrollIntoView?.({ block: "nearest" });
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
    const ok = await run(() => errors.watch(() => onSubmit({ ...draft, name: draft.name.trim() }, opened)));
    if (ok && mounted.current) onCancel();
  };
  const change = (d: Partial<Draft>) => {
    setDraft({ ...draft, ...d });
    if (error && !busy) setError(null);
  };
  return (
    <form
      ref={formRef}
      className={shown ? "form-inline" : "card form-card"}
      onSubmit={submit}
      // As the row was when opened, like the header and the fields.
      aria-label={shown ? `Edit ${shown.person.name}` : submitLabel}
      noValidate
    >
      {shown && (
        // The row opens up: its top is the row it replaces (disc, name and tag, how often and when),
        // with the name as the heading.
        <div className="form-who">
          <Avatar name={shown.person.name} />
          <PersonText person={shown.person} today={shown.today} heading />
        </div>
      )}
      {onImport && (
        <div className="import-row">
          <span className="choice-text">Add several people at once, from your contacts or a spreadsheet.</span>
          <span className="import-buttons">
            <button type="button" className="btn btn-outline btn-sm" onClick={onImport}>
              Add from Contacts…
            </button>
            {onFile && (
              <FileButton className="btn btn-outline btn-sm" onFile={onFile}>
                Add from a file…
              </FileButton>
            )}
          </span>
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
              {...errors.describe("name")}
            />
          </label>
          {errors.under("name")}
        </div>
        <div className="field-wrap">
          <label className="field">
            <span>How often</span>
            <select
              className="input"
              value={draft.frequencyDays}
              onChange={(e) => change({ frequencyDays: Number(e.target.value) })}
              {...errors.describe("frequencyDays")}
            >
              {FREQUENCIES.map((f) => (
                <option key={f.days} value={f.days}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          {errors.under("frequencyDays")}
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
              {...errors.describe("lastConnected")}
            />
          </label>
          {errors.under("lastConnected")}
        </div>
      </div>
      {errors.rest}
      {confirmingDelete ? (
        // Its own key, so its buttons are new ones (autoFocus runs) and not the form's, reused.
        <div key="confirm" className="form-actions confirm-actions" role="group" aria-label={`Delete ${opened.name}`}>
          <span className="confirm-text">
            <strong>Delete {opened.name}?</strong> This can't be undone.
          </span>
          <button
            type="button"
            className="btn btn-quiet"
            autoFocus
            onClick={() => {
              backToDelete.current = true;
              setConfirmingDelete(false);
            }}
          >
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
        <div key="actions" className="form-actions">
          {onDelete && (
            <button
              type="button"
              className="btn btn-quiet btn-destructive"
              ref={(el) => {
                if (el && backToDelete.current) {
                  backToDelete.current = false;
                  el.focus();
                }
              }}
              onClick={() => setConfirmingDelete(true)}
            >
              Delete…
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !draft.name.trim() || !draft.lastConnected}
          >
            {submitLabel}
          </button>
        </div>
      )}
    </form>
  );
}

/** Missed or Due, beside a due person's name. */
function PersonTag({ person }: { person: Person }) {
  if (!person.due) return null;
  return person.overdue ? <span className="tag tag-missed">Missed</span> : <span className="tag tag-due">Due</span>;
}

/** What a row says about the person: the frequency, then when to reach out (only "Missed…" in orange). */
function PersonText({ person, today, heading = false }: { person: Person; today: string; heading?: boolean }) {
  return (
    <div className="person-text">
      <div className="person-name">
        {/* As the heading of an opened row, the name alone: the tag stays outside it. */}
        {heading ? (
          <h3 className="form-heading person-name-text">{person.name}</h3>
        ) : (
          <span className="person-name-text">{person.name}</span>
        )}
        <PersonTag person={person} />
      </div>
      <WhenLine person={person} today={today} before={frequencyLabel(person.frequencyDays)} />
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
    <li className={classes.join(" ")} data-testid="person-row" data-person-id={person.id} data-overdue={person.overdue}>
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
      {/* A card's link to someone no longer in the list says so, over the list. */}
      <GoneNotice shown={props.shown ?? null} />
      <People {...props} />
    </UndoProvider>
  );
}

function People({ view, shown = null, focusAdd = 0 }: { view: View; shown?: Shown | null; focusAdd?: number }) {
  const [adding, setAdding] = useState(false);
  // The picker in place of the form: from Add person's "Add from Contacts" (Cancel goes back to
  // the form), or straight from the empty list's "Add from Contacts" (Cancel goes back to the list).
  const [importing, setImporting] = useState<false | "fromForm" | "direct">(false);
  // A file's people in place of the form: from Add person's "Add from a file…" (Cancel goes back to
  // the form), or from the empty list's (Cancel goes back to the list).
  // Counted, so picking the same file again (after an error) reads it again.
  const [fromFile, setFromFile] = useState<{ file: File; back: "form" | "list"; pick: number } | null>(null);
  const picks = useRef(0);
  const openFile = (file: File, back: "form" | "list") => setFromFile({ file, back, pick: ++picks.current });
  const [editing, setEditing] = useState<number | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  // Cancel on the delete question sends focus back to Delete selected…, which comes back in its place.
  const backToDeleteChosen = useRef(false);
  const selectionBar = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const del = useAction();

  const empty = view.people.length === 0;
  const selecting = selectMode && !empty;
  const searchable = view.people.length >= SEARCH_FROM;
  // The person being edited stays on screen whatever the search says, so their form and what was
  // typed in it never go from under the user.
  // The search box goes when the list gets short: so does what was typed in it.
  if (!searchable && query) setQuery("");
  const people =
    searchable && query.trim() ? view.people.filter((p) => p.id === editing || matches(p.name, query)) : view.people;

  // Only people on screen count as chosen: one who is gone, or hidden by the search, is never
  // deleted unseen.
  const present = new Set(people.map((p) => p.id));
  const chosen = [...selected].filter((id) => present.has(id));
  const isChosen = new Set(chosen);
  // The person being edited, while they're still in the list.
  const editingId = editing !== null && view.people.some((p) => p.id === editing) ? editing : null;
  // Ticks kept across a search (only people still in the list): a tick on someone the search hides
  // stays, though only those on screen are deleted.
  const kept = () => new Set([...selected].filter((id) => view.people.some((p) => p.id === id)));
  // Select mode ends with the list: people coming back later (a sync) aren't shown selecting.
  if (empty && selectMode) setSelectMode(false);
  const allChosen = people.length > 0 && people.every((p) => isChosen.has(p.id));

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
    // (A link to someone no longer in the list has nobody to reveal: the search stays.)
    if (shown?.id != null) setQuery("");
  }
  useEffect(() => {
    if (shown?.id == null) return;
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
  // Deleted elsewhere (a sync, another window) while being edited: the form goes with the row, and
  // the header's buttons come back. (The search keeps the person being edited on screen.) Focus, if
  // it was in the form, goes to Add person: where their row was is gone with them. Runs before the
  // effect below that moves focus.
  const lastEditing = useRef<number | null>(null);
  // The person the edit form's own Delete is deleting: their row going isn't "elsewhere".
  const deletingHere = useRef<number | null>(null);
  useEffect(() => {
    if (
      lastEditing.current !== null &&
      editingId === null &&
      editing === lastEditing.current &&
      editing !== deletingHere.current
    ) {
      returnFocus.current = { deleted: [editing], next: null, to: "edit" };
    }
    lastEditing.current = editingId;
  });
  // Opens adding: the form, or the picker (from the empty list, Cancel goes back to the list).
  const startAdding = (picker: false | "direct") => {
    setAdding(true);
    setImporting(picker);
    setFromFile(null);
    setEditing(null);
    setSelectMode(false);
  };
  // Sent here to add someone (the menu bar's "Add people…"): an edit or Select mode gives way, so
  // the focus below lands on Add person, never in someone's form.
  const [askedToAdd, setAskedToAdd] = useState(focusAdd);
  if (focusAdd !== askedToAdd) {
    setAskedToAdd(focusAdd);
    if (focusAdd) {
      setEditing(null);
      setSelectMode(false);
    }
  }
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
    setFromFile(null);
    setAdding(false);
  };
  // The empty list's "Add from a file…": the file's people, with Cancel back to the list.
  const addFromFile = (file: File) => {
    startAdding(false);
    openFile(file, "list");
  };
  // Re-renders the pane when a Done or a delete from the edit form finishes, so the effect below runs
  // (the new view may have come first and changed nothing since).
  const [, setFinished] = useState(0);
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
    // Add person; else (nobody left, or selecting) the empty list's first way to add someone, the add
    // form's first field when it is open, or the search.
    const firstAdd = () =>
      addButton.current ??
      section.current?.querySelector<HTMLElement>("form input, .empty-actions .btn, input[type=search]");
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

  /** Close the delete question; if focus was on it (Cancel, or Cmd+A there), it goes back to Delete selected…. */
  // Not while a delete runs: it empties the selection and disables that button, and focus then goes
  // to the next person's row instead (returnFocus).
  const closeQuestion = () => {
    if (confirming && !del.busy && selectionBar.current?.contains(document.activeElement)) {
      backToDeleteChosen.current = true;
    }
    setConfirming(false);
  };
  // Delete selected… didn't come back (Select mode ended in the same update): don't move focus later.
  useEffect(() => {
    if (!confirming) backToDeleteChosen.current = false;
  });

  const select = (id: number, on: boolean) => {
    const next = kept();
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
    closeQuestion();
    del.setError(null);
  };

  const selectAll = (on: boolean) => {
    const next = kept();
    for (const p of people) {
      if (on) next.add(p.id);
      else next.delete(p.id);
    }
    setSelected(next);
    closeQuestion();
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
  // Among the rows on screen (the search may hide some), so focus lands where it can be seen.
  const next = (ids: number[]) => successor(people, ids);

  const deleteChosen = async () => {
    const nextId = next(chosen);
    if (await del.run(() => api.deletePeople(chosen))) {
      returnFocus.current = { deleted: chosen, next: nextId, to: "select" };
      setSelected(new Set());
      setConfirming(false);
    }
  };

  const deleteEditing = async (id: number) => {
    const nextId = next([id]);
    deletingHere.current = id;
    try {
      await api.deletePeople([id]);
    } finally {
      deletingHere.current = null;
    }
    returnFocus.current = { deleted: [id], next: nextId, to: "edit" };
    setEditing(null);
    setFinished((n) => n + 1);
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
      who={p}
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
        {!empty && !adding && editingId === null && (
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
                {/* On iPhone, a round + button of glass, as in iOS 26's toolbars; on the Mac, the words. */}
                <svg className="btn-icon" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M10 4v12M4 10h12" />
                </svg>
                <span className="btn-label">Add person</span>
              </button>
            )}
          </div>
        )}
      </header>

      {adding &&
        (fromFile ? (
          <div className="form-card-spacing">
            <FileImport
              // A new file starts afresh.
              key={fromFile.pick}
              file={fromFile.file}
              today={view.today}
              listed={view.people.length}
              onClose={fromFile.back === "list" ? closeImport : () => setFromFile(null)}
              onAdded={closeImport}
              onPickAnother={(file) => openFile(file, fromFile.back)}
            />
          </div>
        ) : importing ? (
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
            onFile={(file) => openFile(file, "form")}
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
              <FileButton className="btn btn-outline" onFile={addFromFile}>
                Add from a file…
              </FileButton>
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
            editingId === p.id && !selecting ? (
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
                selected={isChosen.has(p.id)}
                onSelect={(on) => select(p.id, on)}
                onEdit={() => (setEditing(p.id), setAdding(false))}
                // `view` here is the one Done was pressed in.
                onDoneStart={(on) => (returnFocus.current = { done: p.id, on, before: view, finished: false })}
                onDoneEnd={(ok) => {
                  const target = returnFocus.current;
                  if (typeof target !== "object" || target === null || !("done" in target) || target.done !== p.id)
                    return;
                  if (ok) {
                    target.finished = true;
                    setFinished((n) => n + 1);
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
        <div ref={selectionBar} className="selection-bar" role="region" aria-label="Selected people">
          <span className="count">{chosen.length === 0 ? "None selected" : `${chosen.length} selected`}</span>
          {/* Each with its own key, so the question's buttons are new ones (autoFocus runs) and not the bar's, reused. */}
          {confirming ? (
            <Fragment key="confirm">
              <span className="confirm-text">
                <strong>Delete {chosen.length === 1 ? "1 person" : `${chosen.length} people`}?</strong> This can't be
                undone.
              </span>
              <button
                className="btn btn-quiet btn-sm"
                autoFocus
                onClick={closeQuestion}
              >
                Cancel
              </button>
              <button className="btn btn-danger btn-sm" disabled={del.busy} onClick={deleteChosen}>
                Delete
              </button>
            </Fragment>
          ) : (
            <Fragment key="actions">
              <button
                className="btn btn-quiet btn-sm"
                disabled={people.length === 0}
                onClick={() => selectAll(!allChosen)}
              >
                {allChosen ? "Deselect all" : "Select all"}
              </button>
              <button
                className="btn btn-outline btn-sm"
                disabled={chosen.length === 0}
                ref={(el) => {
                  if (el && backToDeleteChosen.current) {
                    backToDeleteChosen.current = false;
                    // Disabled when the search now hides everyone ticked: then the bar's first button, else Done.
                    (el.disabled
                      ? (el.parentElement?.querySelector<HTMLElement>(".btn:enabled") ?? selectButton.current)
                      : el
                    )?.focus();
                  }
                }}
                onClick={() => setConfirming(true)}
              >
                Delete selected…
              </button>
            </Fragment>
          )}
          {del.error && (
            <p className="error" role="alert">
              {del.error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
