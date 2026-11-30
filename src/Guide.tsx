/**
 * The first-run guide, on a new Mac or iPhone, in up to three pages:
 * 1. Welcome: what the app does, in three lines, and signing in (with "Not now").
 * 2. People: adding them from Contacts (with "Skip"); the app says what it reads before Apple asks.
 * 3. You're set: who the first reminders are for, and on iPhone, turning reminders on (iOS asks
 *    about notifications then, never at launch). Shown only when people were added here, so it's a
 *    last page after the two counted by the dots, not a third.
 * Each page is shown once; the core remembers which are behind you, and moves past the ones that
 * don't apply.
 */
import { useRef, useState, type ReactNode } from "react";
import { api, type Account, type GuideStep, type View } from "./api";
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
const PAGE: Record<Exclude<Step, "ready">, number> = { signIn: 1, waitForList: 2, import: 2 };

/** How many people the last page lists, soonest reminder first. */
const FIRST_FEW = 3;

/**
 * The step to show now, or null for the app itself: the first one not behind you. The core keeps
 * which are, and moves past those that don't apply (people in the list finish Contacts; "You're set"
 * only follows people added here). Sign-in is left out unless signed out (already signed in, or no
 * account server); this only picks the page. `null` account: not known yet.
 */
export function guideStep(view: View, account: Account | null): Step | null {
  const { guide } = view;
  if (view.guideDone) return null;
  if (!guide.signIn && account?.status === "signedOut") return "signIn";
  if (!guide.import) {
    // Signed in on a second device: the list may be on its way down from the account.
    const firstSync = account?.status === "signedIn" && account.sync?.lastSynced == null && !account.sync?.error;
    return firstSync ? "waitForList" : "import";
  }
  return guide.ready ? null : "ready";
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
  const done = (step: GuideStep) => finish.run(() => api.finishGuide(step));
  const finished = view.guideDone;
  const step = finished || !account ? null : guideStep(view, account);
  const focus = useFocusWhenGone(step, () => document.getElementById(step ? "guide-title" : landing));
  if (finished) return <>{children}</>;
  // The account answers at once; if it can't be read, the guide stays out of the way.
  if (!account) return signIn.loadError ? <>{children}</> : null;
  if (!step) return <>{children}</>;
  return (
    <div className={phone ? "phone guide guide-phone" : "guide"} {...focus}>
      <div className="guide-body">
        {step === "signIn" ? (
          <SignInStep phone={phone} signIn={signIn} onSkip={() => done("signIn")} />
        ) : step === "waitForList" ? (
          <WaitStep onSkip={() => done("import")} />
        ) : step === "import" ? (
          <ImportStep phone={phone} onSkip={() => done("import")} />
        ) : (
          <ReadyStep
            view={view}
            phone={phone}
            notify={notify}
            busy={finish.busy}
            onDone={() => done("ready")}
          />
        )}
        {finish.error && (
          <p className="error guide-error" role="alert">
            {finish.error}
          </p>
        )}
      </div>
    </div>
  );
}

/** Where the guide is: two dots, the current one filled, like iOS's page dots. */
function Progress({ step }: { step: keyof typeof PAGE }) {
  const page = PAGE[step];
  return (
    <p className="guide-progress">
      <span className="visually-hidden">Step {page} of 2</span>
      {[1, 2].map((n) => (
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
    text: "Every month, every few months, or once a year.",
    symbol: (
      <>
        <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
        <path d="M19.5 4.5v3.75h-3.75" />
        <path d="M12 8.5V12l2.5 1.5" />
      </>
    ),
  },
  {
    title: "Get a nudge on the day",
    text: "Reach out, then tap Done. No streaks, no scores.",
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

function WaitStep({ onSkip }: { onSkip: () => void }) {
  return (
    <section className="guide-step" aria-labelledby="guide-title">
      <Progress step="waitForList" />
      <h1 id="guide-title" tabIndex={-1}>
        Getting your list
      </h1>
      <p className="guide-lead" role="status">
        Friendship Reminder is bringing down the people you added on your other devices.
      </p>
      <div className="guide-actions">
        <button className="btn btn-quiet guide-button" onClick={onSkip}>
          Skip
        </button>
      </div>
    </section>
  );
}

function ImportStep({ phone, onSkip }: { phone: boolean; onSkip: () => void }) {
  return (
    <section className="guide-step guide-step-wide" aria-labelledby="guide-title">
      <Progress step="import" />
      <h1 id="guide-title" tabIndex={-1}>
        Who do you want to keep up with?
      </h1>
      <p className="guide-lead">
        Pick them from your contacts. Or skip this, and add people by name in {phone ? "People" : "the People pane"}.
      </p>
      {/* Adding people finishes this step by itself (the core marks it once the list has people). */}
      <ContactPicker guide closeLabel="Skip" onClose={onSkip} onAdded={() => {}} />
    </section>
  );
}

/**
 * The last page: the first few reminders, so the list shows what it will do, and on iPhone turning
 * reminders on. "Turn on reminders" moves on once iOS has answered either way; "Not now" leaves the
 * card on Today to ask later (without the error from asking here, if there was one). The list may
 * hold people synced down meanwhile too, so the page speaks of who was added, not of everyone.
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
  onDone: () => Promise<unknown>;
}) {
  // Asking is offered while iOS hasn't been asked, and while the answer to that is still being read
  // (buttons off meanwhile), so the buttons don't change under a finger. Once Turn on reminders is
  // tapped they stay, while the page is saved as seen.
  const [asking, setAsking] = useState(false);
  const reading = notify?.access === null;
  const ask = asking || (phone && !!notify && offersToAsk(view, notify.access ?? "notAsked"));
  const first = view.people.slice(0, FIRST_FEW);
  const more = view.people.length - first.length;
  const later = () => {
    notify?.clearError();
    return onDone();
  };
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
      <p className="guide-lead">
        Everyone you just added counts as in touch today. Friendship Reminder nudges you when it's time to reach out
        again.
      </p>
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
      </section>
      <div className="guide-actions">
        {ask ? (
          <>
            <p className="hint guide-note">{NOTIFY_TEXT}</p>
            {notify?.error && (
              <p className="error" role="alert">
                {notify.error}
              </p>
            )}
            <button
              type="button"
              className="btn btn-primary guide-button"
              disabled={notify?.busy || busy || asking || reading}
              onClick={turnOn}
            >
              Turn on reminders
            </button>
            <button
              type="button"
              className="btn btn-quiet guide-button"
              disabled={notify?.busy || busy || asking || reading}
              onClick={later}
            >
              Not now
            </button>
          </>
        ) : (
          <>
            {!phone && (
              <p className="hint guide-note">
                Friendship Reminder lives in the menu bar: click its icon to see who's due.
                {view.settings.notifications && " On the day, it sends a notification too."}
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
