/**
 * The first-run guide, on a new Mac or iPhone, in up to three pages:
 * 1. Welcome: what the app does, in three lines, and signing in (with "Not now").
 * 2. People: adding them from Contacts (with "Skip"); the app says what it reads before Apple asks.
 * 3. You're set: who the first reminders are for, and on iPhone, turning notifications on (iOS asks
 *    then, never at launch; the Mac never asks, see desktop.rs). Shown only when people were added here, so it's a
 *    last page after the two counted by the dots, not a third.
 * Each page is shown once; the core remembers which are behind you, and moves past the ones that
 * don't apply.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Account, type DayToggle, type GuideStep, type View } from "./api";
import { ContactPicker } from "./ContactPicker";
import { GuideRows, type GuideRow } from "./components/GuideRows";
import { PEOPLE_SYMBOL } from "./components/symbols";
import { UpcomingRow } from "./Dropdown";
import { CancelSignInButton, SignInWithAppleButton, waitingText } from "./SignInButtons";
import { useAccount } from "./useAccount";
import { useFocusWhenGone } from "./useFocusWhenGone";
import { NOTIFY_TEXT, offersToAsk, type NotificationAccessState } from "./useNotificationAccess";
import { useAction } from "./useView";
import appIcon from "../assets/icon.svg";

type Step = "signIn" | "waitForList" | "import" | "ready";

/**
 * Which of the two pages a step is on, for the dots at the top. "You're set" isn't counted: it
 * follows only when people were added, which isn't known until then.
 */
const PAGE: Record<Exclude<Step, "ready">, number> = {
  signIn: 1,
  waitForList: 2,
  import: 2,
};

/** How many people the last page lists, soonest reminder first. */
const FIRST_FEW = 3;

/**
 * The step to show now, or null for the app itself: the first of the steps the core says are left.
 * The account adds what only it knows: sign-in is left out unless signed out (already signed in, or
 * no account server), and Contacts waits for a signed-in device's first sync. `null` account: not
 * known yet.
 */
export function guideStep(view: View, account: Account | null): Step | null {
  const next = view.guideLeft.find((step) => step !== "signIn" || account?.status === "signedOut");
  // Signed in on a second device: the list may be on its way down from the account.
  const firstSync = account?.status === "signedIn" && account.sync?.lastSynced == null && !account.sync?.error;
  return next === "import" && firstSync ? "waitForList" : (next ?? null);
}

/**
 * Shows the guide over the app while it has a step left, else the app (`children`). Waits for the
 * account before deciding, so the sign-in page doesn't flash up for someone signed in. When the
 * guide moves to its next page, focus goes to that page's heading; when it closes, to the element
 * with the id `landing` in the app (it would be lost with the guide's button either way).
 * `notify`: on iPhone, the notification permission, which the last page offers to ask for.
 */
export function WithGuide({
  view,
  phone = false,
  notify,
  landing,
  children,
}: {
  view: View;
  phone?: boolean;
  notify?: NotificationAccessState;
  landing: string;
  children: ReactNode;
}) {
  const signIn = useAccount();
  const { account } = signIn;
  // "Not now", "Skip" and "Done": saved by the core, with an error shown if that fails.
  const finish = useAction();
  const finished = view.guideLeft.length === 0;
  const step = finished || !account ? null : guideStep(view, account);
  // The page an error came from: it shows there only, not on the page after.
  const [failedOn, setFailedOn] = useState<Step | null>(null);
  // Once at a time: a second tap while saving (even before the buttons turn off) would send it twice.
  const saving = useRef(false);
  const done = async (which: GuideStep) => {
    if (saving.current) return false;
    saving.current = true;
    const ok = await finish.run(() => api.finishGuide(which));
    saving.current = false;
    if (!ok) setFailedOn(step);
    return ok;
  };
  // Whether this guide began with the welcome (signed out then): only then do the dots count it.
  const [welcomed, setWelcomed] = useState(false);
  if (step === "signIn" && !welcomed) setWelcomed(true);
  const focus = useFocusWhenGone(step, () => document.getElementById(step ? "guide-title" : landing));
  if (finished) return <>{children}</>;
  // The account answers at once; if it can't be read, the guide stays out of the way.
  if (!account) return signIn.loadError ? <>{children}</> : null;
  if (!step) return <>{children}</>;
  // Without the welcome (no account server, or signed in already), Contacts is the only counted
  // page: no dots then. Signed out, the welcome came first, maybe on an earlier launch.
  const withSignIn = welcomed || account.status === "signedOut";
  return (
    <div className={phone ? "phone guide guide-phone" : "guide"} {...focus}>
      <div className="guide-body">
        {step === "signIn" ? (
          <SignInStep phone={phone} signIn={signIn} onSkip={() => done("signIn")} />
        ) : step === "waitForList" ? (
          <WaitStep dots={withSignIn} busy={finish.busy} onSkip={() => done("import")} />
        ) : step === "import" ? (
          <ImportStep phone={phone} dots={withSignIn} onSkip={() => done("import")} />
        ) : (
          <ReadyStep view={view} phone={phone} notify={notify} busy={finish.busy} onDone={() => done("ready")} />
        )}
        {finish.error && failedOn === step && (
          <p className="error guide-error" role="alert">
            {finish.error}
          </p>
        )}
      </div>
    </div>
  );
}

