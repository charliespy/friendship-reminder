import { expect, test, type Route } from "@playwright/test";
import { SAMPLE, openCard, openPreferences, seed, seedNewUser, setContactsAccess, setNotificationAccess } from "./helpers";

test("a new user signs in or not, then picks people from Contacts", async ({ page, request }) => {
  await seedNewUser(request);
  await openPreferences(page);
  await expect(page.getByRole("heading", { name: "Welcome to Friendship Reminder" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.getByRole("button", { name: "Not now" }).click();

  await expect(page.getByRole("heading", { name: "Who do you want to keep up with?" })).toBeVisible();
  // The app says why it wants Contacts before the system asks.
  await expect(page.getByText("Reads only what it needs")).toBeVisible();
  await expect(page.getByLabel("Search contacts")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();
  const add = page.getByRole("button", { name: /^Add/ });
  await expect(add).toBeDisabled();
  await page.getByLabel("Search contacts").fill("chloe");
  await page.getByRole("checkbox", { name: "Chloé Martin" }).check();
  // "ı" is a letter of its own, not "i" with an accent, and plain "i" still finds it.
  await page.getByLabel("Search contacts").fill("yilmaz");
  await expect(page.getByRole("checkbox", { name: "Elif Yılmaz" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Kofi Mensah" })).toHaveCount(0);
  await page.getByLabel("Search contacts").fill("");
  await page.getByRole("checkbox", { name: "Kofi Mensah" }).check();
  // Each person ticked gets their own "how often", monthly to start with.
  await expect(page.getByLabel("How often for Chloé Martin")).toHaveValue("30");
  await page.getByLabel("How often for Kofi Mensah").selectOption({ label: "Quarterly" });
  await expect(add).toHaveText("Add 2 people");
  await add.click();

  // The last page: who the first reminders are for, soonest first.
  await expect(page.getByRole("heading", { name: "You're set" })).toBeVisible();
  const first = page.getByTestId("upcoming-person");
  await expect(first).toHaveCount(2);
  await expect(first.first()).toContainText("Chloé Martin");
  await page.getByRole("button", { name: "Done" }).click();

  const rows = page.getByTestId("person-row");
  await expect(rows).toHaveCount(2);
  // In touch today (Wed Nov 18) + 30 = Fri Dec 18 → Sat Dec 19; reminder Mon Dec 14.
  await expect(rows.filter({ hasText: "Chloé Martin" })).toContainText("Monthly · in 4 weeks · Mon, Dec 14");
  // + 90 = Tue Feb 16 → Sat Feb 20; reminder Mon Feb 15.
  await expect(rows.filter({ hasText: "Kofi Mensah" })).toContainText("Quarterly · in 3 months · Mon, Feb 15, 2027");

  // Done once: the guide doesn't come back.
  await page.reload();
  await expect(page.getByRole("tab", { name: /People/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Welcome to Friendship Reminder" })).toHaveCount(0);
});

test("signing in on the first page leads to Contacts, which can be skipped", async ({ page, request }) => {
  await seedNewUser(request);
  await openPreferences(page);
  await page.getByRole("button", { name: "Sign in with Apple" }).click();
  await expect(page.getByRole("heading", { name: "Who do you want to keep up with?" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByText("Nobody yet")).toBeVisible();
  await page.getByRole("tab", { name: "General" }).click();
  await expect(page.getByText("Signed in with Apple")).toBeVisible();
});

test("someone who already uses the app never sees the guide", async ({ page, request }) => {
  await seed(request);
  await openPreferences(page);
  await expect(page.getByRole("tab", { name: /People/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Welcome to Friendship Reminder" })).toHaveCount(0);
});

test("Add person offers people from Contacts, and marks who's in the list already", async ({ page, request }) => {
  await seed(request, { people: [{ name: "Ana Torres", frequencyDays: 30, lastConnected: "2026-11-01" }] });
  // Contacts were shared on an earlier import.
  await setContactsAccess(request, "allowed");
  await openPreferences(page);
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  const picker = page.getByRole("region", { name: "Contacts" });
  await expect(picker.getByRole("checkbox", { name: "Ana Torres, already added" })).toBeDisabled();
  await expect(picker.getByText("Already added")).toBeVisible();
  await picker.getByRole("checkbox", { name: "Ben Okafor" }).check();
  await page.getByRole("button", { name: "Add 1 person" }).click();
  await expect(page.getByTestId("person-row")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Contacts" })).toHaveCount(0);

  // Ben's card now carries the link back, so he shows as added too.
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  await expect(picker.getByRole("checkbox", { name: "Ben Okafor, already added" })).toBeDisabled();
});

test("without access to Contacts the picker says how to allow it, and offers adding by name", async ({ page, request }) => {
  await seed(request);
  await setContactsAccess(request, "denied");
  await openPreferences(page);
  await page.getByRole("button", { name: "Add by name" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  await expect(page.getByText("Friendship Reminder can't see your contacts")).toBeVisible();
  await expect(page.getByText(/Privacy & Security › Contacts/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Open System Settings…" })).toBeVisible();
  await page.getByRole("button", { name: "Add by name" }).click();
  await expect(page.getByRole("form", { name: "Add person" })).toBeVisible();

  // Turned on in System Settings meanwhile: back in the window, the list shows.
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  await expect(page.getByText("Friendship Reminder can't see your contacts")).toBeVisible();
  await setContactsAccess(request, "allowed");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("Search contacts")).toBeVisible();
});

test("on iPhone, people shared in Apple's sheet go straight to how often", async ({ page, request }) => {
  await seedNewUser(request);
  await setContactsAccess(request, "notAskedLimited");
  await page.goto("/phone.html");
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText(/choose just the people you want/)).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  // Ben, Elif and Iris were chosen in Apple's sheet: no list to tick again, just how often.
  const picker = page.getByRole("region", { name: "Contacts" });
  // One heading on the page, the guide's: the card just says what to do.
  await expect(picker.getByText("Pick how often to be in touch with each person you chose.")).toBeVisible();
  await expect(picker.getByRole("heading", { name: "How often?" })).toHaveCount(0);
  await expect(picker.getByLabel("Search contacts")).toHaveCount(0);
  await expect(picker.getByRole("checkbox")).toHaveCount(3);
  await expect(picker.getByRole("checkbox", { name: "Elif Yılmaz" })).toBeChecked();
  await picker.getByLabel("How often for Elif Yılmaz").selectOption({ label: "Quarterly" });
  // Back to the whole list: the choices and how often are kept.
  await picker.getByRole("button", { name: "Choose others…" }).click();
  await expect(picker.getByLabel("Search contacts")).toBeVisible();
  await expect(picker.getByLabel("How often for Elif Yılmaz")).toHaveValue("90");
  await page.getByRole("button", { name: "Add 3 people" }).click();
  // Notifications are allowed already: You're set just says who's first.
  await expect(page.getByRole("heading", { name: "You're set" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("tab", { name: /People/ }).click();
  const rows = page.getByTestId("person-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: "Elif Yılmaz" })).toContainText("Quarterly");
  await expect(rows.filter({ hasText: "Ben Okafor" })).toContainText("Monthly");
});

test("with only some contacts shared, people shared in Settings go straight to how often", async ({ page, request }) => {
  await seed(request, { people: SAMPLE.slice(0, 1) });
  await setContactsAccess(request, "limited");
  await page.goto("/phone.html");
  await page.getByRole("tab", { name: /People/ }).click();
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();

  // Importing shows those shared already (it doesn't send the user off to Settings by itself).
  const picker = page.getByRole("region", { name: "Contacts" });
  await expect(picker.getByLabel("Search contacts")).toBeVisible();
  await expect(picker.getByRole("checkbox")).toHaveCount(3);
  // Inside People on iPhone, each row still shows its name (not squeezed into the list's grid).
  await expect(picker.getByText("Elif Yılmaz")).toBeVisible();

  // Kofi and Lena shared in Settings: they go to how often on the way back.
  await picker.getByRole("button", { name: "Share more contacts…" }).click();
  await expect(picker.getByRole("heading", { name: "How often?" })).toBeVisible();
  await expect(picker.getByRole("checkbox")).toHaveCount(2);
  await picker.getByRole("checkbox", { name: "Lena Fischer" }).uncheck();
  await page.getByRole("button", { name: "Add 1 person" }).click();
  await expect(page.getByTestId("person-row").filter({ hasText: "Kofi Mensah" })).toHaveCount(1);
  await expect(page.getByTestId("person-row").filter({ hasText: "Lena Fischer" })).toHaveCount(0);

  // Again: everyone shared so far, to tick, and the way to share more.
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  await expect(picker.getByRole("checkbox", { name: "Kofi Mensah, already added" })).toBeDisabled();
  await expect(picker.getByRole("checkbox", { name: "Lena Fischer" })).not.toBeChecked();
  await expect(picker.getByRole("button", { name: "Share more contacts…" })).toBeVisible();
});

test("on iPhone, You're set turns notifications on, and iOS asks then", async ({ page, request }) => {
  await seedNewUser(request);
  await setContactsAccess(request, "allowed");
  await setNotificationAccess(request, "notAsked");
  await page.goto("/phone.html");
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("checkbox", { name: "Ana Torres" }).check();
  await page.getByRole("button", { name: "Add 1 person" }).click();

  await expect(page.getByRole("heading", { name: "You're set" })).toBeVisible();
  await expect(page.getByText(/Next, iOS asks whether to allow it/)).toBeVisible();
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  // Allowed: the guide is over, and Today has no card asking again.
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Get a notification on the day" })).toHaveCount(0);
  await expect(page.getByTestId("upcoming-person")).toContainText("Ana Torres");
});

test("on iPhone, Not now on You're set leaves Today's card to ask later", async ({ page, request }) => {
  await seedNewUser(request);
  await setContactsAccess(request, "allowed");
  await setNotificationAccess(request, "notAsked");
  await page.goto("/phone.html");
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("checkbox", { name: "Ana Torres" }).check();
  await page.getByRole("button", { name: "Add 1 person" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("heading", { name: "Get a notification on the day" })).toBeVisible();
  // Done once: the last page doesn't come back.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're set" })).toHaveCount(0);
});

test("after Skip, the empty screens offer ways to add someone", async ({ page, request }) => {
  await seedNewUser(request);
  await page.goto("/phone.html");
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Add people" }).click();
  await expect(page.getByText("Nobody yet")).toBeVisible();
  await page.getByRole("button", { name: "Add by name" }).click();
  await expect(page.getByRole("form", { name: "Add person" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  await expect(page.getByRole("region", { name: "Contacts" })).toBeVisible();
});

test("on iPhone the guide fills the screen, without the tab bar", async ({ page, request }) => {
  await seedNewUser(request);
  await page.goto("/phone.html");
  await expect(page.getByRole("heading", { name: "Welcome to Friendship Reminder" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("tab", { name: /Today/ })).toBeVisible();
});

test("when the guide closes, focus goes to the screen now showing", async ({ page, request }) => {
  // From the keyboard: the button pressed goes away with the guide.
  const press = async (name: string) => {
    await page.getByRole("button", { name }).focus();
    await page.keyboard.press("Enter");
  };

  // Skip on the Mac: the empty People pane's first way to add someone.
  await seedNewUser(request);
  await openPreferences(page);
  await press("Not now");
  await press("Skip");
  await expect(page.getByText("Nobody yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add from Contacts…" })).toBeFocused();

  // Adding people from Contacts on the Mac: Add person too.
  await seedNewUser(request);
  await setContactsAccess(request, "allowed");
  await openPreferences(page);
  await press("Not now");
  await page.getByRole("checkbox", { name: "Ana Torres" }).check();
  await page.getByRole("checkbox", { name: "Chloé Martin" }).check();
  await press("Add 2 people");
  await expect(page.getByRole("heading", { name: "You're set" })).toBeFocused();
  await press("Done");
  await expect(page.getByTestId("person-row")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Add person" })).toBeFocused();

  // Skip on iPhone: Today's heading.
  await seedNewUser(request);
  await page.goto("/phone.html");
  await press("Not now");
  await press("Skip");
  await expect(page.getByRole("heading", { name: "Today" })).toBeFocused();
});

test("Skip, focused while Contacts loads, keeps focus when the page shows", async ({ page, request }) => {
  // A large address book: the list takes a while, and the user moves to Skip meanwhile.
  // Every read waits (React may read twice in development) until all are let through together.
  const held: Route[] = [];
  await page.route("**/__friends/invoke", async (route) => {
    const { cmd } = route.request().postDataJSON() as { cmd: string };
    if (cmd === "list_contacts") held.push(route);
    else await route.continue();
  });
  await seedNewUser(request);
  await openPreferences(page);
  await page.getByRole("button", { name: "Not now" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await expect(page.getByText("Opening Contacts…")).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).focus();
  await Promise.all(held.map((route) => route.continue()));

  // The loading box's Skip gives way to the page's own Skip, not Continue, which would ask macOS.
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Nobody yet")).toBeVisible();
});

test("Keep picking puts focus back on the Skip the question replaced", async ({ page, request }) => {
  await seedNewUser(request);
  await setContactsAccess(request, "allowed");
  await openPreferences(page);
  await page.getByRole("button", { name: "Not now" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("checkbox", { name: "Ana Torres" }).check();
  await page.getByRole("button", { name: "Skip" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Leave without adding 1 person?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep picking" })).toBeFocused();
  await page.keyboard.press("Enter");

  // Back where the user was, with Ana still ticked: not on the page itself.
  await expect(page.getByRole("button", { name: "Skip" })).toBeFocused();
  await expect(page.getByRole("checkbox", { name: "Ana Torres" })).toBeChecked();

  // Skip anyway leaves the guide (which waits for the core) without a stop on Skip on the way.
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Skip anyway" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Nobody yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add from Contacts…" })).toBeFocused();
});

test("when the guide moves to its next page, focus goes to that page", async ({ page, request }) => {
  // On iPhone nothing on the Contacts page takes focus by itself: Not now from the keyboard (a
  // keyboard or VoiceOver user) leaves it on the new page's heading, not on the page itself.
  await seedNewUser(request);
  await page.goto("/phone.html");
  await page.getByRole("button", { name: "Not now" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Who do you want to keep up with?" })).toBeFocused();

  // From there the keyboard reaches the page's buttons (Option-Tab: WebKit's Tab skips buttons, as
  // on a Mac by default), and Skip works without focusing it by hand.
  const skip = page.getByRole("button", { name: "Skip" });
  for (let i = 0; i < 10 && !(await skip.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Alt+Tab");
  }
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Today" })).toBeFocused();

  // On the Mac the Contacts list's search field takes focus, as before: the heading doesn't take it away.
  await seedNewUser(request);
  await setContactsAccess(request, "allowed");
  await openPreferences(page);
  await page.getByRole("button", { name: "Not now" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Search contacts")).toBeFocused();
});

test("when the guide's buttons swap on the same page, focus goes to what replaced them", async ({ page, request }) => {
  // Commands named here wait until `release` answers them, so the page between can be checked.
  const held = new Map<string, Route>();
  await page.route("**/__friends/invoke", async (route) => {
    const { cmd } = route.request().postDataJSON() as { cmd: string };
    if (cmd === "sign_in_with_apple" || cmd === "list_contacts") held.set(cmd, route);
    else if (cmd === "cancel_sign_in") {
      // As in the app: Cancel wakes the waiting sign-in, which answers with the account unchanged.
      const answer = await route.fetch();
      await route.fulfill({ response: answer });
      await held.get("sign_in_with_apple")?.fulfill({ response: answer });
      held.delete("sign_in_with_apple");
    } else await route.continue();
  });
  const waitFor = async (cmd: string) => expect.poll(() => held.has(cmd)).toBe(true);
  const release = async (cmd: string) => {
    const route = held.get(cmd)!;
    held.delete(cmd);
    await route.continue();
  };
  const press = async (name: string) => {
    await page.getByRole("button", { name }).focus();
    await page.keyboard.press("Enter");
  };

  // Sign in with Apple gives way to Cancel while it waits, and Cancel back to Sign in with Apple.
  await seedNewUser(request);
  await openPreferences(page);
  await press("Sign in with Apple");
  await expect(page.getByText("Finish signing in with Apple in your browser.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await waitFor("sign_in_with_apple");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Sign in with Apple" })).toBeFocused();

  // Continue gives way to "Opening Contacts…", and that to the list's search field. Focus waits on
  // the line, not on Skip, where a second Enter would skip the page.
  await press("Not now");
  await waitFor("list_contacts");
  await release("list_contacts");
  await press("Continue");
  await waitFor("list_contacts");
  await expect(page.getByText("Opening Contacts…")).toBeFocused();
  await release("list_contacts");
  await expect(page.getByLabel("Search contacts")).toBeFocused();

  // Without access, the way to turn it on stays focused after the trip to System Settings (where
  // nothing changed), not lost.
  await seedNewUser(request);
  await setContactsAccess(request, "denied");
  await openPreferences(page);
  await press("Not now");
  await waitFor("list_contacts");
  await release("list_contacts");
  await expect(page.getByText("Friendship Reminder can't see your contacts")).toBeVisible();
  await press("Open System Settings…");
  await expect(page.getByRole("button", { name: "Open System Settings…" })).toBeFocused();

  // On iPhone the list's first person takes it, not the search field, which would bring up the keyboard.
  await seedNewUser(request);
  await page.goto("/phone.html");
  await press("Not now");
  await waitFor("list_contacts");
  await release("list_contacts");
  await press("Continue");
  await waitFor("list_contacts");
  await release("list_contacts");
  await expect(page.getByRole("checkbox").first()).toBeFocused();
  await expect(page.getByLabel("Search contacts")).not.toBeFocused();
});

test("the link on a contact card opens the app at that person", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  // Contacts were shared on an earlier import.
  await setContactsAccess(request, "allowed");
  await openPreferences(page);
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Add from Contacts…" }).click();
  await page.getByRole("checkbox", { name: "Iris Novak" }).check();
  await page.getByRole("button", { name: "Add 1 person" }).click();
  const iris = page.getByTestId("person-row").filter({ hasText: "Iris Novak" });
  await expect(iris).toHaveCount(1);

  // A card without the app's link, then Iris's card (card-09), which got it when she was added.
  expect(await openCard(request, "card-01")).toBeNull();
  const id = await openCard(request, "card-09");
  expect(String(id)).toBe(await iris.getAttribute("data-person-id"));

  // The app comes forward on People, at Iris, lit up for a moment.
  await page.getByRole("tab", { name: "General" }).click();
  await page.reload();
  await expect(page.getByRole("tab", { name: /People/ })).toHaveAttribute("aria-selected", "true");
  await expect(iris).toHaveClass(/is-highlighted/);
  await expect(iris).not.toHaveClass(/is-highlighted/, { timeout: 5000 });
});

test("at the Preferences window's first size, each guide page shows its buttons without scrolling", async ({
  page,
  request,
}) => {
  // Preferences opens at 720×520 (src-tauri/src/desktop.rs), and a first launch shows the guide there.
  await page.setViewportSize({ width: 720, height: 520 });
  await seedNewUser(request);
  await openPreferences(page);
  const inView = async (name: string | RegExp) =>
    await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });

  await expect(page.getByRole("heading", { name: "Welcome to Friendship Reminder" })).toBeVisible();
  await inView("Sign in with Apple");
  await inView("Not now");
  await page.getByRole("button", { name: "Not now" }).click();

  // What the app does with Contacts, before macOS asks.
  await expect(page.getByRole("heading", { name: "Who do you want to keep up with?" })).toBeVisible();
  await inView("Skip");
  await inView("Continue");
  await page.getByRole("button", { name: "Continue" }).click();

  // The list of contacts gives up height, not the buttons.
  await expect(page.getByRole("checkbox", { name: "Ana Torres" })).toBeVisible();
  await inView("Skip");
  await inView(/^Add/);
  await page.getByRole("checkbox", { name: "Ana Torres" }).check();
  await expect(page.getByRole("button", { name: "Add 1 person" })).toBeEnabled();
  await inView("Skip");
  await inView("Add 1 person");
  // The list still scrolls to everyone in it.
  await page.getByRole("checkbox").last().scrollIntoViewIfNeeded();
  await inView("Add 1 person");
  await page.getByRole("button", { name: "Add 1 person" }).click();

  await expect(page.getByRole("heading", { name: "You're set" })).toBeVisible();
  await inView("Done");
});
