import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account } from "./api";

const getAccount = vi.fn<() => Promise<Account>>();
const signInWithApple = vi.fn<(attempt: string) => Promise<Account>>();
const signOut = vi.fn<() => Promise<Account>>();
const cancelSignIn = vi.fn<(attempt: string) => Promise<Account>>();
const deleteAccount = vi.fn<(attempt: string) => Promise<Account & { deleted: boolean }>>();
let pushAccount: (a: Account) => void = () => {};

vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: {
    getAccount: () => getAccount(),
    signInWithApple: (attempt: string) => signInWithApple(attempt),
    signOut: () => signOut(),
    cancelSignIn: (attempt: string) => cancelSignIn(attempt),
    deleteAccount: (attempt: string) => deleteAccount(attempt),
    onAccountChanged: (f: (a: Account) => void) => {
      pushAccount = f;
      return Promise.resolve(() => {});
    },
  },
}));

const { AccountSection } = await import("./AccountSection");

async function open(a: Account) {
  getAccount.mockResolvedValue(a);
  render(<AccountSection />);
  await act(async () => {});
}

const signInButton = () => screen.getByRole("button", { name: /Sign in with Apple/ });

beforeEach(() => {
  getAccount.mockReset();
  signInWithApple.mockReset();
  cancelSignIn.mockReset();
  signOut.mockReset();
  deleteAccount.mockReset();
});
afterEach(cleanup);

