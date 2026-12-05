import { expect, test } from "@playwright/test";
import { SAMPLE, TODAY, answerDone, openPreferences, seed } from "./helpers";

test("add a person", async ({ page, request }) => {
  await seed(request);
  await openPreferences(page);
  await expect(page.getByText("Nobody yet")).toBeVisible();
  // An empty list offers its own ways to add someone, Contacts first, and no Add person in the header.
  await expect(page.getByRole("button", { name: "Add person" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add by name" }).click();
  const form = page.getByRole("form", { name: "Add person" });
  await expect(form.getByRole("button", { name: "Add person" })).toBeDisabled();
  await form.getByLabel("Name").fill("  Ana   Torres ");
  await form.getByLabel("How often").selectOption({ label: "Monthly" });
  await expect(form.getByLabel("Last in touch")).toHaveValue(TODAY);
  await form.getByRole("button", { name: "Add person" }).click();
  const row = page.getByTestId("person-row");
  await expect(row).toHaveCount(1);
  // Nov 18 + 30 = Fri Dec 18 → Sat Dec 19; reminder Monday Dec 14.
  await expect(row).toContainText("Ana Torres");
  await expect(row).toContainText("Monthly · in 4 weeks · Mon, Dec 14");
});

test("someone long out of touch is due now and marked missed", async ({ page, request }) => {
  await seed(request);
  await openPreferences(page);
  await page.getByRole("button", { name: "Add by name" }).click();
  const form = page.getByRole("form", { name: "Add person" });
  await form.getByLabel("Name").fill("Old Friend");
  await form.getByLabel("Last in touch").fill("2024-01-15");
  await form.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByTestId("person-row")).toContainText("Monthly · missed Sat, Nov 14 · next Sat, Nov 21");
  await expect(page.getByTestId("person-row").locator(".tag")).toHaveText("Missed");
  await expect(page.getByRole("tab", { name: /People/ })).toContainText("1");
});

test("edit a person's name and frequency", async ({ page, request }) => {
  await seed(request, { people: [{ name: "Theo Marsh", frequencyDays: 90, lastConnected: "2026-09-29" }] });
  await openPreferences(page);
  await page.getByRole("button", { name: "Edit Theo Marsh" }).click();
  // In place of Theo's row, named for him.
  const form = page.getByTestId("person-row").getByRole("form", { name: "Edit Theo Marsh" });
  await form.getByLabel("Name").fill("Theodore Marsh");
  await form.getByLabel("How often").selectOption({ label: "Yearly" });
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  // Sep 29, 2026 + 365 = Wed Sep 29, 2027 → Sat Oct 2; reminder Mon Sep 27, 2027.
  await expect(page.getByTestId("person-row")).toContainText("Theodore Marsh");
  await expect(page.getByTestId("person-row")).toContainText("Yearly · in 10 months · Mon, Sep 27, 2027");
});

test("an edit that can't be saved shows why and keeps the form", async ({ page, request }) => {
  await seed(request, { people: [{ name: "Theo Marsh", frequencyDays: 90, lastConnected: "2026-09-29" }] });
  await openPreferences(page);
  await page.getByRole("button", { name: "Edit Theo Marsh" }).click();
  const form = page.getByRole("form", { name: "Edit Theo Marsh" });
  await form.getByLabel("Name").fill("x".repeat(100));
  await form.getByLabel("Last in touch").fill("1850-01-01");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toHaveText("Pick a date between 1900 and today.");
  // Under the field it is about.
  await expect(form.getByLabel("Last in touch")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByLabel("Name")).not.toHaveAttribute("aria-invalid", "true");
  await expect(form).toBeVisible();
});

test("mark a person done from the list", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await openPreferences(page);
  const row = page.getByTestId("person-row");
  await expect(row.locator(".tag")).toHaveText("Missed");
  await row.getByRole("button", { name: "Done" }).click();
  await answerDone(page, "Today");
  await expect(row).toContainText("Monthly · in 4 weeks · Mon, Dec 14");
  await expect(page.getByRole("tab", { name: "People" })).toHaveText("People");
});

test("Undo after Done puts the person back as they were", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await openPreferences(page);
  const row = page.getByTestId("person-row");
  await expect(row).toContainText("Monthly · missed Sat, Nov 14 · next Sat, Nov 21");
  await row.getByRole("button", { name: "Done" }).click();
  await answerDone(page, "On the day suggested");
  const status = page.getByRole("status").filter({ hasText: "Marked Maya Chen as done" });
  await expect(status).toBeVisible();
  await status.getByRole("button", { name: "Undo" }).click();
  await expect(status).toHaveCount(0);
  await expect(row).toContainText("Monthly · missed Sat, Nov 14 · next Sat, Nov 21");
  await expect(page.getByRole("tab", { name: "People, 1 due", exact: true })).toBeVisible();
  // The last time in touch is back too.
  await page.getByRole("button", { name: "Edit Maya Chen" }).click();
  await expect(page.getByLabel("Last in touch")).toHaveValue("2026-10-10");
});

