/**
 * Settings › General › Account (the Settings tab on iPhone): Sign in with Apple, who is signed in,
 * Sign out, and Delete Account (which the App Store asks every app with accounts to offer).
 */
import { useRef, useState } from "react";
import { type SyncStatus } from "./api";
import { timeAgo } from "./format";
import { CancelSignInButton, SignInWithAppleButton, waitingText } from "./SignInButtons";
import { useAccount } from "./useAccount";
import { useFocusWhenGone } from "./useFocusWhenGone";
import { useNow } from "./useNow";

/** The line under the account about syncing. */
function syncLine(sync: SyncStatus | null | undefined, now: number): string {
  if (sync?.error) return sync.error;
  if (sync?.lastSynced != null)
    return `Your list is synced with your account. Last synced ${timeAgo(sync.lastSynced, now)}.`;
  if (sync?.syncing) return "Syncing your list with your account…";
  return "Your list will sync with your account in a moment.";
}

/** `phone`: signing in happens in a sheet over the app, not the browser. */
export function AccountSection({ phone = false }: { phone?: boolean }) {
  const signIn = useAccount();
  const { account, loadError, cancelError, attempt, busy, error, deleted, signOut, deleteAccount } = signIn;
  const now = useNow();
  // Sign out and Delete Account ask first, in the rows, and say what happens to the list.
  const [confirming, setConfirming] = useState<"signOut" | "delete" | null>(null);
  const signedIn = account?.status === "signedIn";
  if (confirming && (!signedIn || attempt)) setConfirming(null);
  const device = phone ? "iPhone" : "Mac";
  // Each button gives way to another in the same row: Sign in with Apple to Cancel while it waits,
  // Cancel (or a failed sign-in) back to Sign in with Apple, a sign-in to Sign out, and Sign out to
  // Sign in with Apple. Focus goes to the button that took the pressed one's place, not to the page.
  // While signing out every button is off, so "busy" counts as a row of its own: focus moves on once
  // the new row's button can take it. Sign out and Delete Account give way to their question (focus
  // on Cancel there).
  const row = attempt ? "waiting" : busy ? "busy" : signedIn ? (confirming ?? "signedIn") : "signedOut";
  const buttons = useRef<HTMLDivElement>(null);
  const swap = useFocusWhenGone(row, () => buttons.current?.querySelector<HTMLElement>("button:not(:disabled)"), {
    inPlace: true,
  });

  return (
    <div className="setting-group">
      <h3 className="section-label">Account</h3>
      <div className="choice-list" ref={buttons} {...swap}>
        {attempt ? (
          <div className="account-row">
            <span className="choice-text">{waitingText(phone)}</span>
            <CancelSignInButton signIn={signIn} />
          </div>
        ) : account?.status === "signedIn" && confirming === "signOut" ? (
          <div className="account-row account-confirm">
            <span className="choice-text">Sign out? Your list stays on this {device} but stops syncing.</span>
            <span className="account-actions">
              <button className="btn btn-outline" disabled={busy} onClick={() => setConfirming(null)}>
                Cancel
              </button>
              <button
                className={phone ? "btn btn-danger" : "btn btn-outline"}
                disabled={busy}
                onClick={async () => {
                  await signOut();
                  setConfirming(null);
                }}
              >
                Sign out
              </button>
            </span>
          </div>
        ) : account?.status === "signedIn" && confirming === "delete" ? (
          <div className="account-row account-confirm" role="group" aria-labelledby="delete-account-question">
            <span id="delete-account-question">
              <span className="choice-title">Delete your account?</span>
              <br />
              <span className="choice-text">
                Your account and the list synced to it are deleted for good. This {device} keeps its list, unsynced.
                Your other devices are signed out and keep their copies.
                {phone && " Apple asks you to confirm it's you."}
              </span>
            </span>
            <span className="account-actions">
              <button className="btn btn-outline" disabled={busy} onClick={() => setConfirming(null)}>
                Cancel
              </button>
              <button
                className="btn btn-danger"
                disabled={busy}
                onClick={async () => {
                  await deleteAccount();
                  setConfirming(null);
                }}
              >
                Delete Account
              </button>
            </span>
          </div>
        ) : account?.status === "signedIn" ? (
          <>
            <div className="account-row">
              <span>
                <span className="choice-title">Signed in with Apple</span>
                {account.email && (
                  <>
                    <br />
                    <span className="choice-text" data-testid="account-email">
                      {account.email}
                    </span>
                  </>
                )}
              </span>
              <button className="btn btn-outline" disabled={busy} onClick={() => setConfirming("signOut")}>
                Sign out
              </button>
            </div>
            <div className="account-row">
              <button className="btn btn-quiet btn-destructive" disabled={busy} onClick={() => setConfirming("delete")}>
                Delete Account…
              </button>
            </div>
          </>
        ) : (
          <div className="account-row">
            <span className="choice-text">
              Sign in to keep your list in your Friendship Reminder account, ready for your other devices.
            </span>
            <SignInWithAppleButton signIn={signIn} />
          </div>
        )}
      </div>
      {account?.status === "signedIn" && !attempt && (
        // A failed sync tries again by itself: a quiet line, not an error. (A sign-in that can't be
        // renewed signs out, and Sign in with Apple shows in its place.)
        <p className="hint" data-testid="sync-status">
          {syncLine(account.sync, now)}
        </p>
      )}
      {account?.status === "signedOut" && deleted && (
        <p className="hint" role="status">
          Your account was deleted. Your list stays on this {device}.
        </p>
      )}
      {account?.status === "unavailable" && <p className="hint">{account.reason}</p>}
      {account?.status !== "unavailable" && account?.warning && <p className="hint">{account.warning}</p>}
      {loadError && (
        <p className="error" role="alert">
          {loadError}
        </p>
      )}
      {cancelError && (
        <p className="error" role="alert">
          {cancelError}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
