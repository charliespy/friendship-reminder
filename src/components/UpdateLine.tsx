/** The menu bar list's line about a new version: what it is, and Install and Restart. */
import { useUpdate } from "../useUpdate";

export function UpdateLine() {
  const { status, error, install } = useUpdate();
  if (!status?.available) return null;
  return (
    <div className="update-line" role="status">
      <span className="update-text">
        {error ??
          (status.installing ? `Installing version ${status.available}…` : `Version ${status.available} is ready`)}
      </span>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        disabled={status.installing || status.checking}
        onClick={install}
      >
        Install and Restart
      </button>
    </div>
  );
}