test("saving an edit keeps a Done made while the form was open", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await openPreferences(page);
  const row = page.getByTestId("person-row");
  await page.getByRole("button", { name: `Edit ${SAMPLE[0]!.name}` }).click();
  const form = page.getByRole("form", { name: `Edit ${SAMPLE[0]!.name}` });
  // With the form open, the person is marked done from the menu bar dropdown.
  const dropdown = await page.context().newPage();
  await dropdown.goto("/");
  await dropdown.getByRole("button", { name: "Mark Maya Chen as done" }).click();
  await answerDone(dropdown, "Today");
  await expect(dropdown.getByTestId("due-person")).toHaveCount(0);
  await dropdown.close();
  await form.getByLabel("Name").fill("Maya C.");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  await expect(row).toContainText("Maya C.");
  await expect(row).toContainText("Monthly · in 4 weeks · Mon, Dec 14");
});

test("delete several people after confirming", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  await openPreferences(page);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel("Select Maya Chen").check();
  // A click anywhere on the row ticks it.
  await page.getByTestId("person-row").filter({ hasText: "Theo Marsh" }).locator(".person-meta").click();
  await expect(page.getByLabel("Select Theo Marsh")).toBeChecked();
  const bar = page.getByRole("region", { name: "Selected people" });
  await expect(bar).toContainText("2 selected");
  await bar.getByRole("button", { name: "Delete selected…" }).click();
  await expect(bar).toContainText("Delete 2 people?");
  await bar.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("person-row")).toHaveCount(6);
  await bar.getByRole("button", { name: "Delete selected…" }).click();
  await bar.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("person-row")).toHaveCount(4);
  await expect(page.getByText("Maya Chen")).toHaveCount(0);
  await expect(bar).toContainText("None selected");
});

test("closing a form sends focus back to the button that opened it", async ({ page, request }) => {
  await seed(request, { people: [{ name: "Theo Marsh", frequencyDays: 90, lastConnected: "2026-09-29" }] });
  await openPreferences(page);
  const addButton = page.getByRole("button", { name: "Add person" });

  // Add with the keyboard: Enter in the form adds the person and closes it.
  await addButton.focus();
  await page.keyboard.press("Enter");
  const addForm = page.getByRole("form", { name: "Add person" });
  await expect(addForm.getByLabel("Name")).toBeFocused();
  await page.keyboard.type("Nora Quill");
  await page.keyboard.press("Enter");
  await expect(addForm).toHaveCount(0);
  await expect(page.getByTestId("person-row")).toHaveCount(2);
  await expect(addButton).toBeFocused();

  // Cancel goes back to Add person too.
  await addButton.click();
  await addForm.getByRole("button", { name: "Cancel" }).click();
  await expect(addForm).toHaveCount(0);
  await expect(addButton).toBeFocused();

  // Save changes goes back to that person's Edit button.
  const edit = page.getByRole("button", { name: "Edit Theo Marsh" });
  await edit.click();
  const editForm = page.getByRole("form", { name: "Edit Theo Marsh" });
  await editForm.getByRole("button", { name: "Save changes" }).click();
  await expect(editForm).toHaveCount(0);
  await expect(edit).toBeFocused();
});

