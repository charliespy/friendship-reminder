import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Account, GuideStep, Person, View } from "./api";

const finishGuide = vi.fn<(step: string) => Promise<View>>();
const notifyLater = vi.fn<() => Promise<View>>(() => new Promise(() => {}));
let account: Account = { status: "signedOut", warning: null };

vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: {
    finishGuide: (step: string) => finishGuide(step),
    notifyLater: () => notifyLater(),
    getAccount: () => Promise.resolve(account),
    onAccountChanged: () => Promise.resolve(() => {}),
    listContacts: () => new Promise(() => {}),
  },
}));

const { WithGuide, guideStep } = await import("./Guide");

/** Which steps are behind you, as the core keeps them. */
type Steps = Record<GuideStep, boolean>;

function view(guide: Steps, people: Person[] = []): View {
  return {
    today: "2026-11-18",
    people,
    blocked: [],
    settings: { dayToggle: "weekendsOnly", customDays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], notifications: true },
    unreadableFile: null,
    guideLeft: (["signIn", "import", "ready"] as const).filter((step) => !guide[step]),
    notificationsDeclined: false,
    checkUpdates: true,
  };
}

const someone = { id: 1, name: "Maya Chen", notificationDate: "2026-12-14" } as Person;
const fresh = { signIn: false, import: false, ready: false };
const done = { signIn: true, import: true, ready: true };
const signedOut: Account = { status: "signedOut", warning: null };
const signedIn = (lastSynced: number | null): Account => ({
  status: "signedIn",
  email: null,
  warning: null,
  sync: { syncing: lastSynced == null, lastSynced, error: null },
});

afterEach(() => {
  cleanup();
  finishGuide.mockReset();
  account = signedOut;
});

describe("guideStep", () => {
  it("shows the sign-in page first, to someone signed out", () => {
    expect(guideStep(view(fresh), signedOut)).toBe("signIn");
  });

  it("goes on to Contacts when there's nothing to sign in to", () => {
    expect(guideStep(view(fresh), { status: "unavailable", reason: "" })).toBe("import");
  });

  it("offers Contacts once signing in is behind you, while the list is empty", () => {
    expect(guideStep(view({ signIn: true, import: false, ready: false }), signedOut)).toBe("import");
  });

  it("ends on You're set once Contacts is behind you, until it's been seen", () => {
    expect(guideStep(view({ signIn: true, import: true, ready: false }, [someone]), signedOut)).toBe("ready");
    expect(guideStep(view(done, [someone]), signedOut)).toBeNull();
  });

  it("still asks a signed-out user to sign in before You're set", () => {
    expect(guideStep(view({ signIn: false, import: true, ready: false }, [someone]), signedOut)).toBe("signIn");
    expect(guideStep(view({ signIn: false, import: true, ready: false }, [someone]), signedIn(1000))).toBe("ready");
  });

  it("waits for a signed-in device's first sync before offering Contacts", () => {
    expect(guideStep(view(fresh), signedIn(null))).toBe("waitForList");
    expect(guideStep(view(fresh), signedIn(1000))).toBe("import");
  });

  it("is over once every step is", () => {
    expect(guideStep(view(done), signedOut)).toBeNull();
  });
});

