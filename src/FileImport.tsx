/**
 * Adding people from a file: a spreadsheet (CSV, Excel, OpenDocument) or a plain list of names.
 * The file is read on this device (friends-core's `import`), never sent anywhere; the people in it are
 * shown to tick, each with how often, as in the Contacts picker, then added together, with Undo.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage, type FileNames, type FileRead, type IsoDate } from "./api";
import { Avatar } from "./components/Avatar";
import { useOfferUndo } from "./components/UndoBar";
import { LeaveCheck } from "./ContactPicker";
import { formatDay } from "./date";
import { FREQUENCIES } from "./format";
import { useFocusWhenGone } from "./useFocusWhenGone";
import { useAction } from "./useView";

/** The files the picker offers: by ending, and by type for pickers that go by type (iOS's Files). */
export const FILE_TYPES = [
  ".csv",
  ".tsv",
  ".txt",
  ".xlsx",
  ".xls",
  ".xlsm",
  ".xlsb",
  ".ods",
  "text/csv",
  "text/tab-separated-values",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/vnd.oasis.opendocument.spreadsheet",
].join(",");

/** The most of a file read: friends-core turns away anything over 5 MB, so one byte more says it's too big. */
const READ_AT_MOST = 5 * 1024 * 1024 + 1;

/** Whether dates where the user lives put the day before the month (03/04 is 3 April). */
function dayFirst(): boolean {
  const order = new Intl.DateTimeFormat().formatToParts(new Date(2000, 11, 31)).map((p) => p.type);
  return order.indexOf("day") < order.indexOf("month");
}

/** The file's bytes in base64, as the core takes them. */
function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    // "data:…;base64,AAAA", or just "data:" for an empty file in WebKit.
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,?/, ""));
    reader.onerror = () => reject(new Error("Couldn't open that file. Try again, or pick another."));
    reader.readAsDataURL(blob);
  });
}

/**
 * A button that opens the system's file picker (the Mac's Open window, iPhone's Files) for the
 * files the app reads, and hands over the one picked. Nothing happens when the picker is closed.
 */