test("deleting people sends focus to the person in their place, or to Add person", async ({ page, request }) => {
  await seed(request, {
    people: [
      { name: "Maya Chen", frequencyDays: 30, lastConnected: "2026-10-10" },
      { name: "Theo Marsh", frequencyDays: 90, lastConnected: "2026-09-29" },
      { name: "Lena Fischer", frequencyDays: 365, lastConnected: "2026-03-02" },
    ],
  });
  await openPreferences(page);
  const rows = page.getByTestId("person-row");
  await expect(rows).toHaveCount(3);

  // Delete Maya with the keyboard: focus goes to the checkbox of whoever now has her place.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const maya = page.getByLabel("Select Maya Chen");
  await maya.focus();
  await page.keyboard.press("Space");
  const bar = page.getByRole("region", { name: "Selected people" });
  const deleteSelected = bar.getByRole("button", { name: "Delete selected…" });
  await deleteSelected.focus();
  await page.keyboard.press("Enter");
  await bar.getByRole("button", { name: "Delete", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(2);
  const first = rows.first().getByRole("checkbox");
  await expect(first).toBeFocused();

  // Delete everyone left: focus goes to the empty list's first way to add someone.
  await page.keyboard.press("Space");
  await rows.nth(1).getByRole("checkbox").check();
  await bar.getByRole("button", { name: "Delete selected…" }).click();
  await bar.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Nobody yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add from Contacts…" })).toBeFocused();
});

test("select mode: Command-A selects everyone, Escape leaves, and focus goes back to Select", async ({
  page,
  request,
}) => {
  await seed(request, { people: SAMPLE.slice(0, 3) });
  await openPreferences(page);
  const select = page.getByRole("button", { name: "Select", exact: true });
  await select.click();
  await page.getByLabel("Select Maya Chen").focus();
  await page.keyboard.press("Meta+a");
  const bar = page.getByRole("region", { name: "Selected people" });
  await expect(bar).toContainText("3 selected");
  await bar.getByRole("button", { name: "Deselect all" }).click();
  await expect(bar).toContainText("None selected");
  await page.getByLabel("Select Maya Chen").focus();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(select).toBeFocused();
  await expect(page.getByRole("button", { name: "Mark Maya Chen as done" })).toBeVisible();
});

test("delete one person from their edit form", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 3) });
  await openPreferences(page);
  await page.getByRole("button", { name: "Edit Jonah Okafor" }).click();
  const form = page.getByRole("form", { name: "Edit Jonah Okafor" });
  // From the keyboard, focus goes to the question's Cancel, and back to Delete… after it.
  const ask = form.getByRole("button", { name: "Delete…" });
  await ask.focus();
  await page.keyboard.press("Enter");
  const question = form.getByRole("group", { name: "Delete Jonah Okafor" });
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question).toHaveCount(0);
  await expect(ask).toBeFocused();
  await ask.click();
  await expect(form).toContainText("Delete Jonah Okafor?");
  await form.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("person-row")).toHaveCount(2);
  await expect(page.getByText("Jonah Okafor")).toHaveCount(0);
});

test("Done keeps focus on that person's Done button after the list re-sorts", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  await openPreferences(page);
  const rows = page.getByTestId("person-row");
  await expect(rows.first()).toContainText("Jonah Okafor");
  await page.getByRole("button", { name: "Mark Jonah Okafor as done" }).focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Today/ })
    .focus();
  await page.keyboard.press("Enter");
  // Done today: Jonah's row moves down the list.
  await expect(rows.first()).not.toContainText("Jonah Okafor");
  await expect(page.getByRole("button", { name: "Mark Jonah Okafor as done" })).toBeFocused();
});