describe("WithGuide", () => {
  it("shows the app at once when the guide is done", () => {
    render(
      <WithGuide view={view(done)} landing="app">
        the app
      </WithGuide>,
    );
    expect(screen.getByText("the app")).toBeTruthy();
  });

  it("shows the sign-in page in place of the app for a new user", async () => {
    render(
      <WithGuide view={view(fresh)} landing="app">
        the app
      </WithGuide>,
    );
    expect(await screen.findByRole("heading", { name: "Welcome to Friendship Reminder" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect(screen.queryByText("the app")).toBeNull();
  });

  it("says so when Not now can't be saved", async () => {
    finishGuide.mockRejectedValue({ kind: "storage", message: "Couldn't save your changes: disk full" });
    render(
      <WithGuide view={view(fresh)} landing="app">
        the app
      </WithGuide>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect((await screen.findByRole("alert")).textContent).toContain("disk full");
  });

  it("sends focus into the app when the guide closes, as it would be lost with the guide's button", async () => {
    const app = <button id="app">the app</button>;
    const { rerender } = render(
      <WithGuide view={view(fresh)} landing="app">
        {app}
      </WithGuide>,
    );
    const notNow = await screen.findByRole("button", { name: "Not now" });
    notNow.focus();
    rerender(
      <WithGuide view={view(done)} landing="app">
        {app}
      </WithGuide>,
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "the app" }));
  });

  it("sends focus to the next page's heading when a page of the guide gives way to the next", async () => {
    const app = <button id="app">the app</button>;
    const { rerender } = render(
      <WithGuide view={view(fresh)} landing="app">
        {app}
      </WithGuide>,
    );
    const notNow = await screen.findByRole("button", { name: "Not now" });
    notNow.focus();
    rerender(
      <WithGuide view={view({ signIn: true, import: false, ready: false })} landing="app">
        {app}
      </WithGuide>,
    );
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Who do you want to keep up with?" }));
  });

  it("lists the first reminders on You're set, and Done ends the guide", async () => {
    finishGuide.mockResolvedValue(view(done));
    render(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} landing="app">
        the app
      </WithGuide>,
    );
    expect(await screen.findByRole("heading", { name: "You're set" })).toBeTruthy();
    expect(screen.getByText("Maya Chen")).toBeTruthy();
    // Not one of the counted pages: it follows only when people were added.
    expect(screen.queryByText(/^Step \d of/)).toBeNull();
    // Which days reminders aim for (Weekends only here), and where to change that.
    expect(screen.getByText("Reminders aim for weekends. You can change that in Settings.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(finishGuide).toHaveBeenCalledWith("ready");
  });

  it("on iPhone, offers to turn notifications on, and moves on once iOS has answered", async () => {
    finishGuide.mockResolvedValue(view(done));
    const allow = vi.fn(() => Promise.resolve("allowed" as const));
    const notify = { access: "notAsked" as const, allow, busy: false, error: null, clearError: vi.fn() };
    render(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} phone notify={notify} landing="app">
        the app
      </WithGuide>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications" }));
    expect(allow).toHaveBeenCalled();
    await vi.waitFor(() => expect(finishGuide).toHaveBeenCalledWith("ready"));
  });

  it("stays on You're set when asking iOS failed, with the error shown", async () => {
    const allow = vi.fn(() => Promise.resolve(null));
    const notify = { access: "notAsked" as const, allow, busy: false, error: "iOS didn't answer.", clearError: vi.fn() };
    render(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} phone notify={notify} landing="app">
        the app
      </WithGuide>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications" }));
    await vi.waitFor(() => expect(allow).toHaveBeenCalled());
    expect(finishGuide).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("iOS didn't answer.");
  });

  it("puts away the error from asking iOS when Not now moves on, so Today's card doesn't show it", async () => {
    finishGuide.mockResolvedValue(view(done));
    const clearError = vi.fn();
    const notify = { access: "notAsked" as const, allow: vi.fn(), busy: false, error: "iOS didn't answer.", clearError };
    render(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} phone notify={notify} landing="app">
        the app
      </WithGuide>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(finishGuide).toHaveBeenCalledWith("ready");
    await vi.waitFor(() => expect(clearError).toHaveBeenCalled());
    // It counts like Today's card's "Not now": after a second, the offer stays away.
    expect(notifyLater).toHaveBeenCalled();
  });

  it("keeps the error from asking iOS when Not now couldn't be saved", async () => {
    finishGuide.mockRejectedValue({ kind: "storage", message: "Couldn't save your changes: disk full" });
    const clearError = vi.fn();
    const notify = { access: "notAsked" as const, allow: vi.fn(), busy: false, error: "iOS didn't answer.", clearError };
    render(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} phone notify={notify} landing="app">
        the app
      </WithGuide>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(await screen.findByText(/disk full/)).toBeTruthy();
    expect(clearError).not.toHaveBeenCalled();
  });

  it("leaves an error on the page it came from, not the next one", async () => {
    finishGuide.mockRejectedValue({ kind: "storage", message: "Couldn't save your changes: disk full" });
    const { rerender } = render(
      <WithGuide view={view({ signIn: true, import: false, ready: false })} landing="app">
        the app
      </WithGuide>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    expect((await screen.findByRole("alert")).textContent).toContain("disk full");
    // People added from the picker move the guide on by themselves.
    rerender(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} landing="app">
        the app
      </WithGuide>,
    );
    expect(await screen.findByRole("heading", { name: "You're set" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("counts no pages for someone signed in before the guide began, who skips the welcome", async () => {
    account = signedIn(1000);
    render(
      <WithGuide view={view({ signIn: false, import: false, ready: false })} landing="app">
        the app
      </WithGuide>,
    );
    expect(await screen.findByRole("heading", { name: "Who do you want to keep up with?" })).toBeTruthy();
    expect(screen.queryByText(/^Step \d of/)).toBeNull();
  });

  it("counts no pages when there's no account server, as Contacts is the only one then", async () => {
    account = { status: "unavailable", reason: "" };
    render(
      <WithGuide view={view({ signIn: true, import: false, ready: false })} landing="app">
        the app
      </WithGuide>,
    );
    expect(await screen.findByRole("heading", { name: "Who do you want to keep up with?" })).toBeTruthy();
    expect(screen.queryByText(/^Step \d of/)).toBeNull();
  });

  it("on iPhone, holds the reminder buttons, turned off, while the permission is still being read", async () => {
    const notify = { access: null, allow: vi.fn(), busy: false, error: null, clearError: vi.fn() };
    render(
      <WithGuide view={view({ signIn: true, import: true, ready: false }, [someone])} phone notify={notify} landing="app">
        the app
      </WithGuide>,
    );
    const turnOn = (await screen.findByRole("button", { name: "Turn on notifications" })) as HTMLButtonElement;
    expect(turnOn.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Not now" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  });

  it("says what to do when the list takes a while to come down", async () => {
    vi.useFakeTimers();
    try {
      account = signedIn(null);
      render(
        <WithGuide view={view(fresh)} landing="app">
          the app
        </WithGuide>,
      );
      await act(async () => {});
      expect(screen.getByRole("heading", { name: "Getting your list" })).toBeTruthy();
      expect(screen.queryByText(/Taking a while\?/)).toBeNull();
      act(() => vi.advanceTimersByTime(15_000));
      expect(screen.getByText(/Taking a while\? Check your connection, or skip/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
