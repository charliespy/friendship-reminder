import { devices, expect, test } from "@playwright/test";
import { SAMPLE, answerDone, seed, setNotificationAccess } from "./helpers";

// The iPhone app's page, at an iPhone's size.
test.use({ viewport: devices["iPhone 15 Pro"].viewport, hasTouch: true });

test("Today lists who's due, and Done there moves them on", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  await page.goto("/phone.html");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Today, 3 due" })).toBeVisible();
  await expect(page.getByTestId("due-person")).toHaveCount(3);
  await page.getByRole("button", { name: "Mark Maya Chen as done" }).click();
  await answerDone(page, "Today");
  await expect(page.getByTestId("due-person")).toHaveCount(2);
  await expect(page.getByRole("tab", { name: "Today, 2 due" })).toBeVisible();
});

test("a person added in People shows up in Today", async ({ page, request }) => {
  await seed(request);
  await page.goto("/phone.html");
  await expect(
    page.getByText("Add the people you want to keep up with, and Friendship Reminder will remind you when it's time."),
  ).toBeVisible();
  await page.getByRole("tab", { name: "People" }).click();
  await page.getByRole("button", { name: "Add by name" }).click();
  const form = page.getByRole("form", { name: "Add person" });
  await form.getByLabel("Name").fill("Ana Torres");
  await form.getByLabel("Last in touch").fill("2024-01-15");
  await form.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByTestId("person-row")).toContainText("Ana Torres");
  await page.getByRole("tab", { name: /Today/ }).click();
  await expect(page.getByTestId("due-person")).toContainText("Missed Nov 14 · next Nov 21");
  // The tab bar stays on screen, over the page.
  await expect(page.getByRole("tab", { name: "Settings" })).toBeInViewport();
});

test("long names in People are cut short and keep their tag", async ({ page, request }) => {
  const names = ["Maya Chen", "Christopher Montgomery", "Alexandra Papadopoulos", "Oluwaseun Adebayo-Williams"];
  await seed(request, { people: names.map((name) => ({ name, frequencyDays: 30, lastConnected: "2026-10-10" })) });
  await page.goto("/phone.html");
  await page.getByRole("tab", { name: "People" }).click();
  const rows = page.getByTestId("person-row");
  await expect(rows).toHaveCount(names.length);
  // The long names really are too long to fit, so they are cut short.
  const cut = await rows
    .locator(".person-name-text")
    .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length);
  expect(cut).toBe(names.length - 1);
  for (const row of await rows.all()) {
    const name = row.locator(".person-name");
    const tag = name.locator(".tag");
    await expect(tag).toHaveText("Missed");
    const nameBox = (await name.boundingBox())!;
    const tagBox = (await tag.boundingBox())!;
    // The whole tag lies inside the name's box, which cuts off whatever overflows it.
    expect(tagBox.x).toBeGreaterThanOrEqual(nameBox.x);
    expect(tagBox.x + tagBox.width).toBeLessThanOrEqual(nameBox.x + nameBox.width + 0.5);
  }
});

test("People's Select and + buttons line up with the list's right edge", async ({ page, request }) => {
  await seed(request, { people: SAMPLE });
  for (const width of [393, 430]) {
    await page.setViewportSize({ width, height: 852 });
    await page.goto("/phone.html");
    await page.getByRole("tab", { name: "People" }).click();
    const list = (await page.locator(".people-list").boundingBox())!;
    const right = list.x + list.width;
    const add = (await page.locator("#add-person").boundingBox())!;
    expect(Math.abs(add.x + add.width - right)).toBeLessThanOrEqual(1);
    // In Select mode, Done takes the + button's place at the edge.
    await page.getByRole("button", { name: "Select" }).click();
    const done = (await page.getByRole("button", { name: "Done", exact: true }).boundingBox())!;
    expect(Math.abs(done.x + done.width - right)).toBeLessThanOrEqual(1);
  }
});

test("Settings has no Open at login on the phone", async ({ page, request }) => {
  await seed(request);
  await page.goto("/phone.html");
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByText("Send a notification")).toBeVisible();
  await expect(page.getByText("Open at login")).toHaveCount(0);
});

test("iOS is asked about notifications only when they are turned on, not at launch", async ({ page, request }) => {
  // Nobody in the list yet: nothing to remind about, so no card.
  await seed(request);
  await setNotificationAccess(request, "notAsked");
  await page.goto("/phone.html");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Get a notification on the day" })).toHaveCount(0);

  // With people, Today says what reminders are; "Not now" hides it until the app opens again.
  await seed(request, { people: SAMPLE });
  await setNotificationAccess(request, "notAsked");
  await page.reload();
  const card = page.getByRole("region", { name: "Get a notification on the day" });
  await expect(card).toBeVisible();
  // From the keyboard: the button goes away with the card, and focus goes to Today's heading.
  await card.getByRole("button", { name: "Not now" }).focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Today" })).toBeFocused();
  // Settings still offers it.
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);

  // Next launch: allowed, so no card.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(card).toHaveCount(0);

  // "Turn on notifications" on Today asks.
  await setNotificationAccess(request, "notAsked");
  await page.reload();
  await card.getByRole("button", { name: "Turn on notifications" }).focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Today" })).toBeFocused();

  // Refused in iOS: Settings says where to turn them on, with a way there.
  await setNotificationAccess(request, "denied");
  await page.reload();
  await expect(card).toHaveCount(0);
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByText(/Notifications are off for Friendship\. Turn them on in the Settings app/)).toBeVisible();
  await page.getByRole("button", { name: "Open Settings…" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Today's notifications card sits under who to reach out to, and stays away after a second Not now", async ({
  page,
  request,
}) => {
  await seed(request, { people: SAMPLE });
  await setNotificationAccess(request, "notAsked");
  await page.goto("/phone.html");
  const card = page.getByRole("region", { name: "Get a notification on the day" });
  await expect(card).toBeVisible();
  // Under "Reach out now", over "Coming up".
  const top = async (name: string) => (await page.getByRole("heading", { name }).boundingBox())!.y;
  const cardTop = (await card.boundingBox())!.y;
  expect(cardTop).toBeGreaterThan(await top("Reach out now"));
  expect(cardTop).toBeLessThan(await top("Coming up"));

  await card.getByRole("button", { name: "Not now" }).click();
  await page.reload();
  await card.getByRole("button", { name: "Not now" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(card).toHaveCount(0);
});
