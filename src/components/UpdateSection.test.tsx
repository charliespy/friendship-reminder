import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus, View } from "../api";
import type { useUpdate } from "../useUpdate";
import { UpdateLine } from "./UpdateLine";

// What the Updates group reads from the app: set by each test.
let current: ReturnType<typeof useUpdate>;
vi.mock("../useUpdate", () => ({ useUpdate: () => current }));
const { UpdateSection } = await import("./UpdateSection");

const view = { checkUpdates: true } as View;
const base: UpdateStatus = {
  seq: 1,
  current: "0.5.0",
  canUpdate: true,
  available: null,
  checking: false,
  installing: false,
  lastChecked: null,
  error: null,
  installError: null,
};

function update(s: Partial<UpdateStatus> | null, error: string | null = null) {
  current = {
    status: s && { ...base, ...s },
    error,
    check: vi.fn(() => Promise.resolve(true)),
    install: vi.fn(() => Promise.resolve(true)),
  };
  return current;
}

afterEach(cleanup);

describe("UpdateSection", () => {
  it("says this version is the latest once checked, and offers Check Now", () => {
    const u = update({ lastChecked: Date.now() });
    render(<UpdateSection view={view} />);
    expect(screen.getByTestId("update-status").textContent).toBe(
      "Friendship Reminder 0.5.0 is the latest version. Checked just now.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Check Now" }));
    expect(u.check).toHaveBeenCalled();
  });

  it("offers Install and Restart for a new version, and says why it couldn't", () => {
    const u = update({ available: "0.6.0" }, "Couldn't install the new version.");
    render(<UpdateSection view={view} />);
    expect(screen.getByTestId("update-status").textContent).toBe("Version 0.6.0 is ready to install. You have 0.5.0.");
    fireEvent.click(screen.getByRole("button", { name: "Install and Restart" }));
    expect(u.install).toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Couldn't install the new version.");
  });

  it("says a copy without the app's key can't update itself, with nothing to press", () => {
    update({ canUpdate: false });
    render(<UpdateSection view={view} />);
    expect(screen.getByTestId("update-status").textContent).toContain("This copy can't update itself");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps one button while it looks, so focus stays on it", () => {
    const u = update({ checking: true });
    render(<UpdateSection view={view} />);
    const button = screen.getByRole("button", { name: "Check Now" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(u.check).not.toHaveBeenCalled();
  });

  it("shows nothing where the app doesn't update itself (iPhone)", () => {
    update(null);
    const { container } = render(<UpdateSection view={view} />);
    expect(container.textContent).toBe("");
  });
});

describe("UpdateLine", () => {
  it("shows in the menu bar list only when a new version is ready", () => {
    update({});
    const { rerender, container } = render(<UpdateLine />);
    expect(container.textContent).toBe("");
    update({ available: "0.6.0" });
    rerender(<UpdateLine />);
    expect(screen.getByRole("status").textContent).toContain("Version 0.6.0 is ready");
    update({ available: "0.6.0", installing: true });
    rerender(<UpdateLine />);
    expect(screen.getByRole("button", { name: "Install and Restart" })).toHaveProperty("disabled", true);
  });
});