describe("AccountSection", () => {
  it("signs in with Apple and shows who is signed in", async () => {
    await open({ status: "signedOut", warning: null });
    signInWithApple.mockResolvedValue({ status: "signedIn", email: "ana@example.com", warning: null });
    await act(async () => fireEvent.click(signInButton()));
    expect(screen.getByText("Signed in with Apple")).toBeTruthy();
    expect(screen.getByTestId("account-email").textContent).toBe("ana@example.com");
  });

  it("waits for the browser, and Cancel stops waiting", async () => {
    await open({ status: "signedOut", warning: null });
    let finish: (a: Account) => void = () => {};
    signInWithApple.mockReturnValue(new Promise((r) => (finish = r)));
    cancelSignIn.mockImplementation(async () => {
      finish({ status: "signedOut", warning: null });
      return { status: "signedOut", warning: null };
    });
    await act(async () => fireEvent.click(signInButton()));
    expect(screen.getByText(/Finish signing in with Apple in your browser/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    // Cancel names the sign-in it stops.
    expect(cancelSignIn).toHaveBeenCalledWith(signInWithApple.mock.calls[0]?.[0]);
    expect((signInButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("asks before signing out, saying what happens, and signs out", async () => {
    await open({ status: "signedIn", email: null, warning: null });
    expect(screen.queryByTestId("account-email")).toBeNull();
    signOut.mockResolvedValue({ status: "signedOut", warning: null });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(signOut).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "Sign out? Your list goes with your account: it leaves this Mac and comes back when you sign in again.",
      ),
    ).toBeTruthy();
    // Cancel goes back, with nothing done.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(signOut).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signInButton()).toBeTruthy();
  });

  it("on iPhone, asks about this iPhone, with a red Sign out", async () => {
    getAccount.mockResolvedValue({ status: "signedIn", email: null, warning: null });
    render(<AccountSection phone />);
    await act(async () => {});
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(screen.getByText(/it leaves this iPhone/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).className).toContain("btn-danger");
  });

  it("keeps focus on the button that takes the pressed one's place", async () => {
    await open({ status: "signedOut", warning: null });
    signInWithApple.mockResolvedValue({ status: "signedIn", email: null, warning: null });
    signInButton().focus();
    await act(async () => fireEvent.click(signInButton()));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sign out" }));
    // Sign out gives way to its question, with focus on Cancel; Cancel back to Sign out.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sign out" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    // Signing out turns every button off until it answers: focus waits for Sign in with Apple.
    let answer: (a: Account) => void = () => {};
    signOut.mockReturnValue(new Promise((r) => (answer = r)));
    screen.getByRole("button", { name: "Sign out" }).focus();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    await act(async () => answer({ status: "signedOut", warning: null }));
    expect(document.activeElement).toBe(signInButton());
  });

  it("explains why a build can't sign in, with the button off", async () => {
    await open({
      status: "unavailable",
      reason: "This copy of Friendship Reminder isn't signed for Sign in with Apple.",
    });
    expect((signInButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/isn't signed for Sign in with Apple/)).toBeTruthy();
  });

  it("shows a failed sign-in and keeps the button", async () => {
    await open({ status: "signedOut", warning: null });
    signInWithApple.mockRejectedValue(
      "Couldn't reach the Friendship Reminder account. Check your internet connection.",
    );
    await act(async () => fireEvent.click(signInButton()));
    expect(screen.getByRole("alert").textContent).toMatch(/Couldn't reach/);
    expect((signInButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps a newer change when the first read answers late", async () => {
    let answer: (a: Account) => void = () => {};
    getAccount.mockReturnValue(new Promise((r) => (answer = r)));
    render(<AccountSection />);
    act(() => pushAccount({ status: "signedOut", warning: null }));
    await act(async () => answer({ status: "signedIn", email: "ana@example.com", warning: null }));
    expect(signInButton()).toBeTruthy();
  });

  it("keeps a newer change when a command answers late", async () => {
    await open({ status: "signedOut", warning: null });
    let answer: (a: Account) => void = () => {};
    signInWithApple.mockReturnValue(new Promise((r) => (answer = r)));
    await act(async () => fireEvent.click(signInButton()));
    // An account change lands while the sign-in waits; the sign-in's older answer must not undo it.
    act(() => pushAccount({ status: "signedOut", warning: null }));
    await act(async () => answer({ status: "signedIn", email: "ana@example.com", warning: null }));
    expect(signInButton()).toBeTruthy();
  });

  it("doesn't take a double-click on Sign in for a Cancel", async () => {
    await open({ status: "signedOut", warning: null });
    signInWithApple.mockReturnValue(new Promise(() => {}));
    await act(async () => fireEvent.click(signInButton()));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }), { detail: 2 }));
    expect(cancelSignIn).not.toHaveBeenCalled();
  });

  it("says when Cancel didn't work", async () => {
    await open({ status: "signedOut", warning: null });
    signInWithApple.mockReturnValue(new Promise(() => {}));
    cancelSignIn.mockRejectedValue("Friendship Reminder isn't answering.");
    await act(async () => fireEvent.click(signInButton()));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(screen.getByRole("alert").textContent).toBe("Friendship Reminder isn't answering.");
  });

  it("keeps Cancel while the sign-in waits, even if the account changes", async () => {
    await open({ status: "signedOut", warning: null });
    signInWithApple.mockReturnValue(new Promise(() => {}));
    await act(async () => fireEvent.click(signInButton()));
    act(() => pushAccount({ status: "signedIn", email: "ana@example.com", warning: null }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("shows a warning about the sign-in", async () => {
    await open({ status: "signedIn", email: null, warning: "Couldn't save your sign-in in the Keychain." });
    expect(screen.getByText(/Couldn't save your sign-in/)).toBeTruthy();
  });

  it("follows changes made elsewhere, like the check at launch", async () => {
    await open({ status: "signedIn", email: "ana@example.com", warning: null });
    act(() => pushAccount({ status: "signedOut", warning: null }));
    expect(signInButton()).toBeTruthy();
  });

  it("says how syncing is going", async () => {
    const minute = 60_000;
    await open({
      status: "signedIn",
      email: null,
      warning: null,
      sync: { syncing: false, lastSynced: Date.now() - 5 * minute, error: null },
    });
    expect(screen.getByTestId("sync-status").textContent).toBe(
      "Your list is synced with your account. Last synced 5 minutes ago.",
    );
    act(() =>
      pushAccount({
        status: "signedIn",
        email: null,
        warning: null,
        sync: {
          syncing: false,
          lastSynced: null,
          error: "Couldn't reach your Friendship Reminder account. Friendship Reminder will try again.",
        },
      }),
    );
    expect(screen.getByTestId("sync-status").textContent).toMatch(/Couldn't reach/);
    // It tries again by itself: a quiet line, not an error.
    expect(screen.getByTestId("sync-status").className).toBe("hint");
    act(() =>
      pushAccount({
        status: "signedIn",
        email: null,
        warning: null,
        sync: { syncing: true, lastSynced: null, error: null },
      }),
    );
    expect(screen.getByTestId("sync-status").textContent).toBe("Syncing your list with your account…");
    act(() => pushAccount({ status: "signedOut", warning: null }));
    expect(screen.queryByTestId("sync-status")).toBeNull();
  });

  describe("Delete Account", () => {
    const SIGNED_IN: Account = { status: "signedIn", email: "ana@example.com", warning: null };
    const button = (name: string) => screen.getByRole("button", { name });
    const click = (name: string) => act(async () => fireEvent.click(button(name)));

    it("asks first, saying what is deleted and what stays, then deletes", async () => {
      await open(SIGNED_IN);
      expect(button("Delete Account…").className).toContain("btn-destructive");
      button("Delete Account…").focus();
      await click("Delete Account…");
      const question = screen.getByRole("group", { name: /Delete your account\?/ });
      expect(question.textContent).toContain("deleted for good");
      expect(question.textContent).toContain(
        "Your account and your list are deleted for good, from this Mac and your other devices.",
      );
      expect(question.textContent).not.toContain("Apple asks");
      expect(button("Delete Account").className).toContain("btn-danger");
      expect(document.activeElement).toBe(button("Cancel"));
      deleteAccount.mockResolvedValue({ status: "signedOut", warning: null, deleted: true });
      await click("Delete Account");
      expect(deleteAccount).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("status").textContent).toBe("Your account and your list were deleted.");
      expect(screen.getByRole("button", { name: /Sign in with Apple/ })).toBeTruthy();
      // Signing in again clears the note.
      act(() => pushAccount(SIGNED_IN));
      act(() => pushAccount({ status: "signedOut", warning: null }));
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("Cancel deletes nothing", async () => {
      await open(SIGNED_IN);
      await click("Delete Account…");
      await click("Cancel");
      expect(deleteAccount).not.toHaveBeenCalled();
      expect(screen.getByText("Signed in with Apple")).toBeTruthy();
      expect(button("Delete Account…")).toBeTruthy();
    });

    it("on iPhone, says Apple will ask to confirm", async () => {
      getAccount.mockResolvedValue(SIGNED_IN);
      render(<AccountSection phone />);
      await act(async () => {});
      await click("Delete Account…");
      const question = screen.getByRole("group", { name: /Delete your account\?/ });
      expect(question.textContent).toContain("from this iPhone and your other devices");
      expect(question.textContent).toContain("Apple asks you to confirm it's you.");
    });

    it("closing Apple's sheet leaves the account as it was", async () => {
      await open(SIGNED_IN);
      await click("Delete Account…");
      deleteAccount.mockResolvedValue({ ...SIGNED_IN, deleted: false });
      await click("Delete Account");
      expect(screen.getByText("Signed in with Apple")).toBeTruthy();
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("doesn't say deleted when a sign-out meanwhile left nothing to delete", async () => {
      await open(SIGNED_IN);
      await click("Delete Account…");
      deleteAccount.mockResolvedValue({ status: "signedOut", warning: null, deleted: false });
      await click("Delete Account");
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.getByRole("button", { name: /Sign in with Apple/ })).toBeTruthy();
    });

    it("shows why a deletion failed and stays signed in", async () => {
      await open(SIGNED_IN);
      await click("Delete Account…");
      deleteAccount.mockRejectedValue(
        "Couldn't reach the Friendship Reminder account. Check your internet connection.",
      );
      await click("Delete Account");
      expect(screen.getByRole("alert").textContent).toMatch(/Couldn't reach/);
      expect(screen.getByText("Signed in with Apple")).toBeTruthy();
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("turns its buttons off while deleting", async () => {
      await open(SIGNED_IN);
      await click("Delete Account…");
      let finish: (a: Account & { deleted: boolean }) => void = () => {};
      deleteAccount.mockReturnValue(new Promise((r) => (finish = r)));
      await click("Delete Account");
      expect((button("Delete Account") as HTMLButtonElement).disabled).toBe(true);
      expect((button("Cancel") as HTMLButtonElement).disabled).toBe(true);
      await act(async () => finish({ status: "signedOut", warning: null, deleted: true }));
      expect(screen.getByRole("status")).toBeTruthy();
    });
  });
});
