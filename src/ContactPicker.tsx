/**
 * Picking people from Contacts: search the cards, tick one or several, pick how often for each, and
 * add them.
 * Used from Add person and from the first-run guide. The app reads only names, and the web addresses on a
 * card to spot people already in the list (see SECURITY.md).
 *
 * - Before Apple asks for access the first time, the picker says why the app wants it.
 * - People chosen in Apple's own sheets (sharing only some contacts, on iPhone) were picked there
 *   already: they go straight to "how often", with no second list to tick.
 * - With only some contacts shared, "Share more contacts…" opens the app's page in iOS Settings;
 *   whoever is shared there goes straight to "how often" on the way back.
 * - Access turned off: a way to the settings that turn it on, and (from Add person) to the name form.
 * - Leaving with people ticked asks first, so nobody ticked is dropped without a word.
 */
import { useEffect, useId, useMemo, useRef, useState, type FocusEvent } from "react";
import { api, errorMessage, type ContactList } from "./api";
import { Avatar } from "./components/Avatar";
import { GuideRows, type GuideRow } from "./components/GuideRows";
import { FREQUENCIES } from "./format";
import { useFocusWhenGone } from "./useFocusWhenGone";
import { onPhone } from "./platform";
import { useAction } from "./useView";

/** What the app reads from Contacts (as SECURITY.md says): said wherever the picker asks for access. */
const READS = "names, and the web addresses on a card to spot people already in your list";

/** The link the app writes on a card. */
const LINK_TEXT = "Each person you add gets a link on their contact card that opens them in Friendship Reminder.";

/** How a first reminder is worked out for someone added from Contacts. */
const FIRST_REMINDER =
  "Everyone you add counts as in touch today, so their first reminder comes one full gap from now: a month for Monthly.";

/** What the app does with Contacts, as the guide says before Apple asks. */
const CONTACTS_PROMISES: GuideRow[] = [
  {
    title: "Reads only what it needs",
    text: `Only ${READS}. Never phone numbers or emails.`,
    symbol: (
      <>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6" />
      </>
    ),
  },
  {
    title: "Adds a link to their card",
    text: LINK_TEXT,
    symbol: (
      <>
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </>
    ),
  },
];

type Loaded = { status: "loading"; text?: string } | ContactList | { status: "failed"; message: string };

/**
 * Letters that are their own letter, not a plain one plus an accent mark, so dropping marks leaves
 * them as they are: spelled the way an English keyboard would type them. Also Catalan's middle dot
 * ("l·l"), which a keyboard leaves out, and curly apostrophes, which it types straight.
 */
const PLAIN: Record<string, string> = {
  ı: "i",
  ł: "l",
  ŀ: "l",
  ø: "o",
  đ: "d",
  ð: "d",
  þ: "th",
  ħ: "h",
  ŧ: "t",
  ŋ: "n",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ə: "a",
  ĳ: "ij",
  ſ: "s",
  "·": "",
  "’": "'",
  "‘": "'",
  ʼ: "'",
};

/** How a search matches a name: any order of words, ignoring case and accents. */
function fold(text: string): string {
  const unmarked = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return Array.from(unmarked, (c) => PLAIN[c] ?? c).join("");
}

export function matches(name: string, query: string): boolean {
  const n = fold(name);
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => n.includes(w));
}

/** How often to be in touch with someone just ticked: monthly, as in Add person. */
const DEFAULT_FREQUENCY = 30;

