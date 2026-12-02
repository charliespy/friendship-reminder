import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Person, View } from "./api";

const markDone = vi.fn<(id: number) => Promise<View>>();
const openPreferences = vi.fn<(show?: string) => Promise<void>>();
const fitDropdown = vi.fn<(height: number) => Promise<void>>();
const quit = vi.fn<() => Promise<void>>();
const hideDropdown = vi.fn<() => Promise<void>>();
const getView = vi.fn<() => Promise<View>>();
const onViewChanged = vi.fn<(f: (v: View) => void) => Promise<() => void>>();

vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: {
    markDone: (id: number) => markDone(id),
    openPreferences: (show?: string) => (show ? openPreferences(show) : openPreferences()),
    fitDropdown: (height: number) => fitDropdown(height),
    quit: () => quit(),
    hideDropdown: () => hideDropdown(),
    getView: () => getView(),
    onViewChanged: (f: (v: View) => void) => onViewChanged(f),
  },
}));

const { Dropdown, DropdownContent } = await import("./Dropdown");

function person(p: Partial<Person>): Person {
  return {
    suggestedEarlier: null,
    suggestedToday: false,
    firstAnotherDay: "2026-01-02",
    anotherDay: "2026-01-01",
    id: 1,
    name: "Ada",
    frequencyDays: 30,
    lastConnected: "2026-10-01",
    nextTarget: "2026-11-21",
    notificationDate: "2026-11-16",
    overdue: false,
    due: true,
    ...p,
  };
}

function view(people: Person[]): View {
  return {
    today: "2026-11-18",
    people,
    blocked: [],
    settings: {
      dayToggle: "weekendsOnly",
      customDays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      notifications: true,
    },
    unreadableFile: null,
    guideLeft: [],
    notificationsDeclined: false,
    checkUpdates: true,
  };
}

/** Clicks and lets the command's promise settle. */
async function click(el: HTMLElement) {
  await act(async () => {
    fireEvent.click(el);
  });
}

const button = (name: string) => screen.getByRole("button", { name });

afterEach(cleanup);

beforeEach(() => {
  for (const f of [markDone, openPreferences, quit, hideDropdown, getView, onViewChanged, fitDropdown]) f.mockReset();
  fitDropdown.mockResolvedValue();
  markDone.mockResolvedValue(view([]));
  openPreferences.mockResolvedValue();
  quit.mockResolvedValue();
  hideDropdown.mockResolvedValue();
  onViewChanged.mockResolvedValue(() => {});
});

describe("DropdownContent", () => {
  it("lists who's due with a Done button, and who's coming up", () => {
    render(
      <DropdownContent
        view={view([
          person({ id: 1, name: "Ada" }),
          person({ id: 2, name: "Bo", overdue: true, suggestedEarlier: "2026-11-14" }),
          person({ id: 4, name: "Di", overdue: true }),
          person({ id: 3, name: "Cy", due: false, notificationDate: "2026-12-14", nextTarget: "2026-12-19" }),
        ])}
      />,
    );
    expect(screen.getAllByTestId("due-person")).toHaveLength(3);
    expect(screen.getByText("Aim for Sat, Nov 21")).toBeTruthy();
    // A missed row names the day that went by (Done's "On the day suggested"), then the next.
    const lines = [...document.querySelectorAll("[data-testid=due-person] .person-meta")].map((el) => el.textContent);
    expect(lines).toContain("Missed Sat, Nov 14 · next Sat, Nov 21");
    expect(lines).toContain("Missed · next Sat, Nov 21");
    expect(screen.getByRole("button", { name: "Mark Ada as done" })).toBeTruthy();
    expect(screen.getAllByTestId("upcoming-person")).toHaveLength(1);
    expect(screen.getByText("In 4 weeks · Mon, Dec 14")).toBeTruthy();
    // Five upcoming people or fewer: nothing more to see.
    expect(screen.queryByRole("button", { name: /^All \d+ people/ })).toBeNull();
  });

  it("says a missed row's days without weekdays on iPhone, and aims for today when that's the next day", async () => {
    const bo = person({ name: "Bo", overdue: true, suggestedEarlier: "2026-11-14" });
    const read = (p: Person, today: string) => {
      const { container } = render(<DropdownContent view={{ ...view([p]), today }} />);
      const text = container.querySelector(".person-meta")!.textContent;
      cleanup();
      return text;
    };
    const line = (p: Person, today: string) => {
      const long = read(p, today);
      // The iPhone app's page.
      document.documentElement.classList.add("phone-app");
      const short = read(p, today);
      document.documentElement.classList.remove("phone-app");
      return { long, short };
    };
    expect(line(bo, "2026-11-18")).toEqual({
      long: "Missed Sat, Nov 14 · next Sat, Nov 21",
      short: "Missed Nov 14 · next Nov 21",
    });
    expect(line({ ...bo, nextTarget: "2026-11-21" }, "2026-11-21").long).toBe("Missed Sat, Nov 14 · aim for today");
    expect(line(person({}), "2026-11-21").long).toBe("Aim for today");
  });

  it("offers the whole list when Coming up can't show everyone", async () => {
    const later = Array.from({ length: 7 }, (_, i) =>
      person({ id: 10 + i, name: `P${i}`, due: false, notificationDate: "2026-12-14", nextTarget: "2026-12-19" }),
    );
    render(<DropdownContent view={view([person({ id: 1, name: "Ada" }), ...later])} />);
    expect(screen.getAllByTestId("upcoming-person")).toHaveLength(5);
    await click(button("All 8 people…"));
    expect(openPreferences).toHaveBeenCalledWith("people");
  });

  it("says when everyone is caught up", () => {
    render(<DropdownContent view={view([person({ due: false, notificationDate: "2026-12-14" })])} />);
    expect(screen.getByText("You're all caught up.")).toBeTruthy();
  });

  it("takes a new user to Settings to add people", async () => {
    render(<DropdownContent view={view([])} />);
    expect(screen.getByText("Nobody here yet")).toBeTruthy();
    await click(button("Add people…"));
    expect(openPreferences).toHaveBeenCalledWith("addPerson");
  });

  it("says where an unreadable file went", () => {
    render(<DropdownContent view={{ ...view([]), unreadableFile: "/x/friends.json.unreadable-1" }} />);
    expect(screen.getByRole("alert").textContent).toContain("friends.json.unreadable-1");
  });

  it("opens Settings and quits from the footer", async () => {
    render(<DropdownContent view={view([])} />);
    await click(button("Settings…"));
    expect(openPreferences).toHaveBeenCalledTimes(1);
    expect(quit).not.toHaveBeenCalled();
    await click(button("Quit Friendship Reminder"));
    expect(quit).toHaveBeenCalledTimes(1);
  });
});