export function FileButton({
  className,
  onFile,
  children,
}: {
  className: string;
  onFile: (file: File) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept={FILE_TYPES}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared, so picking the same file again (after fixing it) still counts as a pick.
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}

type Read = { status: "reading" } | { status: "read"; file: FileRead } | { status: "failed"; message: string };

export function FileImport({
  file,
  today,
  listed,
  onClose,
  onAdded,
  onPickAnother,
}: {
  file: File;
  today: IsoDate;
  /** How many people the list has now: the Undo line says how many were added, not sent. */
  listed: number;
  onClose: () => void;
  /** After the people were added, with how many. */
  onAdded: (count: number) => void;
  /** Another file picked, from "Choose another file…". */
  onPickAnother: (file: File) => void;
}) {
  const [read, setRead] = useState<Read>({ status: "reading" });
  // Who's ticked, by their place in the file, with how often for each.
  const [picked, setPicked] = useState<Map<number, number>>(new Map());
  const [leaving, setLeaving] = useState(false);
  const add = useAction();
  const offerUndo = useOfferUndo();
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const fetchFile = (names?: FileNames) =>
    base64(file.slice(0, READ_AT_MOST))
      .then((data) => api.readFile({ fileName: file.name, data, dayFirst: dayFirst(), ...(names && { names }) }))
      .then(
        (f) => {
          if (!live.current) return;
          // Everyone not in the list yet starts ticked, with how often the file says.
          setPicked(new Map(f.people.flatMap((p, i) => (p.added ? [] : [[i, p.frequencyDays] as const]))));
          setRead({ status: "read", file: f });
        },
        (e) => live.current && setRead({ status: "failed", message: errorMessage(e) }),
      );
  /** Reads the file again with the names from another column. */
  const load = (names: FileNames) => {
    setRead({ status: "reading" });
    setPicked(new Map());
    setLeaving(false);
    fetchFile(names);
  };
  useEffect(() => {
    fetchFile();
    // Once per file: a new file gets a new FileImport (keyed by it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const region = useRef<HTMLDivElement>(null);
  const swap = useFocusWhenGone(read.status, () => {
    const order = ["[data-focus]", 'input[type="checkbox"]:not(:disabled)', ".picker-hint"];
    for (const where of order) {
      const found = region.current?.querySelector<HTMLElement>(where);
      if (found) return found;
    }
    return region.current?.querySelector<HTMLElement>("button:not(:disabled)");
  });

  // Keep picking puts the buttons back where the question was: focus goes to the Cancel it replaced.
  const bar = useRef<HTMLDivElement>(null);
  const backFromLeave = useFocusWhenGone(leaving, () => bar.current?.querySelector<HTMLElement>("[data-close]"));

  const count = picked.size;
  // Nobody ticked any more (unticked while the question showed): there's nothing left to ask about.
  if (leaving && count === 0) setLeaving(false);
  const cancel = (
    <button type="button" className="btn btn-quiet" data-close onClick={() => (count > 0 ? setLeaving(true) : onClose())}>
      Cancel
    </button>
  );

  if (read.status !== "read") {
    return (
      <div className="card picker" role="region" aria-label="Add from a file" ref={region} {...swap}>
        <div key={read.status} className="picker-message" role={read.status === "reading" ? "status" : "alert"}>
          {read.status === "reading" ? (
            <p className="muted" tabIndex={-1} data-focus>
              Reading “{file.name}”…
            </p>
          ) : (
            <>
              <strong>Couldn't add people from “{file.name}”</strong>
              <p className="muted">{read.message}</p>
            </>
          )}
        </div>
        <div className="form-actions picker-actions">
          {/* Nothing shown to tick, so nothing to ask about. */}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          {read.status === "failed" && (
            <FileButton className="btn btn-outline" onFile={onPickAnother}>
              Choose another file…
            </FileButton>
          )}
        </div>
      </div>
    );
  }

  const { people, nameChoices, frequencyColumn, lastColumn, repeated } = read.file;
  const free = people.filter((p) => !p.added).length;
  const choice = nameChoices.findIndex(
    (c) => c.names.column === read.file.names.column && c.names.last === read.file.names.last,
  );
  const flip = (i: number, days: number, on: boolean) => {
    const next = new Map(picked);
    if (on) next.set(i, days);
    else next.delete(i);
    setPicked(next);
  };
  const all = count === free;
  const tickAll = () =>
    setPicked(all ? new Map() : new Map(people.flatMap((p, i) => (p.added ? [] : [[i, picked.get(i) ?? p.frequencyDays] as const]))));

  // What the file gave besides names, in a line.
  const from = [
    frequencyColumn && `how often from “${frequencyColumn}”`,
    lastColumn && `the last time in touch from “${lastColumn}”`,
  ].filter(Boolean);
  const notes = [
    from.length > 0 && `Taking ${from.join(", and ")}.`,
    lastColumn
      ? "Anyone without a date counts as in touch today."
      : "Everyone counts as in touch today, so their first reminder comes one full gap from now.",
    repeated > 0 && (repeated === 1 ? "1 repeated name left out." : `${repeated} repeated names left out.`),
  ].filter(Boolean);

  const submit = async () => {
    const chosen = people
      .map((p, i) => ({ p, days: picked.get(i) }))
      .filter((x): x is { p: (typeof people)[number]; days: number } => x.days !== undefined)
      .map(({ p, days }) => ({ name: p.name, frequencyDays: days, ...(p.lastConnected && { lastConnected: p.lastConnected }) }));
    const answer = await add.runFor(() => api.addPeople(chosen, today));
    if (answer === undefined || !live.current) return;
    // Someone with the same name may have come in meanwhile (a sync): left out, so not counted.
    const added = Math.max(0, answer.people.length - listed);
    offerUndo(answer, {
      message: added === 1 && chosen.length === 1 && chosen[0] ? `Added ${chosen[0].name}` : `Added ${added} people`,
      focus: "#add-person",
    });
    onAdded(added);
  };

  return (
    <div className="card picker" role="region" aria-label="Add from a file" ref={region} {...swap}>
      <div className="picker-heading file-heading">
        <h2>From “{file.name}”</h2>
        <p className="muted">
          {free === 0
            ? "Everyone in this file is in your list already."
            : people.length === 1
              ? "1 person. Pick how often, then add them."
              : `${people.length} people. Untick anyone you don't want, and pick how often for each.`}
        </p>
        {nameChoices.length > 0 && (
          <label className="file-names">
            <span>Names from</span>
            <select
              className="input"
              value={choice}
              onChange={(e) => {
                const names = nameChoices[Number(e.target.value)]?.names;
                if (names) load(names);
              }}
            >
              {nameChoices.map((c, i) => (
                <option key={i} value={i}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {free > 1 && (
        <div className="file-tick-all">
          <button type="button" className="btn btn-quiet btn-sm" onClick={tickAll}>
            {all ? "Untick all" : "Tick all"}
          </button>
        </div>
      )}
      <ul className="list picker-list" aria-label={`People in ${file.name}`}>
        {people.map((p, i) => (
          <li key={i} className="list-row picker-row" data-added={p.added}>
            <label>
              <input
                type="checkbox"
                aria-label={p.added ? `${p.name}, already added` : p.name}
                checked={p.added || picked.has(i)}
                disabled={p.added}
                onChange={(e) => flip(i, p.frequencyDays, e.target.checked)}
              />
              <Avatar name={p.name} />
              <span className="file-who">
                <span className="person-name">{p.name}</span>
                {p.lastConnected && !p.added && (
                  <span className="file-last">Last in touch {formatDay(p.lastConnected, today)}</span>
                )}
              </span>
              {p.added && (
                <span className="picker-added" aria-hidden="true">
                  Already added
                </span>
              )}
            </label>
            {picked.has(i) && (
              <select
                className="input picker-frequency"
                aria-label={`How often for ${p.name}`}
                value={picked.get(i)}
                onChange={(e) => setPicked(new Map(picked).set(i, Number(e.target.value)))}
              >
                {FREQUENCIES.map((f) => (
                  <option key={f.days} value={f.days}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
      <div className="picker-footer">
        <p className="hint picker-hint" tabIndex={-1}>
          {notes.join(" ")}
        </p>
        {add.error && (
          <p className="error" role="alert">
            {add.error}
          </p>
        )}
      </div>
      <div className="picker-bar" ref={bar} {...backFromLeave}>
        {leaving ? (
          <LeaveCheck
            count={count}
            closeLabel="Cancel"
            onStay={() => setLeaving(false)}
            // The question stays until the import goes: focus isn't sent back to Cancel meanwhile.
            onLeave={onClose}
          />
        ) : (
          <div className="form-actions picker-actions">
            {cancel}
            <button type="button" className="btn btn-primary" disabled={count === 0 || add.busy} onClick={submit}>
              {count === 0 ? "Add people" : count === 1 ? "Add 1 person" : `Add ${count} people`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