export function ContactPicker({
  guide = false,
  closeLabel,
  onClose,
  onAdded,
  onAddByName,
}: {
  /** In the first-run guide: the page's own heading says what this is, so the explanation has none. */
  guide?: boolean;
  /** "Cancel" from Add person, "Skip" in the guide. */
  closeLabel: string;
  onClose: () => void;
  /** After the people were added, with how many. */
  onAdded: (count: number) => void;
  /** Contacts turned off: offers adding by name instead (Add person's form). */
  onAddByName?: () => void;
}) {
  const phone = onPhone();
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [query, setQuery] = useState("");
  // Who's ticked, by card, with how often to be in touch with each (monthly to start with).
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  // The people just chosen in Apple's sheet, shown alone for "how often" (null: the whole list).
  const [chosen, setChosen] = useState<string[] | null>(null);
  const add = useAction();
  const live = useRef(true);
  // Close was pressed with people ticked: the picker asks before dropping them.
  const [leaving, setLeaving] = useState(false);

  // The ticks as of this render, for answers that arrive later.
  const pickedNow = useRef(picked);
  useEffect(() => {
    pickedNow.current = picked;
  }, [picked]);

  const take = (list: ContactList) => {
    if (!live.current) return;
    if (list.status === "allowed") {
      // Anyone ticked who can still be added keeps how often they had (someone un-shared in
      // Settings drops out); the people just chosen join them.
      const open = new Set(list.contacts.filter((c) => !c.added).map((c) => c.id));
      const next = new Map([...pickedNow.current].filter(([id]) => open.has(id)));
      for (const id of list.picked) if (!next.has(id)) next.set(id, DEFAULT_FREQUENCY);
      setPicked(next);
      // How often shows everyone ticked, so what it shows is what Add adds.
      setChosen(list.picked.length > 0 ? [...next.keys()] : null);
    }
    setLoaded(list);
  };
  const fail = (e: unknown) => live.current && setLoaded({ status: "failed", message: errorMessage(e) });
  /** The list; `ask`: Apple asks for access now (after the explanation). */
  const load = (ask: boolean) => api.listContacts(ask).then(take, fail);
  useEffect(() => {
    live.current = true;
    // Never asks (that's Continue's job), so React running effects twice in development is harmless.
    load(false);
    return () => {
      live.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const again = (ask: boolean) => {
    setLoaded({ status: "loading" });
    load(ask);
  };
  // Access turned off: the settings that turn it on (iOS's on iPhone, coming back here after; the
  // Mac's System Settings, read again when the window comes back to the front).
  const openSettings = () => {
    if (phone) setLoaded({ status: "loading", text: "Turn on Contacts in Settings, then come back here." });
    api.openContactsSettings().then(take, fail);
  };
  const denied = loaded.status === "denied";
  useEffect(() => {
    if (!denied) return;
    // Coming back fires both events: one read at a time.
    let reading = false;
    const recheck = () => {
      if (reading || document.visibilityState !== "visible") return;
      reading = true;
      api
        .listContacts(false)
        .then(take, fail)
        .finally(() => (reading = false));
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [denied]);
  const shareMore = () => {
    // The list comes back changed: whatever the question counted may be gone.
    setLeaving(false);
    setLoaded({ status: "loading", text: "Share more in Settings, then come back here." });
    api.shareMoreContacts().then(take, fail);
  };

  const contacts = useMemo(() => (loaded.status === "allowed" ? loaded.contacts : []), [loaded]);
  const shown = useMemo(() => {
    if (!chosen) return contacts.filter((c) => matches(c.name, query));
    const ids = new Set(chosen);
    return contacts.filter((c) => ids.has(c.id));
  }, [contacts, chosen, query]);
  const count = picked.size;
  // Nobody ticked any more (unticked while the question showed): there's nothing left to ask about.
  if (leaving && count === 0) setLeaving(false);

  // Continue, Try again and Share more give way to "Opening Contacts…", and that to the list or a
  // message, in the same place: focus goes to what each shows now, not to the page itself. On iPhone
  // that's never the search field, which would bring up the keyboard.
  const region = useRef<HTMLDivElement>(null);
  // Except Skip or Cancel, where the user moved focus themselves (while the list loads, say): what
  // replaces it is the same button, so focus stays there, and Continue or the search field doesn't
  // take it.
  const [onCloseButton, setOnCloseButton] = useState(false);
  const focusWhenGone = useFocusWhenGone(chosen ? "chosen" : loaded.status, () => {
    const close = onCloseButton && region.current?.querySelector<HTMLElement>("[data-close]");
    if (close) return close;
    // In this order: "How often" for someone just chosen, else someone to tick, else the line that says
    // there's nobody left (never Skip or Cancel by itself, where a second Enter would close the picker).
    const order = ["[data-focus]", chosen ? "select" : "", 'input[type="checkbox"]:not(:disabled)', ".picker-hint"];
    for (const where of order.filter(Boolean)) {
      const found = region.current?.querySelector<HTMLElement>(where);
      if (found) return found;
    }
    return region.current?.querySelector<HTMLElement>("button:not(:disabled)");
  });
  const swap = {
    onFocus: (e: FocusEvent) => {
      focusWhenGone.onFocus();
      setOnCloseButton(e.target instanceof Element && e.target.matches("[data-close]"));
    },
    onBlur: (e: FocusEvent) => {
      focusWhenGone.onBlur(e);
      const to = e.relatedTarget;
      if (to instanceof Element) {
        // Only this picker's Skip or Cancel: the guide's picker and People's can both be in the page.
        if (!(e.currentTarget.contains(to) && to.matches("[data-close]"))) setOnCloseButton(false);
        return;
      }
      // To nowhere: a click elsewhere (WebKit focuses no button on a click) lets go of it; the button
      // being removed, as the page changes, or the window losing focus doesn't.
      const from = e.target;
      queueMicrotask(() => {
        if (from.isConnected && document.hasFocus()) setOnCloseButton(false);
      });
    },
  };
  // Keep picking puts the buttons back where the question was: focus goes to the Skip or Cancel it
  // replaced, not to the page itself.
  const bar = useRef<HTMLDivElement>(null);
  const backFromLeave = useFocusWhenGone(leaving, () => bar.current?.querySelector<HTMLElement>("[data-close]"));
  // What takes focus by itself when it shows: not while the user is on Skip or Cancel.
  const autoFocus = !phone && !onCloseButton;

  const flip = (id: string, on: boolean) => {
    const next = new Map(picked);
    if (on) next.set(id, DEFAULT_FREQUENCY);
    else next.delete(id);
    setPicked(next);
  };

  const setFrequency = (id: string, days: number) => setPicked(new Map(picked).set(id, days));

  const submit = async () => {
    const people = contacts
      .filter((c) => picked.has(c.id))
      .map((c) => ({ name: c.name, contact: c.id, frequencyDays: picked.get(c.id) ?? DEFAULT_FREQUENCY }));
    if (await add.run(() => api.importContacts(people))) {
      if (live.current) onAdded(people.length);
    }
  };

  const closeButton = (
    <button type="button" className="btn btn-quiet" data-close onClick={onClose}>
      {closeLabel}
    </button>
  );
  // With people ticked, Skip or Cancel asks first.
  const leaveButton = (
    <button type="button" className="btn btn-quiet" data-close onClick={() => (count > 0 ? setLeaving(true) : onClose())}>
      {closeLabel}
    </button>
  );

  if (loaded.status === "notAsked") {
    const asks = phone
      ? "Next, iOS asks whether to share your contacts. You can share all of them, or choose just the people you want."
      : "Next, macOS asks whether Friendship Reminder may use your contacts.";
    const continueButton = (
      <button type="button" className="btn btn-primary" autoFocus={autoFocus} data-focus onClick={() => again(true)}>
        Continue
      </button>
    );
    if (guide) {
      // The guide's page has the heading: here, what the app does with Contacts, as two rows, then
      // the buttons (on iPhone, stacked at full width with Continue on top, as iOS's setup pages).
      return (
        <div className="picker-explain-guide" role="region" aria-label="Contacts" ref={region} {...swap}>
          <GuideRows rows={CONTACTS_PROMISES} label="What Friendship Reminder does with Contacts" />
          <div className="guide-actions">
            <p className="hint guide-note">{asks}</p>
            {phone ? (
              <>
                {continueButton}
                {closeButton}
              </>
            ) : (
              <div className="form-actions">
                {closeButton}
                {continueButton}
              </div>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="card picker" role="region" aria-label="Contacts" ref={region} {...swap}>
        <div className="picker-message picker-explain">
          <strong>Add people from your Contacts</strong>
          <p className="muted">
            Friendship Reminder reads only {READS}. {LINK_TEXT}
          </p>
          <p className="muted">{asks}</p>
        </div>
        <div className="form-actions picker-actions">
          {closeButton}
          {continueButton}
        </div>
      </div>
    );
  }

  if (loaded.status !== "allowed") {
    return (
      <div className="card picker" role="region" aria-label="Contacts" ref={region} {...swap}>
        {/* While it loads, focus waits on this line, not on Skip or Cancel (a second Enter there
            would close the picker; unless the user moved there); a new message for each status, so
            focus moves on with it. */}
        <div key={loaded.status} className="picker-message" role={loaded.status === "loading" ? "status" : "alert"}>
          {loaded.status === "loading" ? (
            <p className="muted" tabIndex={-1} data-focus>
              {loaded.text ?? "Opening Contacts…"}
            </p>
          ) : loaded.status === "denied" ? (
            <>
              <strong>Friendship Reminder can't see your contacts</strong>
              <p className="muted">
                {phone
                  ? "Turn on Contacts for Friendship in the Settings app."
                  : "Turn on Friendship Reminder in System Settings › Privacy & Security › Contacts."}{" "}
                {onAddByName ? "Or add people by typing their name." : "You can still add people by name later."}
              </p>
            </>
          ) : (
            <>
              <strong>Couldn't open Contacts</strong>
              <p className="muted">{loaded.message}</p>
            </>
          )}
        </div>
        <div className={`form-actions picker-actions${loaded.status === "denied" ? " picker-actions-denied" : ""}`}>
          {closeButton}
          {loaded.status === "denied" ? (
            <>
              {onAddByName && (
                <button type="button" className="btn btn-outline" onClick={onAddByName}>
                  Add by name
                </button>
              )}
              <button type="button" className="btn btn-primary" data-focus onClick={openSettings}>
                {phone ? "Open Settings…" : "Open System Settings…"}
              </button>
            </>
          ) : (
            loaded.status !== "loading" && (
              <button type="button" className="btn btn-outline" data-focus onClick={() => again(false)}>
                Try again
              </button>
            )
          )}
        </div>
      </div>
    );
  }

  const free = contacts.filter((c) => !c.added).length;
  return (
    <div className="card picker" role="region" aria-label="Contacts" ref={region} {...swap}>
      {chosen ? (
        // In the guide, the page's heading is the only one: the card just says what to do.
        <div className="picker-heading">
          {!guide && <h2>How often?</h2>}
          <p className={guide ? undefined : "muted"}>Pick how often to be in touch with each person you chose.</p>
        </div>
      ) : (
        <div className="picker-search">
          <input
            className="input"
            type="search"
            value={query}
            autoFocus={autoFocus}
            data-focus={!phone || undefined}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contacts"
            aria-label="Search contacts"
          />
          {free > 0 && <p className="hint picker-rule">{FIRST_REMINDER}</p>}
        </div>
      )}
      {contacts.length === 0 ? (
        <p className="picker-message muted">
          {/* The line, not its box: the card would clip a focus ring round the box. */}
          <span tabIndex={-1} data-focus>
            {loaded.limited ? "You haven't shared anyone from Contacts yet." : "There's nobody in Contacts yet."}
          </span>
        </p>
      ) : shown.length === 0 ? (
        <p className="picker-message muted">Nobody in Contacts matches “{query.trim()}”.</p>
      ) : (
        <ul className="list picker-list" aria-label="Contacts">
          {shown.map((c) => (
            <li key={c.id} className="list-row picker-row" data-added={c.added}>
              <label>
                <input
                  type="checkbox"
                  aria-label={c.added ? `${c.name}, already added` : c.name}
                  checked={c.added || picked.has(c.id)}
                  disabled={c.added}
                  onChange={(e) => flip(c.id, e.target.checked)}
                />
                <Avatar name={c.name} />
                <span className="person-name">{c.name}</span>
                {c.added && (
                  <span className="picker-added" aria-hidden="true">
                    Already added
                  </span>
                )}
              </label>
              {picked.has(c.id) && (
                <select
                  className="input picker-frequency"
                  aria-label={`How often for ${c.name}`}
                  value={picked.get(c.id)}
                  onChange={(e) => setFrequency(c.id, Number(e.target.value))}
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
      )}
      {!chosen && loaded.limited && (
        <div className="picker-share">
          <p className="hint">
            You shared only some contacts. To add others, tap below, then Contacts › Edit Selected Contacts in Settings.
            They show up here when you come back.
          </p>
          <button type="button" className="btn btn-outline btn-sm" onClick={shareMore}>
            Share more contacts…
          </button>
        </div>
      )}
      <div className="picker-footer">
        <p className="hint picker-hint" tabIndex={-1}>
          {chosen
            ? FIRST_REMINDER
            : free === 0 && contacts.length > 0
              ? loaded.limited
                ? "Everyone you've shared from Contacts is in your list already."
                : "Everyone in Contacts is in your list already."
              : count > 0
                ? "Pick how often for each, then add them."
                : "Select someone to pick how often to be in touch with them."}
        </p>
        {chosen && (
          <button type="button" className="btn btn-quiet picker-more" onClick={() => setChosen(null)}>
            Choose others…
          </button>
        )}
        {add.error && (
          <p className="error" role="alert">
            {add.error}
          </p>
        )}
      </div>
      {/* Its own row under the footer, so on iPhone it can stay on screen while the list scrolls. */}
      <div className="picker-bar" ref={bar} {...backFromLeave}>
        {leaving ? (
          <LeaveCheck
            count={count}
            closeLabel={closeLabel}
            onStay={() => setLeaving(false)}
            // The question stays until the picker goes (the guide's Skip waits on the core): focus
            // stays on its button meanwhile, not back on the Skip or Cancel it replaced.
            onLeave={onClose}
          />
        ) : (
          <div className="form-actions picker-actions">
            {leaveButton}
            <button type="button" className="btn btn-primary" disabled={count === 0 || add.busy} onClick={submit}>
              {count === 0 ? "Add people" : count === 1 ? "Add 1 person" : `Add ${count} people`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Skip or Cancel with people ticked: says who would be dropped, in place of the buttons, with
 * staying first (focus goes there, so a second Enter doesn't leave).
 */
export function LeaveCheck({
  count,
  closeLabel,
  onStay,
  onLeave,
}: {
  count: number;
  closeLabel: string;
  onStay: () => void;
  onLeave: () => void;
}) {
  const stay = useRef<HTMLButtonElement>(null);
  // Its own id: the guide's picker and People's can both be in the page.
  const textId = `${useId()}-leave`;
  useEffect(() => stay.current?.focus(), []);
  return (
    <div className="picker-leave" role="group" aria-labelledby={textId}>
      <p id={textId} role="alert">
        {count === 1 ? "Leave without adding 1 person?" : `Leave without adding ${count} people?`}
      </p>
      <div className="form-actions picker-actions">
        <button type="button" className="btn btn-quiet" onClick={onLeave}>
          {closeLabel === "Skip" ? "Skip anyway" : "Leave"}
        </button>
        <button type="button" className="btn btn-primary" ref={stay} onClick={onStay}>
          Keep picking
        </button>
      </div>
    </div>
  );
}