test("Done asks when you were in touch: the missed day, or another day from the calendar", async ({
  page,
  request,
}) => {
  await seed(request, { people: SAMPLE.slice(0, 2) });
  await openPreferences(page);
  const maya = page.getByTestId("person-row").filter({ hasText: "Maya Chen" });
  // Maya's weekend (Sat, Nov 14) went by: that's the day suggested.
  await maya.getByRole("button", { name: "Done" }).click();
  const question = page.getByRole("dialog", { name: "When were you in touch with Maya Chen?" });
  await expect(question.getByRole("button", { name: /^On the day suggested/ })).toContainText("Sat, Nov 14");
  await answerDone(page, "On the day suggested");
  await expect(question).toHaveCount(0);
  await page.getByRole("button", { name: "Edit Maya Chen" }).click();
  await expect(page.getByLabel("Last in touch")).toHaveValue("2026-11-14");
  await page.getByRole("button", { name: "Cancel" }).click();

  const jonah = page.getByTestId("person-row").filter({ hasText: "Jonah Okafor" });
  await jonah.getByRole("button", { name: "Done" }).click();
  await answerDone(page, "Another day");
  const day = page.getByRole("dialog").getByLabel("Another day");
  await expect(day).toHaveAttribute("max", TODAY);
  // Jonah was last in touch Aug 1: Done on that day again would change nothing, so it can't be picked.
  await expect(day).toHaveAttribute("min", "2026-08-02");
  await day.fill("2026-11-16");
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Edit Jonah Okafor" }).click();
  await expect(page.getByLabel("Last in touch")).toHaveValue("2026-11-16");
});

test("the arrow keys move between the Preferences tabs, and Tab goes from the tab list into the pane", async ({
  page,
  request,
}) => {
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await openPreferences(page);
  const people = page.getByRole("tab", { name: "People, 1 due", exact: true });
  const blocked = page.getByRole("tab", { name: "Blocked dates" });
  const settings = page.getByRole("tab", { name: "General" });
  await expect(people).toHaveAttribute("aria-selected", "true");

  await people.focus();
  await page.keyboard.press("ArrowDown");
  await expect(blocked).toBeFocused();
  await expect(blocked).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#pane-blocked")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(people).toBeFocused();
  await expect(people).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(settings).toBeFocused();
  await expect(settings).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(people).toBeFocused();

  // After a click on a tab the keys work from it, and the click draws no focus ring.
  await blocked.click();
  await expect(blocked).toBeFocused();
  expect(await blocked.evaluate((el) => el.matches(":focus-visible"))).toBe(false);
  await page.keyboard.press("ArrowDown");
  await expect(settings).toBeFocused();
  await expect(settings).toHaveAttribute("aria-selected", "true");
  await people.click();

  // The other tabs aren't Tab stops: Tab leaves the tab list for the People pane. (WebKit's Tab skips
  // buttons, as Safari does unless macOS's keyboard navigation is on; Option-Tab goes to every one.)
  await page.keyboard.press("Alt+Tab");
  await expect(page.getByRole("button", { name: "Select", exact: true })).toBeFocused();
});

test("a long name is cut short and keeps its tag, and the detail stays on one line, at Preferences' smallest size", async ({
  page,
  request,
}) => {
  // 600 points wide is the smallest Preferences gets (src-tauri/src/desktop.rs).
  await page.setViewportSize({ width: 600, height: 440 });
  await seed(request, { people: [{ name: "Christopher Montgomery", frequencyDays: 30, lastConnected: "2026-10-10" }] });
  await openPreferences(page);
  const row = page.getByTestId("person-row");
  const name = row.locator(".person-name");
  const tag = name.locator(".tag");
  await expect(tag).toHaveText("Missed");
  await expect(tag).toBeVisible();
  // The detail line doesn't wrap: it ends in "…", with the whole of it as its tooltip.
  const meta = row.locator(".person-meta");
  await expect(meta).toHaveAttribute("title", "Monthly · missed Sat, Nov 14 · next Sat, Nov 21");
  const lines = await meta.evaluate((el) =>
    Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
  );
  expect(lines).toBe(1);
  // The name really is too long to fit, so it is cut short.
  expect(await row.locator(".person-name-text").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const nameBox = (await name.boundingBox())!;
  const tagBox = (await tag.boundingBox())!;
  // The whole tag lies inside the name's box, which cuts off whatever overflows it.
  expect(tagBox.x).toBeGreaterThanOrEqual(nameBox.x);
  expect(tagBox.x + tagBox.width).toBeLessThanOrEqual(nameBox.x + nameBox.width + 0.5);
});
