import { expect, test } from "@playwright/test";
import { SAMPLE, answerDone, call, seed, type SeedPerson } from "./helpers";

test("lists who to reach out to now and who's coming up", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Friendship Reminder" })).toBeVisible();
  await expect(page.getByText("Wed, Nov 18")).toBeVisible();
  const due = page.getByTestId("due-person");
  await expect(due).toHaveCount(3);
  // The weekend of Nov 14-15 went by: the row names that Saturday, then the next.
  await expect(due.first()).toContainText("Missed Sat, Nov 14 · next Sat, Nov 21");
  await expect(page.getByTestId("upcoming-person")).toHaveCount(3);
  await expect(page.getByTestId("upcoming-person").first()).toContainText("Sam Whitfield");
  await expect(page.getByTestId("upcoming-person").first()).toContainText("In 4 weeks · Mon, Dec 14");
  // Everyone fits: no "All 6 people…".
  await expect(page.getByRole("button", { name: /^All \d+ people/ })).toHaveCount(0);
  // Each row's text stays on one line in the dropdown's width.
  for (const meta of await page.locator(".person-meta").all()) {
    const { height, lineHeight } = await meta.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(el).lineHeight),
    }));
    expect(height).toBeLessThan(lineHeight * 1.5);
  }
});

test("Done moves a person from now to later", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  await page.goto("/");
  await page.getByRole("button", { name: "Mark Maya Chen as done" }).click();
  await answerDone(page, "Today");
  await expect(page.getByTestId("due-person")).toHaveCount(2);
  await expect(page.getByTestId("due-person").filter({ hasText: "Maya Chen" })).toHaveCount(0);
  // Done today (Wed Nov 18) + 30 days = Fri Dec 18 → Sat Dec 19, reminded Mon Dec 14. Sam is also on Dec 14,
  // and the list goes by reminder day, then name: Maya before Sam.
  const upcoming = page.getByTestId("upcoming-person");
  await expect(upcoming.first()).toContainText("Maya Chen");
  await expect(upcoming.first()).toContainText("Mon, Dec 14");
});

/** How long the Undo line stays: `UNDO_MS` in `src/components/UndoBar.tsx`. */
const UNDO_MS = 8000;

test("an Undo that's refused shows the whole reason", async ({ page, request }) => {
  // It waits out the line's time on screen.
  test.slow();
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await page.goto("/");
  await page.getByRole("button", { name: "Mark Maya Chen as done" }).click();
  await answerDone(page, "Today");
  const status = page.getByRole("status").filter({ hasText: "Marked Maya Chen as done" });
  await expect(status).toBeVisible();
  // The pointer holds the line while the blocked dates change elsewhere (in Settings).
  await status.hover();
  await call(request, "add_blocked", { start: "2027-01-01", end: "2027-01-02", label: "Trip" });
  await status.getByRole("button", { name: "Undo" }).click();
  const message = page.locator(".undo-message");
  await expect(message).toHaveText(
    "Couldn't undo: Your days or blocked dates changed since, so this can't be undone. Edit Maya Chen instead.",
  );
  // Nothing is cut off: the line wraps in the dropdown's width.
  const { scrollWidth, clientWidth } = await message.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  await expect(page.getByText("Edit Maya Chen instead.", { exact: false })).toBeInViewport();
  // With the pointer still on it, the line waits while the reason is read.
  await page.waitForTimeout(UNDO_MS + 1000);
  await expect(message).toBeVisible();
  // Once the pointer leaves, it goes as usual.
  await page.mouse.move(0, 0);
  await expect(message).toHaveCount(0, { timeout: UNDO_MS + 2000 });
});

test("an empty list leads to Settings, at Add from Contacts", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  await expect(page.getByText("Nobody here yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Settings…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Quit Friendship Reminder" })).toBeVisible();
  await page.getByRole("button", { name: "Add people…" }).click();
  // The Settings window that opens goes to People, where the empty list's first way to add is focused.
  await page.goto("/preferences.html");
  await expect(page.getByRole("tab", { name: "People" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Add from Contacts…" })).toBeFocused();
});

test("Coming up offers the whole list when it can't show everyone", async ({ page, request }) => {
  const more: SeedPerson[] = ["Ana Torres", "Ben Okafor", "Grace Lee"].map((name) => ({
    name,
    frequencyDays: 365,
    lastConnected: "2026-06-01",
  }));
  await seed(request, { people: [...SAMPLE, ...more] });
  await page.goto("/");
  await expect(page.getByTestId("upcoming-person")).toHaveCount(5);
  await page.getByRole("button", { name: "All 9 people…" }).click();
  await page.goto("/preferences.html");
  await expect(page.getByRole("tab", { name: /^People/ })).toHaveAttribute("aria-selected", "true");
});

test("the arrow keys move between the dropdown's buttons", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 2) });
  await page.goto("/");
  await expect(page.getByTestId("due-person")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Mark Jonah Okafor as done" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Mark Maya Chen as done" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("button", { name: "Quit Friendship Reminder" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: "Settings…" })).toBeFocused();
  await page.keyboard.press("Home");
  // Return presses the focused one: Done's question opens.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("everyone done says all caught up", async ({ page, request }) => {
  await seed(request, { people: [{ name: "Lena Fischer", frequencyDays: 365, lastConnected: "2026-03-02" }] });
  await page.goto("/");
  await expect(page.getByText("You're all caught up.")).toBeVisible();
});

test("Done sends focus to the next person to reach out to, then to the caught-up message", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 2) });
  await page.goto("/");
  await expect(page.getByTestId("due-person")).toHaveCount(2);
  await page.getByRole("button", { name: "Mark Maya Chen as done" }).focus();
  await page.keyboard.press("Enter");
  // The question opens with focus on its first answer.
  await expect(page.getByRole("dialog").getByRole("button", { name: /^On the day suggested/ })).toBeFocused();
  const today = () => page.getByRole("dialog").getByRole("button", { name: /^Today/ });
  await today().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("due-person")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Mark Jonah Okafor as done" })).toBeFocused();
  await page.keyboard.press("Enter");
  await today().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("You're all caught up.")).toBeFocused();
});
