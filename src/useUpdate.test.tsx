import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "./api";

let push: (s: UpdateStatus) => void = () => {};
let answer!: (s: UpdateStatus) => void;
vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: {
    onUpdateChanged: (f: (s: UpdateStatus) => void) => {
      push = f;
      return Promise.resolve(() => {});
    },
    updateStatus: () => new Promise<UpdateStatus>((resolve) => (answer = resolve)),
  },
}));
const { useUpdate } = await import("./useUpdate");

const status = (s: Partial<UpdateStatus>): UpdateStatus => ({
  seq: 1,
  current: "0.5.0",
  canUpdate: true,
  available: null,
  checking: false,
  installing: false,
  lastChecked: null,
  error: null,
  installError: null,
  ...s,
});

describe("useUpdate", () => {
  it("keeps the newest of what it hears, whatever order it comes in", async () => {
    const { result } = renderHook(() => useUpdate());
    await act(async () => {});
    // A look finishes (an event) before the slower first answer arrives.
    act(() => push(status({ seq: 5, available: "0.6.0" })));
    await act(async () => answer(status({ seq: 3, checking: true })));
    expect(result.current.status?.available).toBe("0.6.0");
    expect(result.current.status?.checking).toBe(false);
  });

  it("shows nothing until the app is ready, and an install that failed to every window", async () => {
    const { result } = renderHook(() => useUpdate());
    await act(async () => answer(status({ seq: 0, current: "" })));
    expect(result.current.status).toBeNull();
    act(() => push(status({ seq: 2, available: "0.6.0", installError: "Couldn't install the new version." })));
    expect(result.current.error).toBe("Couldn't install the new version.");
  });
});