/** Pages the dots count. */
const PAGES = Math.max(...Object.values(PAGE));

/** Where the guide is: a dot per page, the current one filled, like iOS's page dots. */
function Progress({ step }: { step: keyof typeof PAGE }) {
  const page = PAGE[step];
  return (
    <p className="guide-progress">
      <span className="visually-hidden">
        Step {page} of {PAGES}
      </span>
      {Array.from({ length: PAGES }, (_, i) => i + 1).map((n) => (
        <span key={n} className="guide-dot" data-current={n === page || undefined} aria-hidden="true" />
      ))}
    </p>
  );
}

const HOW_IT_WORKS: GuideRow[] = [
  {
    title: "Pick your people",
    text: "From Contacts, or by name.",
    symbol: PEOPLE_SYMBOL,
  },
  {
    title: "Choose how often",
    text: "Monthly, quarterly, twice a year, or yearly.",
    symbol: (
      <>
        <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
        <path d="M19.5 4.5v3.75h-3.75" />
        <path d="M12 8.5V12l2.5 1.5" />
      </>
    ),
  },
  {
    title: "Get a nudge when it's time",
    text: "Reach out, then mark it Done. No streaks, no scores.",
    symbol: (
      <>
        <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
        <path d="M10 20.5a2 2 0 0 0 4 0" />
      </>
    ),
  },
];

