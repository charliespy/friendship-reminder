/**
 * Settings › General › Updates (the Mac): this version, a new one when there is, Check Now, and
 * whether to look on its own. Looking asks GitHub for the latest release, and sends nothing else.
 */
import { api, type View } from "../api";
import { timeAgo } from "../format";
import { useUpdate } from "../useUpdate";
import { useNow } from "../useNow";
import { useAction } from "../useView";

function statusLine(status: NonNullable<ReturnType<typeof useUpdate>["status"]>, now: number): string {
  if (status.installing) return `Installing version ${status.available}… Friendship Reminder restarts when it's done.`;
  if (status.available) return `Version ${status.available} is ready to install. You have ${status.current}.`;
  if (status.checking) return "Looking for a new version…";
  // A look that didn't work (offline, say): it tries again later.
  if (status.error) return status.error;
  if (status.lastChecked != null) {
    return `Friendship Reminder ${status.current} is the latest version. Checked ${timeAgo(status.lastChecked, now)}.`;
  }
  return `This is Friendship Reminder ${status.current}.`;
}

export function UpdateSection({ view }: { view: View }) {
  const { status, error, check, install } = useUpdate();
  const toggle = useAction();
  const now = useNow();
  if (!status) return null;
  if (!status.canUpdate) {
    // A build without the app's key (made from source, say): new versions come from the website.
    return (
      <div className="setting-group">
        <h3 className="section-label">Updates</h3>
        <p className="hint" data-testid="update-status">
          This is Friendship Reminder {status.current}. This copy can't update itself: download new versions from the
          website.
        </p>
      </div>
    );
  }
  const busy = status.checking || status.installing;
  return (
    <div className="setting-group">
      <h3 className="section-label">Updates</h3>
      <div className="choice-list">
        <div className="account-row">
          <span className="choice-text" data-testid="update-status">
            {statusLine(status, now)}
          </span>
          {/* One button, so focus stays on it while it looks and when it turns into Install and
              Restart; busy, it says so (aria-disabled) instead of turning off and dropping focus. */}
          <button
            type="button"
            className={status.available ? "btn btn-primary" : "btn btn-outline"}
            aria-disabled={busy}
            onClick={() => {
              if (busy) return;
              void (status.available ? install() : check());
            }}
          >
            {status.available ? "Install and Restart" : "Check Now"}
          </button>
        </div>
        <label className="choice">
          <input
            type="checkbox"
            checked={view.checkUpdates}
            disabled={toggle.busy}
            onChange={(e) => {
              const on = e.target.checked;
              void toggle.run(() => api.setCheckUpdates(on));
            }}
          />
          <span>
            <span className="choice-title">Check for updates automatically</span>
            <br />
            <span className="choice-text">
              Once a day, Friendship Reminder asks GitHub for its latest version. It sends nothing about you or your
              list.
            </span>
          </span>
        </label>
      </div>
      {/* A later look that didn't work, while a version found before waits: say so too. */}
      {status.available && status.error && <p className="hint">{status.error}</p>}
      {(error ?? toggle.error) && (
        <p className="error" role="alert">
          {error ?? toggle.error}
        </p>
      )}
    </div>
  );
}
