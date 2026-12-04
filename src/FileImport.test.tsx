import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Answer, FileNames, FileRead, IsoDate } from "./api";

type Added = { name: string; frequencyDays: number; lastConnected?: IsoDate }[];
type ReadArgs = { fileName: string; data: string; dayFirst: boolean; names?: FileNames };

const readFile = vi.fn<(a: ReadArgs) => Promise<FileRead>>();
const addPeople = vi.fn<(people: Added, lastConnected: IsoDate) => Promise<Answer>>();

vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: {
    readFile: (a: ReadArgs) => readFile(a),
    addPeople: (people: Added, lastConnected: IsoDate) => addPeople(people, lastConnected),
  },
}));

const { FileImport } = await import("./FileImport");

const TODAY = "2026-11-18";

const READ: FileRead = {
  names: { column: 0 },
  nameChoices: [],
  frequencyColumn: "How often",
  lastColumn: "Last contacted",
  people: [
    { name: "Ana Torres", frequencyDays: 90, lastConnected: "2026-10-01", added: false },
    { name: "Ben Okoro", frequencyDays: 30, added: false },
    { name: "Maya Chen", frequencyDays: 30, added: true },
  ],
  repeated: 2,
};

const onClose = vi.fn();
const onAdded = vi.fn();
const onPickAnother = vi.fn();

function renderImport(text = "Name\nAna Torres\n") {
  const file = new File([text], "friends.csv", { type: "text/csv" });
  return render(
    <FileImport file={file} today={TODAY} listed={0} onClose={onClose} onAdded={onAdded} onPickAnother={onPickAnother} />,
  );
}

beforeEach(() => {
  readFile.mockResolvedValue(READ);
  addPeople.mockResolvedValue({ people: [{}, {}] } as Answer);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FileImport", () => {
  it("sends the file's bytes to the core, and lists who's in it", async () => {
    renderImport("Name\nAna Torres\n");
    expect(screen.getByText("Reading “friends.csv”…")).toBeTruthy();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    const args = readFile.mock.calls[0]?.[0];
    expect(args?.fileName).toBe("friends.csv");
    expect(atob(args?.data ?? "")).toBe("Name\nAna Torres\n");
    expect(typeof args?.dayFirst).toBe("boolean");
    expect(args?.names).toBeUndefined();

    expect((screen.getByRole("checkbox", { name: "Ana Torres" }) as HTMLInputElement).checked).toBe(true);
    const maya = screen.getByRole("checkbox", { name: "Maya Chen, already added" }) as HTMLInputElement;
    expect(maya.disabled).toBe(true);
    expect((screen.getByLabelText("How often for Ana Torres") as HTMLSelectElement).value).toBe("90");
    expect(screen.getByText("Last in touch Thu, Oct 1")).toBeTruthy();
    expect(screen.getByText(/2 repeated names left out\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add 2 people" })).toBeTruthy();
  });

  it("adds those ticked, with how often and their own last time in touch", async () => {
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.change(screen.getByLabelText("How often for Ben Okoro"), { target: { value: "365" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 2 people" }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(2));
    expect(addPeople).toHaveBeenCalledWith(
      [
        { name: "Ana Torres", frequencyDays: 90, lastConnected: "2026-10-01" },
        { name: "Ben Okoro", frequencyDays: 365 },
      ],
      TODAY,
    );
  });

  it("ticks and unticks everyone", async () => {
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.click(screen.getByRole("button", { name: "Untick all" }));
    expect((screen.getByRole("button", { name: "Add people" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Tick all" }));
    expect(screen.getByRole("button", { name: "Add 2 people" })).toBeTruthy();
  });

  it("reads the names from the column picked", async () => {
    readFile.mockResolvedValue({
      ...READ,
      nameChoices: [
        { label: "Name", names: { column: 0 } },
        { label: "Nickname", names: { column: 3 } },
      ],
    });
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.change(screen.getByLabelText("Names from"), { target: { value: "1" } });
    await waitFor(() => expect(readFile).toHaveBeenCalledTimes(2));
    expect(readFile.mock.calls[1]?.[0].names).toEqual({ column: 3 });
  });

  it("asks before cancelling with people ticked, and Keep picking puts focus back on Cancel", async () => {
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep picking" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep picking" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Add 2 people" })).toBeTruthy();
  });

  it("drops the question once nobody is ticked, with focus back on Cancel", async () => {
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alert").textContent).toBe("Leave without adding 2 people?");

    fireEvent.click(screen.getByRole("button", { name: "Untick all" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    // Nobody ticked: Cancel closes without asking.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("leaves focus on Untick all when it's used from the keyboard while the question shows", async () => {
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const untick = screen.getByRole("button", { name: "Untick all" });
    untick.focus();
    fireEvent.click(untick);
    expect(screen.queryByRole("alert")).toBeNull();
    // The user moved there: focus doesn't jump to Cancel, where the next Space would close the import.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tick all" }));
  });

  it("says why a file can't be used", async () => {
    readFile.mockRejectedValue({ kind: "invalid", message: "That file is empty." });
    renderImport("");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Couldn't add people from “friends.csv”That file is empty.",
    );
    expect(screen.getByRole("button", { name: "Choose another file…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the list when people can't be added", async () => {
    addPeople.mockRejectedValue({ kind: "storage", message: "Couldn't save your changes." });
    renderImport();
    await screen.findByRole("heading", { name: "From “friends.csv”" });
    fireEvent.click(screen.getByRole("button", { name: "Add 2 people" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save your changes.");
    expect(onAdded).not.toHaveBeenCalled();
  });
});