describe("DropdownContent focus after Done", () => {
  const ADA = person({ id: 1, name: "Ada" });
  const BO = person({ id: 2, name: "Bo" });
  const CY = person({ id: 3, name: "Cy" });
  /** The person after a Done today: next aim Sat, Dec 19, reminded the Monday before. */
  const notDue = (p: Person) => ({
    ...p,
    due: false,
    lastConnected: "2026-11-18",
    nextTarget: "2026-12-19",
    notificationDate: "2026-12-14",
  });

  /** Focuses a person's Done button and presses it, as a keyboard user would. */
  async function pressDone(name: string) {
    const done = button(`Mark ${name} as done`);
    done.focus();
    await click(done);
    // The question opens: in touch today.
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Today/ }));
  }

  it("moves focus to the Done button of the person who took the row's place", async () => {
    const { rerender } = render(<DropdownContent view={view([ADA, BO, CY])} />);
    await pressDone("Ada");
    expect(markDone).toHaveBeenCalledWith(1);
    rerender(<DropdownContent view={view([BO, CY, notDue(ADA)])} />);
    expect(document.activeElement).toBe(button("Mark Bo as done"));
  });

  it("moves focus to the Done button before it when the last row was done", async () => {
    const { rerender } = render(<DropdownContent view={view([ADA, BO, CY])} />);
    await pressDone("Cy");
    rerender(<DropdownContent view={view([ADA, BO, notDue(CY)])} />);
    expect(document.activeElement).toBe(button("Mark Bo as done"));
  });

  it("moves focus when the new view arrives before Done has finished", async () => {
    // The app sends the new view to every window before the command returns.
    let finish!: (v: View) => void;
    markDone.mockReturnValue(new Promise((r) => (finish = r)));
    const { rerender } = render(<DropdownContent view={view([ADA, BO])} />);
    await pressDone("Ada");
    expect((button("Mark Ada as done") as HTMLButtonElement).disabled).toBe(true);
    const after = view([BO, notDue(ADA)]);
    rerender(<DropdownContent view={after} />);
    expect(document.activeElement).toBe(button("Mark Bo as done"));
    await act(async () => finish(after));
    expect(document.activeElement).toBe(button("Mark Bo as done"));
  });

  it("waits for a view without the person before moving focus", async () => {
    const { rerender } = render(<DropdownContent view={view([ADA, BO])} />);
    await pressDone("Ada");
    // A view from before the Done arrives first: Ada is still due, so nothing moves yet.
    rerender(<DropdownContent view={view([ADA, BO])} />);
    expect(document.activeElement).toBe(button("Mark Ada as done"));
    rerender(<DropdownContent view={view([BO, notDue(ADA)])} />);
    expect(document.activeElement).toBe(button("Mark Bo as done"));
  });

  it("moves focus to the caught-up message when nobody is left", async () => {
    const { rerender } = render(<DropdownContent view={view([ADA])} />);
    await pressDone("Ada");
    rerender(<DropdownContent view={view([notDue(ADA)])} />);
    expect(document.activeElement).toBe(screen.getByText("You're all caught up."));
  });

  it("leaves focus where the user moved it", async () => {
    const { rerender } = render(<DropdownContent view={view([ADA, BO])} />);
    await pressDone("Ada");
    button("Settings…").focus();
    rerender(<DropdownContent view={view([BO, notDue(ADA)])} />);
    expect(document.activeElement).toBe(button("Settings…"));
  });

  it("leaves focus alone when Done fails, and shows the error in the row", async () => {
    markDone.mockRejectedValue({ kind: "invalid", message: "That person is gone." });
    const { rerender } = render(<DropdownContent view={view([ADA, BO])} />);
    await pressDone("Ada");
    expect(screen.getByRole("alert").textContent).toBe("That person is gone.");
    // Ada leaves the list some other way later (deleted in Preferences), and focus goes with her row.
    // That isn't the failed Done's move, so focus isn't sent to Bo.
    rerender(<DropdownContent view={view([BO])} />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Dropdown", () => {
  it("shows Loading… until the view arrives, then today's date and the people", async () => {
    let resolve!: (v: View) => void;
    getView.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<Dropdown />);
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => resolve(view([person({ id: 1, name: "Ada" })])));
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.getByText("Wed, Nov 18")).toBeTruthy();
    expect(screen.getByTestId("due-person").textContent).toContain("Ada");
  });

  it("shows why the view couldn't be loaded", async () => {
    getView.mockRejectedValue({ kind: "storage", message: "Couldn't read your saved list." });
    render(<Dropdown />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read your saved list.");
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("hides the dropdown on Escape, and only on Escape", async () => {
    getView.mockResolvedValue(view([]));
    const { unmount } = render(<Dropdown />);
    await act(async () => {});
    fireEvent.keyDown(window, { key: "Enter" });
    expect(hideDropdown).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(hideDropdown).toHaveBeenCalledTimes(1);
    // The listener goes away with the dropdown.
    unmount();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(hideDropdown).toHaveBeenCalledTimes(1);
  });

  it("moves between the buttons with the arrow keys, Home and End, from wherever focus is", async () => {
    getView.mockResolvedValue(view([person({ id: 1, name: "Ada" }), person({ id: 2, name: "Bo" })]));
    render(<Dropdown />);
    await act(async () => {});
    const key = (k: string) => fireEvent.keyDown(document.activeElement ?? window, { key: k });
    // Nothing focused yet: Down starts at the first button, Up at the last.
    key("ArrowDown");
    expect(document.activeElement).toBe(button("Mark Ada as done"));
    key("ArrowDown");
    expect(document.activeElement).toBe(button("Mark Bo as done"));
    key("ArrowDown");
    expect(document.activeElement).toBe(button("Settings…"));
    key("ArrowDown");
    expect(document.activeElement).toBe(button("Quit Friendship Reminder"));
    // The last stays the last.
    key("ArrowDown");
    expect(document.activeElement).toBe(button("Quit Friendship Reminder"));
    key("ArrowUp");
    expect(document.activeElement).toBe(button("Settings…"));
    key("Home");
    expect(document.activeElement).toBe(button("Mark Ada as done"));
    key("End");
    expect(document.activeElement).toBe(button("Quit Friendship Reminder"));
  });

  it("opens Settings on Command-comma and quits on Command-Q", async () => {
    getView.mockResolvedValue(view([]));
    render(<Dropdown />);
    await act(async () => {});
    fireEvent.keyDown(window, { key: ",", metaKey: true });
    expect(openPreferences).toHaveBeenCalledTimes(1);
    expect(quit).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "q", metaKey: true });
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it("makes room for Done's question while it's open, and fits the list again after", async () => {
    getView.mockResolvedValue(view([person({})]));
    render(<Dropdown />);
    await act(async () => {});
    expect(fitDropdown).toHaveBeenLastCalledWith(0);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark Ada as done" }));
    });
    // The page's change watcher reports after the change.
    await act(async () => {});
    // jsdom lays nothing out: the question's own height, and the room round it.
    expect(fitDropdown).toHaveBeenLastCalledWith(24);
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    });
    await act(async () => {});
    expect(fitDropdown).toHaveBeenLastCalledWith(0);
  });

  it("sends the window the height the list needs (the shell keeps it within its limits)", async () => {
    getView.mockResolvedValue(view([]));
    render(<Dropdown />);
    await act(async () => {});
    // jsdom lays nothing out.
    expect(fitDropdown).toHaveBeenLastCalledWith(0);
  });
});
