/**
 * The app's commands, as the Rust side (friends-core's `App::call`) answers them. Every command returns
 * the whole view, so the UI never works out a schedule itself.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** A calendar date, "YYYY-MM-DD". */
export type IsoDate = string;

export type DayToggle = "custom" | "weekdaysOnly" | "weekendsOnly";

/** A day of the week, as the Rust side names it. */
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface Person {
  id: number;
  name: string;
  frequencyDays: number;
  lastConnected: IsoDate;
  nextTarget: IsoDate;
  notificationDate: IsoDate;
  /** A target went by without being marked done. */
  overdue: boolean;
  /** The reminder is showing now. */
  due: boolean;
  /** Done's "On the day suggested" answer: the day the app suggested, when it was before today. */
  suggestedEarlier: IsoDate | null;
  /** Today is the day suggested. */
  suggestedToday: boolean;
  /**
   * The earliest day Done's "Another day" offers: the day after the last time in touch, since Done
   * on that day again changes nothing.
   */
  firstAnotherDay: IsoDate;
  /**
   * The day Done's "Another day" starts on: the day suggested when it went by, else yesterday. Null
   * when today is the only day Done takes (in touch today already).
   */
  anotherDay: IsoDate | null;
}

export interface Blocked {
  id: number;
  start: IsoDate;
  end: IsoDate;
  label: string;
}

export interface Settings {
  dayToggle: DayToggle;
  /** The days picked under "Custom day", Monday first. */
  customDays: Weekday[];
  notifications: boolean;
}

/**
 * A step of the first-run guide: the sign-in page, adding people from Contacts, and the last page,
 * "You're set". The core keeps which are behind you, on this device.
 */
export type GuideStep = "signIn" | "import" | "ready";

export interface View {
  today: IsoDate;
  people: Person[];
  blocked: Blocked[];
  settings: Settings;
  unreadableFile: string | null;
  /** The guide's steps still ahead, in the order they come; empty once the guide is over. */
  guideLeft: GuideStep[];
  /** "Not now" was pressed twice on the offer to turn on notifications, on this device: it stays away. */
  notificationsDeclined: boolean;
  /** The Mac app looks for a new version of itself on its own (on this device). */
  checkUpdates: boolean;
}

/** A card in the address book, as the picker shows it. */
export interface ContactChoice {
  /** This device's id for the card. */
  id: string;
  name: string;
  /** The person is in the list already. */
  added: boolean;
}

/** The address book's cards, or why the app can't see them. */
export type ContactList =
  | {
      status: "allowed";
      contacts: ContactChoice[];
      /** Only some contacts are shared with the app (iPhone). */
      limited: boolean;
      /** The cards just chosen in Apple's own sheets: they go straight to "how often". */
      picked: string[];
    }
  /** Not asked yet: the app explains before Apple asks. */
  | { status: "notAsked" }
  | { status: "denied" };

/** Whether the app may send notifications. Only the iPhone can answer "notAsked": it asks when the user turns notifications on. */
export type NotificationAccess = "allowed" | "notAsked" | "denied";

export interface ApiError {
  kind: "invalid" | "storage" | "badCall";
  message: string;
  /** The input it is about, named as the command's argument ("name", "lastConnected", "end"…). */
  field?: string;
}

/** The field an error is about, if it names one. */
export function errorField(e: unknown): string | null {
  return e && typeof e === "object" && "field" in e && typeof e.field === "string" ? e.field : null;
}

/** What kind of error a command failed with, when it says (`ApiError.kind`). */
export function errorKind(e: unknown): ApiError["kind"] | null {
  return e && typeof e === "object" && "kind" in e && typeof e.kind === "string" ? (e.kind as ApiError["kind"]) : null;
}

export function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string") return e.message;
  if (typeof e === "string") return e;
  return "Something went wrong.";
}

/** How syncing with the account is going. */
export interface SyncStatus {
  /** A sync is running now. */
  syncing: boolean;
  /** When the last sync finished, in milliseconds since 1970. */
  lastSynced: number | null;
  /** Why the last sync failed, if it did. */
  error: string | null;
}

/** The Friendship Reminder account, as the Account section shows it. */
export type Account =
  | { status: "unavailable"; reason: string }
  | { status: "signedOut"; warning: string | null }
  | { status: "signedIn"; email: string | null; warning: string | null; sync?: SyncStatus | null };

/** Sent to every window after any change, with the new view. */
export const VIEW_CHANGED = "view-changed";

/** Sent to the windows when a link from a contact card opened the app on someone, or the dropdown asked for a pane. */
export const SHOW_REQUEST = "show-request";

