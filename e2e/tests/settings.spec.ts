import { expect, test, type Route } from "@playwright/test";
import { openPreferences, seed, setToday } from "./helpers";

const ANA = { name: "Ana Torres", frequencyDays: 30 as const, lastConnected: "2026-11-18" };

test("switching to weekdays reschedules everyone", async ({ page, request }) => {
  await seed(request, { people: [ANA] });
  await openPreferences(page, "General");
  await expect(page.getByLabel(/Weekends only/)).toBeChecked();
  // Controlled inputs change only after the round trip to the app, so click and then wait.
  await page.getByLabel(/Weekdays only/).click();
  await expect(page.getByLabel(/Weekdays only/)).toBeChecked();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("tab", { name: "People" }).click();
  // Nov 18 + 30 = Fri Dec 18, a weekday: aimed for and reminded that day.
  await expect(page.getByTestId("person-row")).toContainText("in 4 weeks · Fri, Dec 18");
});

test("Custom days aims only for the days picked", async ({ page, request }) => {
  await seed(request, { people: [ANA] });
  await openPreferences(page, "General");
  await page.getByLabel(/Custom days/).click();
  await expect(page.getByLabel(/Custom days/)).toBeChecked();
  await page.getByRole("button", { name: "Save" }).click();
  const days = page.getByRole("group", { name: "Days you're free" });
  // All seven at first: Nov 18 + 30 = Fri Dec 18 stays.
  await expect(days.getByRole("button", { pressed: true })).toHaveCount(7);
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByTestId("person-row")).toContainText("in 4 weeks · Fri, Dec 18");
  // Not free on Fridays: Saturday Dec 19 instead, with the Monday heads-up.
  await page.getByRole("tab", { name: "General" }).click();
  await days.getByRole("button", { name: "Friday" }).click();
  await expect(days.getByRole("button", { name: "Friday" })).toHaveAttribute("aria-pressed", "false");
  // Not until Save.
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByTestId("person-row")).toContainText("in 4 weeks · Fri, Dec 18");
  await page.getByRole("tab", { name: "General" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByTestId("person-row")).toContainText("in 4 weeks · Mon, Dec 14");
});

