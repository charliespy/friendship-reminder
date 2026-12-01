import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Answer, Person, View } from "./api";

const addPerson = vi.fn<(p: unknown) => Promise<View>>();
const updatePerson = vi.fn<(p: unknown) => Promise<View>>();
const deletePeople = vi.fn<(ids: number[]) => Promise<View>>();
const markDone = vi.fn<(id: number) => Promise<Answer>>();
const undo = vi.fn<(token: number) => Promise<View>>();

vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: {
    addPerson: (p: unknown) => addPerson(p),
    updatePerson: (p: unknown) => updatePerson(p),
    deletePeople: (ids: number[]) => deletePeople(ids),
    markDone: (id: number) => markDone(id),
    undo: (token: number) => undo(token),
    listContacts: () => Promise.resolve({ status: "notAsked" }),
  },
}));

const { PeoplePane } = await import("./PeoplePane");

const TODAY = "2026-11-18";

function person(p: Partial<Person>): Person {
  return {
    suggestedEarlier: null,
    suggestedToday: false,
    earliestDone: "2026-01-01",
    anotherDay: "2026-01-01",
    id: 1,
    name: "Maya Chen",
    frequencyDays: 30,
    lastConnected: "2026-10-10",
    nextTarget: "2026-11-21",
    notificationDate: "2026-11-16",
    overdue: false,
    due: true,
    ...p,
  };
}

const MAYA = person({ id: 1, name: "Maya Chen" });
const THEO = person({
  id: 2,
  name: "Theo Marsh",
  frequencyDays: 90,
  lastConnected: "2026-09-29",
  nextTarget: "2027-01-02",
  notificationDate: "2026-12-28",
  due: false,
});
const LENA = person({
  id: 3,
  name: "Lena Fischer",
  frequencyDays: 365,
  lastConnected: "2026-03-02",
  nextTarget: "2027-03-06",
  notificationDate: "2027-03-01",
  due: false,
});

function view(people: Person[]): View {
  return {
    today: TODAY,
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

/** Presses a person's Done, and answers the question it asks: in touch today. */
async function doneToday(name: string) {
  await click(screen.getByRole("button", { name: `Mark ${name} as done` }));
  await click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Today/ }));
}

const button = (name: string) => screen.getByRole("button", { name });
const form = (name: string) => screen.queryByRole("form", { name });
const checkbox = (name: string) => screen.getByLabelText(`Select ${name}`) as HTMLInputElement;

/** Turns on select mode with the header's Select. */
async function startSelecting() {
  await click(button("Select"));
}

afterEach(cleanup);

beforeEach(() => {
  for (const f of [addPerson, updatePerson, deletePeople, markDone, undo]) {
    f.mockReset();
    f.mockResolvedValue(view([]));
  }
  // A Done answers with the token its Undo takes.
  markDone.mockResolvedValue({ ...view([]), undoToken: 3 });
});