function SignInStep({
  phone,
  signIn,
  onSkip,
}: {
  phone: boolean;
  signIn: ReturnType<typeof useAccount>;
  onSkip: () => void;
}) {
  const { attempt, busy, error, cancelError } = signIn;
  // Signing in swaps the buttons for Cancel, and Cancel (or a failed sign-in) swaps them back, on the
  // same page: focus goes to the first button that works now, not to the page itself.
  const actions = useRef<HTMLDivElement>(null);
  const swap = useFocusWhenGone(attempt ? "waiting" : "ready", () =>
    actions.current?.querySelector<HTMLElement>("button:not(:disabled)"),
  );
  return (
    <section className="guide-step" aria-labelledby="guide-title">
      <Progress step="signIn" />
      <img className="guide-icon" src={appIcon} alt="" width={64} height={64} />
      <h1 id="guide-title" tabIndex={-1}>
        Welcome to Friendship Reminder
      </h1>
      <p className="guide-lead">A quiet nudge to stay in touch with the people you care about.</p>
      <GuideRows rows={HOW_IT_WORKS} label="How it works" />
      <div className="guide-actions" ref={actions} {...swap}>
        {attempt ? (
          <>
            <p className="muted" role="status">
              {waitingText(phone)}
            </p>
            <CancelSignInButton signIn={signIn} className="guide-button" />
          </>
        ) : (
          <>
            <p className="hint guide-note">
              Sign in to keep your list on your Mac and your iPhone. Without an account, it stays on this{" "}
              {phone ? "iPhone" : "Mac"}; you can sign in later in Settings.
            </p>
            <SignInWithAppleButton signIn={signIn} className="guide-button" />
            <button className="btn btn-quiet guide-button" disabled={busy} onClick={onSkip}>
              Not now
            </button>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {cancelError && (
          <p className="error" role="alert">
            {cancelError}
          </p>
        )}
      </div>
    </section>
  );
}

/** How long the list may take to come down before the page says what to do. */
const SLOW_MS = 15_000;

function WaitStep({ dots, busy, onSkip }: { dots: boolean; busy: boolean; onSkip: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <section className="guide-step" aria-labelledby="guide-title">
      {dots && <Progress step="waitForList" />}
      <h1 id="guide-title" tabIndex={-1}>
        Getting your list
      </h1>
      <p className="guide-lead" role="status">
        Friendship Reminder is bringing down the people you added on your other devices.
      </p>
      <div className="guide-actions">
        {slow && (
          <p className="hint guide-note" role="status">
            Taking a while? Check your connection, or skip—your list will appear when it arrives.
          </p>
        )}
        <button className="btn btn-quiet guide-button" disabled={busy} onClick={onSkip}>
          Skip
        </button>
      </div>
    </section>
  );
}

function ImportStep({ phone, dots, onSkip }: { phone: boolean; dots: boolean; onSkip: () => void }) {
  return (
    <section className="guide-step guide-step-wide guide-step-picker" aria-labelledby="guide-title">
      {dots && <Progress step="import" />}
      <h1 id="guide-title" tabIndex={-1}>
        Who do you want to keep up with?
      </h1>
      <p className="guide-lead">
        Pick them from your contacts. Or skip this, and add people by name in {phone ? "People" : "the People pane"}.
      </p>
      {/* Adding people finishes this step by itself (the core's add_person marks it). */}
      <ContactPicker guide closeLabel="Skip" onClose={onSkip} onAdded={() => {}} />
    </section>
  );
}

/** Which days reminders aim for, said on the last page (Custom day: the user just picked those). */
const AIMS_FOR: Partial<Record<DayToggle, string>> = {
  weekendsOnly: "Reminders aim for weekends. You can change that in Settings.",
  weekdaysOnly: "Reminders aim for weekdays. You can change that in Settings.",
};

/**
 * The last page: the first few reminders, so the list shows what it will do, and on iPhone turning
 * notifications on. "Turn on notifications" moves on once iOS has answered either way; "Not now" leaves the
 * card on Today to ask later (without the error from asking here, once saved). The list may hold
 * people synced down meanwhile too, so the page makes no claim about who was just added (the
 * picker said how their first reminder is worked out).
 */
function ReadyStep({
  view,
  phone,
  notify,
  busy,
  onDone,
}: {
  view: View;
  phone: boolean;
  notify?: NotificationAccessState;
  busy: boolean;
  onDone: () => Promise<boolean>;
}) {
  // Asking is offered while iOS hasn't been asked, and while the answer to that is still being read
  // (buttons off meanwhile), so the buttons don't change under a finger. Once Turn on notifications is
  // tapped they stay, while the page is saved as seen.
  const [asking, setAsking] = useState(false);
  const reading = notify?.access === null;
  const ask = asking || (phone && !!notify && offersToAsk(view, notify.access ?? "notAsked"));
  // Reminders still to come: anyone due already (synced down meanwhile) isn't a first reminder.
  const upcoming = view.people.filter((p) => !p.due);
  const first = upcoming.slice(0, FIRST_FEW);
  const more = upcoming.length - first.length;
  const later = async () => {
    if (!(await onDone())) return;
    notify?.clearError();
    // "Not now" to the offer counts like Today's card's: after a second, it stays away.
    if (ask) {
      api.notifyLater().catch(() => {
        // Not counted: Today's card asks once more, which is harmless.
      });
    }
  };
  const off = notify?.busy || busy || asking || reading;
  const turnOn = async () => {
    setAsking(true);
    // iOS answered: the page is done either way. If saving that fails, the error shows and Done
    // (asking is over) tries again.
    if (await notify?.allow()) await onDone();
    setAsking(false);
  };
  return (
    <section className="guide-step guide-step-wide" aria-labelledby="guide-title">
      <h1 id="guide-title" tabIndex={-1}>
        You're set
      </h1>
      <p className="guide-lead">Friendship Reminder nudges you when it's time to reach out. Here's who comes first.</p>
      {first.length > 0 && (
        <section className="guide-first" aria-labelledby="guide-first-label">
          <h2 className="section-label" id="guide-first-label">
            First reminders
          </h2>
          <ul className="list card">
            {first.map((p) => (
              <UpcomingRow key={p.id} person={p} today={view.today} />
            ))}
          </ul>
          {more > 0 && <p className="hint">And {more === 1 ? "1 more" : `${more} more`}.</p>}
          {AIMS_FOR[view.settings.dayToggle] && <p className="hint">{AIMS_FOR[view.settings.dayToggle]}</p>}
        </section>
      )}
      <div className="guide-actions">
        {ask ? (
          <>
            <p className="hint guide-note">{NOTIFY_TEXT}</p>
            {notify?.error && (
              <p className="error" role="alert">
                {notify.error}
              </p>
            )}
            <button type="button" className="btn btn-primary guide-button" disabled={off} onClick={turnOn}>
              Turn on notifications
            </button>
            <button type="button" className="btn btn-quiet guide-button" disabled={off} onClick={later}>
              Not now
            </button>
          </>
        ) : (
          <>
            {!phone && (
              <p className="hint guide-note">
                Friendship Reminder lives in the menu bar: click its icon to see who's due.
              </p>
            )}
            <button type="button" className="btn btn-primary guide-button" disabled={busy} onClick={onDone}>
              Done
            </button>
          </>
        )}
      </div>
    </section>
  );
}
