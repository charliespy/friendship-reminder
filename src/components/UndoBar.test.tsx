import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Answer, View } from "../api";

const undo = vi.fn<(token: number) => Promise<View>>();
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: { undo: (token: number) => undo(token) },
}));
const { UndoProvider, useOfferUndo, UNDO_MS } = await import("./UndoBar");

/** Two buttons that each offer an Undo, as a Done would. */
function Offers() {
  const offer = useOfferUndo();
  const answer = (token: number) => ({ undoToken: token }) as Answer;
  return (
    <>
      <button type="button" onClick={() => offer(answer(1), { message: "Marked Maya Chen as done" })}>
        First
      </button>
      <button type="button" onClick={() => offer(answer(2), { message: "Marked Theo Marsh as done" })}>
        Second
      </button>
    </>
  );
}

const REFUSED = { kind: "invalid", message: "Your days or blocked dates changed since, so this can't be undone." };
const NOT_SAVED = { kind: "storage", message: "Couldn't save your changes." };

const region = () => screen.getByRole("status");
const line = () => screen.queryByTestId("undo-bar");
const undoButton = () => screen.getByRole("button", { name: "Undo" });

async function wait(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

async function pressUndo() {
  await act(async () => {
    fireEvent.click(undoButton());
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
  undo.mockReset();
  render(
    <UndoProvider>
      <Offers />
    </UndoProvider>,
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("UndoProvider's line", () => {
  it("keeps a refused Undo's reason while the pointer is on it, then goes once it leaves", async () => {
    undo.mockRejectedValue(REFUSED);
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    fireEvent.pointerEnter(region());
    await pressUndo();
    expect(line()?.textContent).toContain("Couldn't undo: Your days or blocked dates changed since");
    await wait(UNDO_MS + 100);
    expect(line()).not.toBeNull();
    fireEvent.pointerLeave(region());
    await wait(UNDO_MS + 100);
    expect(line()).toBeNull();
  });

  it("lets a refused Undo go with focus left on its switched-off button", async () => {
    undo.mockRejectedValue(REFUSED);
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    undoButton().focus();
    await pressUndo();
    expect((undoButton() as HTMLButtonElement).disabled).toBe(true);
    // The window comes back, and focus with it, to the switched-off button.
    fireEvent.focus(undoButton());
    await wait(UNDO_MS + 100);
    expect(line()).toBeNull();
  });

  it("keeps a failed save's line while focus is on Undo, which can be pressed again", async () => {
    undo.mockRejectedValue(NOT_SAVED);
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    undoButton().focus();
    await pressUndo();
    expect((undoButton() as HTMLButtonElement).disabled).toBe(false);
    // The pointer passing over and leaving doesn't let go of focus's hold.
    fireEvent.pointerEnter(region());
    fireEvent.pointerLeave(region());
    await wait(UNDO_MS + 100);
    expect(line()?.textContent).toContain("Couldn't undo: Couldn't save your changes.");
  });

  it("forgets the pointer once its line goes, so a later refusal can go", async () => {
    undo.mockResolvedValueOnce({} as View).mockRejectedValueOnce(REFUSED);
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    fireEvent.pointerEnter(region());
    await pressUndo();
    expect(line()).toBeNull();
    // No pointer-leave came for the line that went. The next is undone from the keyboard, refused.
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    await pressUndo();
    expect(line()?.textContent).toContain("Couldn't undo:");
    await wait(UNDO_MS + 100);
    expect(line()).toBeNull();
  });

  it("keeps a newer line's hold when an older Undo finishes", async () => {
    let finish!: (v: View) => void;
    undo.mockReturnValueOnce(new Promise<View>((r) => (finish = r)));
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    fireEvent.click(undoButton());
    // While it runs, a new change offers its own line, and the pointer rests on it.
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    fireEvent.pointerEnter(region());
    await act(async () => finish({} as View));
    await wait(UNDO_MS + 100);
    expect(line()?.textContent).toContain("Marked Theo Marsh as done");
  });

  it("holds again for a pointer that rested on it, once it moves", async () => {
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    fireEvent.pointerEnter(region());
    // A new line starts free, with the pointer still there.
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    fireEvent.pointerMove(region());
    await wait(UNDO_MS + 100);
    expect(line()?.textContent).toContain("Marked Theo Marsh as done");
  });
});