test("after Save or Discard, focus goes to the day setting now chosen, not to the page", async ({ page, request }) => {
  await seed(request, { people: [ANA] });
  await openPreferences(page, "General");
  const press = async (name: string) => {
    await page.getByRole("button", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
  };

  // Save turns off once it's saved (and everything is off while it saves).
  await page.getByLabel(/Weekdays only/).focus();
  await page.keyboard.press("Space");
  await expect(page.getByLabel(/Weekdays only/)).toBeChecked();
  await press("Save");
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await expect(page.getByLabel(/Weekdays only/)).toBeFocused();

  // Discard goes away, and Save turns off.
  await page.getByLabel(/Custom days/).focus();
  await page.keyboard.press("Space");
  await expect(page.getByLabel(/Custom days/)).toBeChecked();
  await press("Discard");
  await expect(page.getByLabel(/Weekdays only/)).toBeChecked();
  await expect(page.getByLabel(/Weekdays only/)).toBeFocused();

  // A save that fails leaves the change to save again: focus goes back to Save.
  await page.route("**/__friends/invoke", async (route) => {
    const { args } = route.request().postDataJSON() as { args?: { cmd?: string } };
    if (args?.cmd === "set_day_toggle") await route.fulfill({ status: 500, json: "The data file couldn't be saved." });
    else await route.continue();
  });
  await page.getByLabel(/Weekends only/).focus();
  await page.keyboard.press("Space");
  await expect(page.getByLabel(/Weekends only/)).toBeChecked();
  await press("Save");
  await expect(page.getByRole("alert")).toHaveText("The data file couldn't be saved.");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeFocused();
});

test("notifications and open at login can be switched off and on", async ({ page, request }) => {
  await seed(request);
  await openPreferences(page, "General");
  const notify = page.getByLabel(/Send a notification/);
  const login = page.getByLabel(/Open at login/);
  await expect(notify).toBeChecked();
  await expect(login).not.toBeChecked();
  await notify.click();
  await expect(notify).not.toBeChecked();
  await login.click();
  await expect(login).toBeChecked();
  await page.reload();
  await page.getByRole("tab", { name: "General" }).click();
  await expect(notify).not.toBeChecked();
  await expect(login).toBeChecked();
});

test("a weekend that goes by without Done pushes the person to the next one", async ({ page, request }) => {
  await seed(request, { people: [{ name: "Maya Chen", frequencyDays: 30, lastConnected: "2026-11-01" }] });
  // Nov 1 + 30 = Tue Dec 1 → Sat Dec 5, reminded Mon Nov 30.
  await setToday(request, "2026-12-01");
  await page.goto("/");
  await expect(page.getByTestId("due-person")).toContainText("Aim for Sat, Dec 5");
  // The weekend goes by.
  await setToday(request, "2026-12-07");
  await page.reload();
  await expect(page.getByTestId("due-person")).toContainText("Missed Sat, Dec 5 · next Sat, Dec 12");
});

test("signing in with Apple shows the account, and signing out clears it and the list", async ({ page, request }) => {
  await seed(request, { people: [ANA] });
  await openPreferences(page, "General");
  // The test server stands in for Apple's sheet and the account server.
  await page.getByRole("button", { name: /Sign in with Apple/ }).click();
  await expect(page.getByText("Signed in with Apple")).toBeVisible();
  await expect(page.getByTestId("account-email")).toHaveText("ana.torres@example.com");
  await page.reload();
  await page.getByRole("tab", { name: "General" }).click();
  await expect(page.getByText("Signed in with Apple")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByText(
      "Sign out? Your list goes with your account: it leaves this Mac and comes back when you sign in again.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: /Sign in with Apple/ })).toBeEnabled();
  // The list went with the account.
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByText("Ana Torres")).toHaveCount(0);
});

test("deleting the account asks first, then signs out and the list goes too", async ({ page, request }) => {
  await seed(request, { people: [ANA] });
  await openPreferences(page, "General");
  await page.getByRole("button", { name: /Sign in with Apple/ }).click();
  await expect(page.getByText("Signed in with Apple")).toBeVisible();

  // Cancel deletes nothing.
  await page.getByRole("button", { name: "Delete Account…" }).click();
  const question = page.getByRole("group", { name: /Delete your account\?/ });
  await expect(question).toContainText("deleted for good, from this Mac and your other devices");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Signed in with Apple")).toBeVisible();

  await page.getByRole("button", { name: "Delete Account…" }).click();
  await page.getByRole("button", { name: "Delete Account", exact: true }).click();
  await expect(page.getByText("Your account and your list were deleted.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Sign in with Apple/ })).toBeEnabled();
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByText("Ana Torres")).toHaveCount(0);
});

test("a deletion that fails says why and stays signed in", async ({ page, request }) => {
  await page.route("**/__friends/invoke", async (route) => {
    const args = route.request().postDataJSON() as { cmd?: string } | null;
    if (args?.cmd === "delete_account")
      await route.fulfill({
        status: 500,
        json: "Couldn't reach the Friendship Reminder account. Check your internet connection.",
      });
    else await route.continue();
  });
  await seed(request);
  await openPreferences(page, "General");
  await page.getByRole("button", { name: /Sign in with Apple/ }).click();
  await page.getByRole("button", { name: "Delete Account…" }).click();
  await page.getByRole("button", { name: "Delete Account", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Couldn't reach the Friendship Reminder account. Check your internet connection.",
  );
  await expect(page.getByText("Signed in with Apple")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete Account…" })).toBeEnabled();
});

test("when the account's buttons swap, focus goes to the one that took the pressed one's place", async ({
  page,
  request,
}) => {
  // The sign-in waits here until Cancel answers it, so the waiting row can be checked.
  let waiting: Route | null = null;
  await page.route("**/__friends/invoke", async (route) => {
    const { cmd } = route.request().postDataJSON() as { cmd: string };
    if (cmd === "sign_in_with_apple" && !waiting) waiting = route;
    else if (cmd === "cancel_sign_in") {
      // As in the app: Cancel wakes the waiting sign-in, which answers with the account unchanged.
      const answer = await route.fetch();
      await route.fulfill({ response: answer });
      await waiting?.fulfill({ response: answer });
    } else await route.continue();
  });
  const press = async (name: string | RegExp) => {
    await page.getByRole("button", { name }).focus();
    await page.keyboard.press("Enter");
  };
  await seed(request, { people: [ANA] });
  await openPreferences(page, "General");

  // Sign in with Apple gives way to Cancel while it waits, and Cancel back to Sign in with Apple.
  await press(/Sign in with Apple/);
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect.poll(() => waiting !== null).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /Sign in with Apple/ })).toBeFocused();

  // A finished sign-in gives way to Sign out, and Sign out back to Sign in with Apple.
  await page.keyboard.press("Enter");
  await expect(page.getByText("Signed in with Apple")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeFocused();
  // Sign out asks first, with focus on Cancel.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await press("Sign out");
  await expect(page.getByRole("button", { name: /Sign in with Apple/ })).toBeFocused();
});