describe("PeoplePane", () => {
  it("says when nobody has been added yet", () => {
    render(<PeoplePane view={view([])} />);
    expect(screen.getByText("Nobody yet")).toBeTruthy();
  });

  it("offers Contacts from the empty list, and Cancel goes back to the list, not to Add person", async () => {
    render(<PeoplePane view={view([])} />);
    fireEvent.click(screen.getByRole("button", { name: "Add from Contacts…" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Nobody yet")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Add person" })).toBeNull();
  });

  it("when sent here to add someone with Contacts open, focuses the picker's start, never Cancel", async () => {
    const { rerender } = render(<PeoplePane view={view([])} />);
    fireEvent.click(screen.getByRole("button", { name: "Add from Contacts…" }));
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    cancel.focus();
    rerender(<PeoplePane view={view([])} focusAdd={1} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Continue" }));
  });

  it("offers adding by name from the empty list", () => {
    render(<PeoplePane view={view([])} />);
    fireEvent.click(screen.getByRole("button", { name: "Add by name" }));
    expect(screen.getByRole("form", { name: "Add person" })).toBeTruthy();
  });

  it("disables Add person while the name is empty or only spaces", async () => {
    render(<PeoplePane view={view([MAYA])} />);
    await click(button("Add person"));
    const submit = within(form("Add person")!).getByRole("button", { name: "Add person" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "   " } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Maya Chen" } });
    expect(submit.disabled).toBe(false);
  });

  it("adds a person with a trimmed name and closes the form", async () => {
    render(<PeoplePane view={view([])} />);
    await click(button("Add by name"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  Maya Chen  " } });
    fireEvent.change(screen.getByLabelText("How often"), { target: { value: "90" } });
    fireEvent.change(screen.getByLabelText("Last in touch"), { target: { value: "2026-10-10" } });
    await click(within(form("Add person")!).getByRole("button", { name: "Add person" }));
    expect(addPerson).toHaveBeenCalledWith({ name: "Maya Chen", frequencyDays: 90, lastConnected: "2026-10-10" });
    expect(form("Add person")).toBeNull();
  });

  it("shows an error from the API in the form and keeps it open", async () => {
    addPerson.mockRejectedValue({ kind: "invalid", message: "That name is too long." });
    render(<PeoplePane view={view([])} />);
    await click(button("Add by name"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Maya Chen" } });
    await click(within(form("Add person")!).getByRole("button", { name: "Add person" }));
    expect(within(form("Add person")!).getByRole("alert").textContent).toBe("That name is too long.");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Maya Chen");
  });

  it("leaves out the last-in-touch date when saving an edit that didn't change it", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Theo Marsh"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Theo Marsh-Lee" } });
    await click(button("Save changes"));
    expect(updatePerson).toHaveBeenCalledWith({ id: 2, name: "Theo Marsh-Lee", frequencyDays: 90 });
    expect(form("Edit Theo Marsh")).toBeNull();
  });

  it("sends the last-in-touch date when the edit changed it", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Maya Chen"));
    fireEvent.change(screen.getByLabelText("Last in touch"), { target: { value: "2026-11-01" } });
    await click(button("Save changes"));
    expect(updatePerson).toHaveBeenCalledWith({
      id: 1,
      name: "Maya Chen",
      frequencyDays: 30,
      lastConnected: "2026-11-01",
    });
  });

  it("marks a person as done", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await doneToday("Theo Marsh");
    expect(markDone).toHaveBeenCalledWith(2);
  });

  it("after Done moves a person's row, focuses their Done button in its new place", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    button("Mark Maya Chen as done").focus();
    await doneToday("Maya Chen");
    // Done today: the list re-sorts and Maya moves to the end, which drops focus.
    const done = {
      ...MAYA,
      lastConnected: TODAY,
      due: false,
      nextTarget: "2026-12-19",
      notificationDate: "2026-12-14",
    };
    rerender(<PeoplePane view={view([THEO, LENA, done])} />);
    expect(document.activeElement).toBe(button("Mark Maya Chen as done"));
  });

  it("after Done on another day, focuses the Done button once the view shows that day", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    button("Mark Maya Chen as done").focus();
    await click(button("Mark Maya Chen as done"));
    const question = within(screen.getByRole("dialog"));
    await click(question.getByRole("button", { name: /^Another day/ }));
    fireEvent.change(question.getByLabelText("Another day"), { target: { value: "2026-11-14" } });
    await click(question.getByRole("button", { name: "Done" }));
    expect(markDone).toHaveBeenCalledWith(1);
    const done = {
      ...MAYA,
      lastConnected: "2026-11-14",
      due: false,
      nextTarget: "2026-12-19",
      notificationDate: "2026-12-14",
    };
    rerender(<PeoplePane view={view([THEO, LENA, done])} />);
    expect(document.activeElement).toBe(button("Mark Maya Chen as done"));
  });

  it("after Done, focuses the Done button when the new view arrives before the command returns", async () => {
    // The macOS app sends the new view first, while the command is still running.
    let finish!: (v: View) => void;
    markDone.mockReturnValue(new Promise<View>((resolve) => (finish = resolve)));
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    button("Mark Maya Chen as done").focus();
    await doneToday("Maya Chen");
    const after = view([THEO, LENA, { ...MAYA, lastConnected: TODAY, due: false }]);
    rerender(<PeoplePane view={after} />);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(document.activeElement).toBe(document.body);
    await act(async () => finish(after));
    expect(document.activeElement).toBe(button("Mark Maya Chen as done"));
  });

  it("after a failed Done, doesn't take focus on a later view", async () => {
    markDone.mockRejectedValue({ kind: "storage", message: "Couldn't save the data file." });
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    button("Mark Maya Chen as done").focus();
    await doneToday("Maya Chen");
    act(() => button("Mark Maya Chen as done").blur());
    rerender(<PeoplePane view={view([THEO, { ...MAYA, lastConnected: TODAY }])} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("after Done, a view from a new day uses up the focus target", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    button("Mark Maya Chen as done").focus();
    await doneToday("Maya Chen");
    act(() => button("Mark Maya Chen as done").blur());
    // Done was pressed just before midnight: Maya was in touch yesterday by the new view's today.
    rerender(<PeoplePane view={{ ...view([THEO, { ...MAYA, lastConnected: TODAY }]), today: "2026-11-19" }} />);
    expect(document.activeElement).toBe(button("Mark Maya Chen as done"));
    act(() => button("Mark Maya Chen as done").blur());
    rerender(<PeoplePane view={{ ...view([THEO, { ...MAYA, lastConnected: "2026-11-19" }]), today: "2026-11-19" }} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("after Done, waits for the new view before focusing the Done button", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    button("Mark Maya Chen as done").focus();
    await doneToday("Maya Chen");
    // Focus is lost, then the old view comes again (a refresh that crossed the Done): wait.
    act(() => button("Mark Maya Chen as done").blur());
    rerender(<PeoplePane view={view([MAYA, THEO])} />);
    expect(document.activeElement).toBe(document.body);
    rerender(<PeoplePane view={view([THEO, { ...MAYA, lastConnected: TODAY }])} />);
    expect(document.activeElement).toBe(button("Mark Maya Chen as done"));
  });

  it("after Done on someone already in touch today, waits for a newer view", async () => {
    const today = { ...MAYA, lastConnected: TODAY };
    const shown = view([today, THEO]);
    const { rerender } = render(<PeoplePane view={shown} />);
    button("Mark Maya Chen as done").focus();
    await doneToday("Maya Chen");
    act(() => button("Mark Maya Chen as done").blur());
    // The same view again: not the new one yet.
    rerender(<PeoplePane view={shown} />);
    expect(document.activeElement).toBe(document.body);
    rerender(<PeoplePane view={view([THEO, today])} />);
    expect(document.activeElement).toBe(button("Mark Maya Chen as done"));
  });

  it("leaves focus alone after Done if the user moved it", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    await doneToday("Maya Chen");
    const edit = button("Edit Theo Marsh");
    edit.focus();
    rerender(<PeoplePane view={view([THEO, { ...MAYA, lastConnected: TODAY }])} />);
    expect(document.activeElement).toBe(edit);
  });

  it("shows a Done error in that person's row", async () => {
    markDone.mockRejectedValue({ kind: "storage", message: "Couldn't save the data file." });
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await doneToday("Theo Marsh");
    const [maya, theo] = screen.getAllByTestId("person-row") as [HTMLElement, HTMLElement];
    expect(within(theo).getByRole("alert").textContent).toBe("Couldn't save the data file.");
    expect(within(maya).queryByRole("alert")).toBeNull();
  });

  it("shows checkboxes only in select mode, where Done and Edit step aside", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    expect(screen.queryByLabelText("Select Maya Chen")).toBeNull();
    expect(screen.queryByRole("region", { name: "Selected people" })).toBeNull();
    await startSelecting();
    expect(checkbox("Maya Chen").checked).toBe(false);
    expect(screen.queryByRole("button", { name: "Mark Maya Chen as done" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Maya Chen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add person" })).toBeNull();
    expect(screen.getByText("None selected")).toBeTruthy();
    // The whole row is the checkbox's label.
    fireEvent.click(within(screen.getAllByTestId("person-row")[1]!).getByText("Theo Marsh"));
    expect(checkbox("Theo Marsh").checked).toBe(true);
    expect(screen.getAllByTestId("person-row")[1]!.className).toContain("is-selected");
    // Done leaves select mode, and focus goes back to Select.
    const done = button("Done");
    done.focus();
    await click(done);
    expect(screen.queryByLabelText("Select Maya Chen")).toBeNull();
    expect(document.activeElement).toBe(button("Select"));
    expect(button("Mark Maya Chen as done")).toBeTruthy();
  });

  it("selects everyone with Select all, ⌘A, and leaves select mode with Escape", async () => {
    render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    await click(button("Select all"));
    expect(screen.getByText("3 selected")).toBeTruthy();
    await click(button("Deselect all"));
    expect(screen.getByText("None selected")).toBeTruthy();
    checkbox("Maya Chen").focus();
    fireEvent.keyDown(checkbox("Maya Chen"), { key: "a", metaKey: true });
    expect(screen.getByText("3 selected")).toBeTruthy();
    fireEvent.keyDown(checkbox("Maya Chen"), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Selected people" })).toBeNull();
    expect(document.activeElement).toBe(button("Select"));
  });

  it("backs out of a delete with Cancel", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    expect(screen.getByText("Delete 1 person?")).toBeTruthy();
    expect(screen.getByText(/This can't be undone/)).toBeTruthy();
    await click(button("Cancel"));
    expect(screen.queryByText("Delete 1 person?")).toBeNull();
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(deletePeople).not.toHaveBeenCalled();
  });

  it("moves focus to the delete question's Cancel in Select mode, and back to Delete selected… after Cancel", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    const ask = button("Delete selected…");
    ask.focus();
    await click(ask);
    expect(document.activeElement).toBe(button("Cancel"));
    await click(button("Cancel"));
    expect(screen.queryByText("Delete 1 person?")).toBeNull();
    expect(document.activeElement).toBe(button("Delete selected…"));
  });

  it("sends focus back to Delete selected… when Cmd+A closes the delete question", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    const ask = button("Delete selected…");
    ask.focus();
    await click(ask);
    const cancel = button("Cancel");
    expect(document.activeElement).toBe(cancel);
    await act(async () => {
      fireEvent.keyDown(cancel, { key: "a", metaKey: true });
    });
    expect(screen.queryByText(/^Delete \d+ (person|people)\?$/)).toBeNull();
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(document.activeElement).toBe(button("Delete selected…"));
  });

  it("deletes the selected people after a confirmation", async () => {
    render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    expect((button("Delete selected…") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(checkbox("Maya Chen"));
    fireEvent.click(checkbox("Lena Fischer"));
    expect(screen.getByText("2 selected")).toBeTruthy();
    await click(button("Delete selected…"));
    expect(screen.getByText("Delete 2 people?")).toBeTruthy();
    await click(button("Delete"));
    expect(deletePeople).toHaveBeenCalledWith([1, 3]);
    expect(screen.getByText("None selected")).toBeTruthy();
  });

  it("shows a delete error in the selection bar", async () => {
    deletePeople.mockRejectedValue({ kind: "storage", message: "Couldn't save the data file." });
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    await click(button("Delete"));
    const bar = screen.getByRole("region", { name: "Selected people" });
    expect(within(bar).getByRole("alert").textContent).toBe("Couldn't save the data file.");
    expect(within(bar).getByText("1 selected")).toBeTruthy();
  });

  it("stops counting a selected person who is gone", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    fireEvent.click(checkbox("Theo Marsh"));
    expect(screen.getByText("2 selected")).toBeTruthy();
    // Maya is deleted from another window.
    rerender(<PeoplePane view={view([THEO])} />);
    expect(screen.getByText("1 selected")).toBeTruthy();
    rerender(<PeoplePane view={view([])} />);
    expect(screen.queryByRole("region", { name: "Selected people" })).toBeNull();
  });

  it("offers Select only outside the forms", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Maya Chen"));
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    // Nor Add person, while an edit is open.
    expect(screen.queryByRole("button", { name: "Add person" })).toBeNull();
  });

  it("after a delete, focuses the checkbox of the person now in the first deleted one's place", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    fireEvent.click(checkbox("Theo Marsh"));
    await click(button("Delete selected…"));
    button("Delete").focus();
    await click(button("Delete"));
    // The confirmation is gone, and the new view hasn't arrived yet.
    expect(document.activeElement).toBe(document.body);
    rerender(<PeoplePane view={view([LENA])} />);
    expect(document.activeElement).toBe(checkbox("Lena Fischer"));
  });

  it("after deleting the last people in the list, focuses the one before them", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    fireEvent.click(checkbox("Lena Fischer"));
    await click(button("Delete selected…"));
    button("Delete").focus();
    await click(button("Delete"));
    rerender(<PeoplePane view={view([MAYA, THEO])} />);
    expect(document.activeElement).toBe(checkbox("Theo Marsh"));
  });

  it("after deleting everyone, focuses the first way to add someone", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    button("Delete").focus();
    await click(button("Delete"));
    rerender(<PeoplePane view={view([])} />);
    expect(document.activeElement).toBe(button("Add from Contacts…"));
  });

  it("after a delete, focuses the person in the deleted one's place when the new view came first", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    fireEvent.click(checkbox("Theo Marsh"));
    await click(button("Delete selected…"));
    button("Delete").focus();
    let finish!: (v: View) => void;
    deletePeople.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await click(button("Delete"));
    // The new view, without Theo, arrives before the command returns.
    rerender(<PeoplePane view={view([MAYA, LENA])} />);
    await act(async () => finish(view([MAYA, LENA])));
    expect(document.activeElement).toBe(checkbox("Lena Fischer"));
  });

  it("after Cancel while a delete runs, focuses the person in the deleted one's place, not the disabled Delete selected…", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    fireEvent.click(checkbox("Theo Marsh"));
    await click(button("Delete selected…"));
    let finish!: (v: View) => void;
    deletePeople.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await click(button("Delete"));
    const cancel = button("Cancel");
    cancel.focus();
    await click(cancel);
    rerender(<PeoplePane view={view([MAYA, LENA])} />);
    await act(async () => finish(view([MAYA, LENA])));
    expect(document.activeElement).toBe(checkbox("Lena Fischer"));
  });

  it("after a delete, focuses the person who took the deleted one's place even if the list was reordered", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    button("Delete").focus();
    await click(button("Delete"));
    rerender(<PeoplePane view={view([LENA, THEO])} />);
    expect(document.activeElement).toBe(checkbox("Theo Marsh"));
  });

  it("leaves focus alone after a delete if the user moved it", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    button("Delete").focus();
    await click(button("Delete"));
    const theo = checkbox("Theo Marsh");
    theo.focus();
    rerender(<PeoplePane view={view([THEO])} />);
    expect(document.activeElement).toBe(theo);
  });

  it("edits a person in place of their row, under their name", async () => {
    render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await click(button("Edit Theo Marsh"));
    const rows = screen.getAllByTestId("person-row");
    expect(rows).toHaveLength(3);
    // Theo's row, the second, holds the form.
    expect(within(rows[1]!).getByRole("form", { name: "Edit Theo Marsh" })).toBeTruthy();
    expect(within(rows[1]!).getByRole("heading", { name: "Theo Marsh" })).toBeTruthy();
  });

  it("keeps a due person's tag beside their name in the opened row, out of the heading", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Maya Chen"));
    const form = screen.getByRole("form", { name: "Edit Maya Chen" });
    expect(within(form).getByRole("heading", { name: "Maya Chen" })).toBeTruthy();
    expect(within(form).getByText("Due")).toBeTruthy();
  });

  it("deletes the person being edited from the form, after asking", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await click(button("Edit Theo Marsh"));
    await click(button("Delete…"));
    expect(screen.getByText("Delete Theo Marsh?")).toBeTruthy();
    await click(button("Cancel"));
    expect(deletePeople).not.toHaveBeenCalled();
    await click(button("Delete…"));
    button("Delete").focus();
    await click(button("Delete"));
    expect(deletePeople).toHaveBeenCalledWith([2]);
    expect(form("Edit Theo Marsh")).toBeNull();
    // Focus goes to the Edit button of the person in Theo's place.
    rerender(<PeoplePane view={view([MAYA, LENA])} />);
    expect(document.activeElement).toBe(button("Edit Lena Fischer"));
  });

  it("moves focus to the delete question's Cancel in the edit form, and back to Delete… after Cancel", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Theo Marsh"));
    const ask = button("Delete…");
    ask.focus();
    await click(ask);
    const question = screen.getByRole("group", { name: "Delete Theo Marsh" });
    expect(document.activeElement).toBe(within(question).getByRole("button", { name: "Cancel" }));
    await click(document.activeElement as HTMLElement);
    expect(screen.queryByRole("group", { name: "Delete Theo Marsh" })).toBeNull();
    expect(document.activeElement).toBe(button("Delete…"));
  });

  it("shows an error under the field it is about", async () => {
    updatePerson.mockRejectedValue({
      kind: "invalid",
      message: "Pick a date between 1900 and today.",
      field: "lastConnected",
    });
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Theo Marsh"));
    fireEvent.change(screen.getByLabelText("Last in touch"), { target: { value: "1850-01-01" } });
    await click(button("Save changes"));
    const alert = within(form("Edit Theo Marsh")!).getByRole("alert");
    expect(alert.textContent).toBe("Pick a date between 1900 and today.");
    const date = screen.getByLabelText("Last in touch");
    expect(alert.closest(".field-wrap")).toBe(date.closest(".field-wrap"));
    expect(date.getAttribute("aria-invalid")).toBe("true");
    expect(date.getAttribute("aria-describedby")).toBe(alert.id);
    expect(screen.getByLabelText("Name").hasAttribute("aria-invalid")).toBe(false);
  });

  it("says when to reach out on one line: the frequency, then the missed day and the next", () => {
    const missed = person({ id: 4, name: "Ana Torres", overdue: true, suggestedEarlier: "2026-11-14" });
    const missedNoDay = person({ id: 5, name: "Jonah Okafor", overdue: true });
    render(<PeoplePane view={view([missed, missedNoDay, MAYA, THEO])} />);
    const [ana, jonah, maya, theo] = screen.getAllByTestId("person-row") as HTMLElement[];
    const meta = (row: HTMLElement) => row.querySelector(".person-meta")!;
    // After the frequency, each part reads on from the "·".
    expect(meta(ana!).textContent).toBe("Monthly · missed Sat, Nov 14 · next Sat, Nov 21");
    expect(meta(ana!).getAttribute("title")).toBe("Monthly · missed Sat, Nov 14 · next Sat, Nov 21");
    // Only the missed day is orange.
    expect(meta(ana!).querySelector(".missed")!.textContent).toBe("missed Sat, Nov 14");
    expect(within(ana!).getByText("Missed", { selector: ".tag" })).toBeTruthy();
    expect(meta(jonah!).textContent).toBe("Monthly · missed · next Sat, Nov 21");
    expect(meta(maya!).textContent).toBe("Monthly · aim for Sat, Nov 21");
    expect(within(maya!).getByText("Due", { selector: ".tag" })).toBeTruthy();
    expect(meta(theo!).textContent).toBe("Quarterly · in 6 weeks · Mon, Dec 28");
    expect(theo!.querySelector(".tag")).toBeNull();
  });

  it("searches a long list by name, ignoring accents, and Escape clears the search", () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: 10 + i, name: `Friend ${i + 1}`, due: false }));
    const { rerender } = render(<PeoplePane view={view([MAYA, ...many.slice(0, 11)])} />);
    expect(screen.queryByRole("searchbox", { name: "Search people" })).toBeNull();
    rerender(<PeoplePane view={view([person({ id: 2, name: "Zoë Ångström" }), ...many])} />);
    const search = screen.getByRole("searchbox", { name: "Search people" });
    fireEvent.change(search, { target: { value: "zoe ang" } });
    expect(screen.getAllByTestId("person-row")).toHaveLength(1);
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(screen.queryAllByTestId("person-row")).toHaveLength(0);
    expect(screen.getByText("Nobody called “nobody”.")).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.getAllByTestId("person-row")).toHaveLength(13);
  });

  it("after a delete from the edit form, focuses the next person even when the new view comes first", async () => {
    // The Mac sends the new view before the command returns.
    let finish!: (v: View) => void;
    deletePeople.mockReturnValue(new Promise<View>((resolve) => (finish = resolve)));
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO, LENA])} />);
    await click(button("Edit Theo Marsh"));
    await click(button("Delete…"));
    button("Delete").focus();
    await click(button("Delete"));
    rerender(<PeoplePane view={view([MAYA, LENA])} />);
    await act(async () => finish(view([MAYA, LENA])));
    expect(document.activeElement).toBe(button("Edit Lena Fischer"));
  });

  it("closes the edit form, and brings back the header's buttons, when its person is deleted elsewhere", async () => {
    const { rerender } = render(<PeoplePane view={view([MAYA, THEO])} />);
    await click(button("Edit Maya Chen"));
    expect(screen.queryByRole("button", { name: "Add person" })).toBeNull();
    // Deleted on another device, and synced down.
    rerender(<PeoplePane view={view([THEO])} />);
    expect(form("Save changes")).toBeNull();
    expect(button("Add person")).toBeTruthy();
    expect(button("Select")).toBeTruthy();
  });

  it("keeps the person being edited, and what was typed, while searching for someone else", async () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: 10 + i, name: `Friend ${i + 1}`, due: false }));
    render(<PeoplePane view={view([MAYA, ...many])} />);
    await click(button("Edit Maya Chen"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Maya Chen-Ross" } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search people" }), { target: { value: "Friend 3" } });
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Maya Chen-Ross");
  });

  it("lets go of the Undo line when the window goes away, so it doesn't stay up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await doneToday("Maya Chen");
    fireEvent.pointerEnter(screen.getByTestId("undo-bar").parentElement!);
    fireEvent.blur(window);
    await act(async () => {
      vi.advanceTimersByTime(8100);
    });
    expect(screen.queryByTestId("undo-bar")).toBeNull();
    vi.useRealTimers();
  });

  it("deletes only the chosen people the search shows", async () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: 10 + i, name: `Friend ${i + 1}`, due: false }));
    render(<PeoplePane view={view([MAYA, ...many])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search people" }), { target: { value: "Friend 12" } });
    await click(button("Select all"));
    expect(screen.getByText("1 selected")).toBeTruthy();
    await click(button("Delete selected…"));
    await click(button("Delete"));
    expect(deletePeople).toHaveBeenCalledWith([21]);
  });

  it("sends focus to Select all after Cancel when the search hides everyone ticked", async () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: 10 + i, name: `Friend ${i + 1}`, due: false }));
    render(<PeoplePane view={view([MAYA, ...many])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search people" }), { target: { value: "Friend 12" } });
    await click(button("Cancel"));
    expect((button("Delete selected…") as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(button("Select all"));
  });

  it("sends focus to Done after Cancel when the search matches nobody", async () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: 10 + i, name: `Friend ${i + 1}`, due: false }));
    render(<PeoplePane view={view([MAYA, ...many])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    await click(button("Delete selected…"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search people" }), { target: { value: "Nobody here" } });
    await click(button("Cancel"));
    expect((button("Select all") as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(button("Done"));
  });

  it("keeps ticks on people the search hides", async () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: 10 + i, name: `Friend ${i + 1}`, due: false }));
    render(<PeoplePane view={view([MAYA, ...many])} />);
    await startSelecting();
    fireEvent.click(checkbox("Maya Chen"));
    const search = screen.getByRole("searchbox", { name: "Search people" });
    fireEvent.change(search, { target: { value: "Friend 3" } });
    fireEvent.click(checkbox("Friend 3"));
    fireEvent.change(search, { target: { value: "" } });
    expect(checkbox("Maya Chen").checked).toBe(true);
    expect(checkbox("Friend 3").checked).toBe(true);
  });

  it("offers no Undo after a Done that changed nothing", async () => {
    markDone.mockResolvedValue(view([MAYA, THEO]));
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await doneToday("Maya Chen");
    expect(screen.queryByTestId("undo-bar")).toBeNull();
  });

  it("offers Undo after Done, which has the core put the person back as they were", async () => {
    render(<PeoplePane view={view([MAYA, THEO])} />);
    await doneToday("Maya Chen");
    const status = screen.getByTestId("undo-bar");
    expect(status.textContent).toContain("Marked Maya Chen as done");
    await click(within(status).getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledWith(3);
    expect(screen.queryByTestId("undo-bar")).toBeNull();
  });
});
