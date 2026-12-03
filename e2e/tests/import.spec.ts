import { expect, test, type Page } from "@playwright/test";
import { SAMPLE, openPreferences, seed } from "./helpers";

/** Clicks `button`, then picks a file called `name` holding `text` in the file picker it opens. */
async function pickFile(page: Page, button: string, name: string, text: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button }).click();
  await (await chooser).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
}

const CSV = [
  "Name,How often,Last contacted",
  "Ana Torres,quarterly,2026-10-01",
  "Ben Okoro,weekly,",
  "Cleo Park,yearly,",
].join("\n");

test("add people from a spreadsheet, then undo", async ({ page, request }) => {
  await seed(request);
  await openPreferences(page);
  await pickFile(page, "Add from a file…", "friends.csv", CSV);

  const file = page.getByRole("region", { name: "Add from a file" });
  await expect(file.getByRole("heading", { name: "From “friends.csv”" })).toBeVisible();
  await expect(file.getByRole("checkbox")).toHaveCount(3);
  // Everyone starts ticked, with how often the file says (weekly is as often as the app reminds: monthly).
  await expect(file.getByLabel("How often for Ana Torres")).toHaveValue("90");
  await expect(file.getByLabel("How often for Ben Okoro")).toHaveValue("30");
  await expect(file.getByLabel("How often for Cleo Park")).toHaveValue("365");
  await expect(file.getByText("Last in touch Thu, Oct 1")).toBeVisible();
  await expect(file).toContainText("Taking how often from “How often”, and the last time in touch from “Last contacted”.");

  await file.getByRole("checkbox", { name: "Ben Okoro" }).uncheck();
  await file.getByLabel("How often for Cleo Park").selectOption({ label: "Twice a year" });
  await file.getByRole("button", { name: "Add 2 people" }).click();

  const rows = page.getByTestId("person-row");
  await expect(rows).toHaveCount(2);
  // In touch Oct 1, quarterly: due around Dec 30.
  await expect(rows.filter({ hasText: "Ana Torres" })).toContainText("Quarterly");
  await expect(rows.filter({ hasText: "Cleo Park" })).toContainText("Twice a year");
  await expect(page.getByRole("button", { name: "Add person" })).toBeFocused();

  const undo = page.getByRole("status").filter({ hasText: "Added 2 people" });
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Nobody yet")).toBeVisible();
});

test("from Add person: people already in the list, a file that can't be read, and Cancel", async ({
  page,
  request,
}) => {
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await openPreferences(page);
  await page.getByRole("button", { name: "Add person" }).click();

  await pickFile(page, "Add from a file…", "empty.csv", "");
  const file = page.getByRole("region", { name: "Add from a file" });
  await expect(file.getByRole("alert")).toContainText("That file is empty.");
  await pickFile(page, "Choose another file…", "friends.numbers", "not really");
  await expect(file.getByRole("alert")).toContainText("Numbers files can't be read.");
  // The same file again is read again (it may have been fixed meanwhile).
  await pickFile(page, "Choose another file…", "friends.numbers", "not really");
  await expect(file.getByRole("alert")).toContainText("Numbers files can't be read.");

  await pickFile(page, "Choose another file…", "friends.txt", "Maya Chen\nDev Patel\ndev patel\n");
  await expect(file.getByRole("checkbox", { name: "Maya Chen, already added" })).toBeDisabled();
  await expect(file.getByRole("checkbox", { name: "Dev Patel" })).toBeChecked();
  await expect(file).toContainText("1 repeated name left out.");
  await expect(file.getByRole("button", { name: "Add 1 person" })).toBeEnabled();

  // Cancel with someone ticked asks first, then goes back to Add person's form.
  await file.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("form", { name: "Add person" })).toBeVisible();
  await expect(page.getByTestId("person-row")).toHaveCount(1);
});

test("the names can come from another column", async ({ page, request }) => {
  await seed(request);
  await openPreferences(page);
  await pickFile(page, "Add from a file…", "contacts.csv", "First Name,Last Name,Nickname\nAna,Torres,Annie\n");
  const file = page.getByRole("region", { name: "Add from a file" });
  await expect(file.getByRole("checkbox", { name: "Ana Torres" })).toBeVisible();
  await file.getByLabel("Names from").selectOption({ label: "Nickname" });
  await expect(file.getByRole("checkbox", { name: "Annie" })).toBeVisible();
});

// The longest name the app keeps (100 characters).
const LONG = "Ana Maribel Torres de la Fuente-Okoro Delacroix-Parkhurst van Quillfeather und Zephyrina, the Second";

for (const { screen, path, width, height } of [
  { screen: "the Preferences window's first size", path: "/preferences.html", width: 720, height: 520 },
  { screen: "iPhone", path: "/phone.html", width: 393, height: 852 },
]) {
  test(`a long name ends with … and keeps its How often in the card, on ${screen}`, async ({ page, request }) => {
    expect(LONG).toHaveLength(100);
    await seed(request);
    await page.setViewportSize({ width, height });
    await page.goto(path);
    if (path === "/phone.html") await page.getByRole("tab", { name: "People" }).click();
    await pickFile(page, "Add from a file…", "friends.csv", `Name\n"${LONG}"\nBen Okoro\n`);

    const file = page.getByRole("region", { name: "Add from a file" });
    const often = file.getByLabel(`How often for ${LONG}`);
    await expect(often).toBeVisible();
    const card = (await file.boundingBox())!;
    const menu = (await often.boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(card.x);
    expect(menu.x + menu.width).toBeLessThanOrEqual(card.x + card.width);

    const name = file.locator(".person-name", { hasText: LONG });
    const box = (await name.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
    // On the Mac the menu sits beside the name (on iPhone, under it): the name stops before it.
    if (menu.y < box.y + box.height) expect(box.x + box.width).toBeLessThanOrEqual(menu.x);
    // Cut short with "…" (text-overflow), not clipped by the card.
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  });
}