/** Where the Settings window was asked to open (Mac), on People. */
export type ShowPane = "people" | "addPerson";

/**
 * What a window was asked to show: the person a contact card's link opened the app on, a card whose
 * person isn't in the list any more, or (from the dropdown) People or its Add person.
 */
export type ShowRequest = { show: "person"; id: number } | { show: "missingPerson" } | { show: ShowPane };

/** A new version of the Mac app, as the windows show it (the iPhone's come from TestFlight). */
export interface UpdateStatus {
  /** Goes up with every change: a window keeps the newest of what it hears. */
  seq: number;
  /** This version (empty until the app has started looking after updates). */
  current: string;
  /** This copy can update itself (its build has the app's key). */
  canUpdate: boolean;
  /** A newer version ready to install. */
  available: string | null;
  /** Looking now. */
  checking: boolean;
  /** Downloading and installing now (the app restarts after). */
  installing: boolean;
  /** When it last looked and heard back, in milliseconds since 1970. */
  lastChecked: number | null;
  /** Why the last look didn't work (it tries again later). */
  error: string | null;
  /** Why the last install didn't work, until the next look. */
  installError: string | null;
}

/** Sent to every window when what's known about a new version changes, with the new status. */
export const UPDATE_CHANGED = "update-changed";

/** Sent to every window when the account changes, with the new account. */
export const ACCOUNT_CHANGED = "account-changed";

/** Which column of a file holds the names (from 0); with `last`, first names there and last names in `last`. */
export interface FileNames {
  column: number;
  last?: number;
}

/** Someone in a file of people to add. */
export interface FilePerson {
  name: string;
  frequencyDays: number;
  /** The last time in touch the file gives, when the app can use it. */
  lastConnected?: IsoDate;
  /** Someone with this name is in the list already. */
  added: boolean;
}

/** What friends-core found in a file of people to add. */
export interface FileRead {
  names: FileNames;
  /** Other ways to read the names, to pick from (empty when there's only one). */
  nameChoices: { label: string; names: FileNames }[];
  /** The heading of the column "how often" comes from. */
  frequencyColumn?: string;
  /** The heading of the column the last time in touch comes from. */
  lastColumn?: string;
  people: FilePerson[];
  /** Rows left out because their name came earlier in the file. */
  repeated: number;
}

/**
 * What a command answers: the new view (every window gets it too) and, when its change can be taken
 * back (a Done, removing blocked dates), the token for `api.undo`: the caller's alone.
 */
export type Answer = View & { undoToken?: number };

function call(cmd: string, args: Record<string, unknown> = {}): Promise<Answer> {
  return invoke<Answer>("call", { cmd, args });
}

export const api = {
  getView: () => call("get_view"),
  addPerson: (p: { name: string; frequencyDays: number; lastConnected: IsoDate }) => call("add_person", p),
  /** Leave out lastConnected when it wasn't changed, so a "Done" made meanwhile is kept. */
  updatePerson: (p: { id: number; name: string; frequencyDays: number; lastConnected?: IsoDate }) =>
    call("update_person", p),
  /**
   * Adds several people at once (from a file), each with how often and, when given, their own last time in touch
   * (else `lastConnected`). People already in the list are left out. Undo takes them all back.
   */
  addPeople: (people: { name: string; frequencyDays: number; lastConnected?: IsoDate }[], lastConnected: IsoDate) =>
    call("add_people", { people, lastConnected }),
  /** Reads a file of people to add (its bytes in base64), on this device. Changes nothing. */
  readFile: (args: { fileName: string; data: string; dayFirst: boolean; names?: FileNames }) =>
    invoke<FileRead>("read_file", { args }),
  deletePeople: (ids: number[]) => call("delete_people", { ids }),
  /** `on` is the day you were in touch; today when left out. */
  markDone: (id: number, on?: IsoDate) => call("mark_done", on ? { id, on } : { id }),
  /**
   * Takes back the change a view's `undoToken` names (a Done, removing blocked dates), as the core
   * kept it. Refused when it can't be any more (the person changed since, say).
   */
  undo: (token: number) => call("undo", { token }),
  addBlocked: (b: { start: IsoDate; end: IsoDate; label: string }) => call("add_blocked", b),
  deleteBlocked: (id: number) => call("delete_blocked", { id }),
  /** The day setting, with the days for Custom day saved in the same change when given. */
  setDayToggle: (dayToggle: DayToggle, customDays?: Weekday[]) =>
    call("set_day_toggle", customDays ? { dayToggle, customDays } : { dayToggle }),
  setNotifications: (on: boolean) => call("set_notifications", { on }),
  /** A step of the first-run guide is behind you (done or skipped). */
  finishGuide: (step: GuideStep) => call("finish_guide", { step }),
  /** "Not now" on the offer to turn on notifications: after the second, it stays away. */
  notifyLater: () => call("notify_later"),
  /** The cards in Contacts. Asks for access only when `ask` (after the app explained why). */
  listContacts: (ask: boolean) => invoke<ContactList>("list_contacts", { ask }),
  /**
   * Opens the app's page in iOS Settings for sharing more contacts (only some shared, on iPhone), and once the user is back
   * answers the cards, with those just shared as `picked`.
   */
  shareMoreContacts: () => invoke<ContactList>("share_more_contacts"),
  /**
   * Contacts turned off: opens the settings that turn it on (the app's page in iOS Settings, and once the user is back
   * answers the cards; on the Mac, System Settings › Privacy & Security › Contacts, answering at once).
   */
  openContactsSettings: () => invoke<ContactList>("open_contacts_settings"),
  /** iPhone: opens the app's page in iOS Settings, and resolves once the user comes back. */
  openAppSettings: () => invoke<void>("open_app_settings"),
  /**
   * Adds the people picked in Contacts, each with their own frequency, in touch today, and links each to their card (on this device,
   * and with a link on the card the other devices find).
   */
  importContacts: (people: { name: string; contact: string; frequencyDays: number }[]) =>
    invoke<View>("import_contacts", { people }),
  notificationAccess: () => invoke<NotificationAccess>("notification_access"),
  /** Asks iOS to allow notifications (its question shows the first time), and answers what the user chose. */
  allowNotifications: () => invoke<NotificationAccess>("allow_notifications"),
  getLaunchAtLogin: () => invoke<boolean>("get_launch_at_login"),
  setLaunchAtLogin: (on: boolean) => invoke<boolean>("set_launch_at_login", { on }),
  /** Opens the Settings window (on the Mac), at People or its Add person when `show` says so. */
  openPreferences: (show?: ShowPane) => invoke<void>("open_preferences", show ? { show } : {}),
  hideDropdown: () => invoke<void>("hide_dropdown"),
  /** Fits the menu bar list's window to a list `height` tall; answers the height it got (within limits). */
  fitDropdown: (height: number) => invoke<number>("fit_dropdown", { height }),
  quit: () => invoke<void>("quit"),
  onViewChanged: (f: (v: View) => void): Promise<UnlistenFn> => listen<View>(VIEW_CHANGED, (e) => f(e.payload)),
  getAccount: () => invoke<Account>("get_account"),
  /**
   * Opens Sign in with Apple in the browser and resolves once it comes back (or is cancelled, which
   * isn't an error: the account just stays signed out).
   */
  signInWithApple: (attempt: string) => invoke<Account>("sign_in_with_apple", { attempt }),
  /** Stops sign-in `attempt`, even one that hasn't started waiting for the browser yet. */
  cancelSignIn: (attempt: string) => invoke<Account>("cancel_sign_in", { attempt }),
  signOut: () => invoke<Account>("sign_out"),
  /** Deletes the account for good (after Apple's sheet on iPhone, which `attempt` names), then signs out. */
  deleteAccount: (attempt: string) => invoke<Account & { deleted: boolean }>("delete_account", { attempt }),
  /** What this window was asked to show (a link from a contact card, say), once (null when nothing is waiting). */
  takeShowRequest: () => invoke<ShowRequest | null>("take_show_request"),
  onShowRequest: (f: () => void): Promise<UnlistenFn> => listen(SHOW_REQUEST, () => f()),
  /** The Mac: what's known about a new version. (The iPhone has no such command: it rejects.) */
  updateStatus: () => invoke<UpdateStatus>("update_status"),
  /** The Mac: looks for a new version now. */
  checkForUpdate: () => invoke<UpdateStatus>("check_for_update"),
  /** The Mac: installs the new version and restarts into it. */
  installUpdate: () => invoke<void>("install_update"),
  /** The Mac: whether it looks for a new version on its own, on this device. */
  setCheckUpdates: (on: boolean) => invoke<Answer>("set_check_updates", { on }),
  onUpdateChanged: (f: (u: UpdateStatus) => void): Promise<UnlistenFn> =>
    listen<UpdateStatus>(UPDATE_CHANGED, (e) => f(e.payload)),
  onAccountChanged: (f: (a: Account) => void): Promise<UnlistenFn> =>
    listen<Account>(ACCOUNT_CHANGED, (e) => f(e.payload)),
};
