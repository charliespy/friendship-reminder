import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openPreferences, seed, setUpdate } from "./helpers";

test("General says the version is the latest after Check Now, and can stop checking on its own", async ({
  page,
  request,
}) => {
  await seed(request);
  await openPreferences(page, "General");
  const updates = page.locator(".setting-group").filter({ has: page.getByRole("heading", { name: "Updates" }) });
  await expect(updates.getByTestId("update-status")).toContainText(
    `This is Friendship Reminder ${JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version}.`,
  );
  await updates.getByRole("button", { name: "Check Now" }).click();
  await expect(updates.getByTestId("update-status")).toContainText("is the latest version. Checked just now.");

  const auto = updates.getByLabel(/Check for updates automatically/);
  await expect(auto).toBeChecked();
  await auto.click();
  await expect(auto).not.toBeChecked();
  // Kept (on this device), as the window shows it again.
  await page.reload();
  await page.getByRole("tab", { name: "General" }).click();
  await expect(page.getByLabel(/Check for updates automatically/)).not.toBeChecked();
});

test("a new version shows in the menu bar list and in General, ready to install", async ({ page, request }) => {
  await seed(request);
  await setUpdate(request, "9.0.0");
  await page.goto("/");
  const line = page.locator(".update-line");
  await expect(line).toContainText("Version 9.0.0 is ready");
  await line.getByRole("button", { name: "Install and Restart" }).click();
  await expect(line).toContainText("Installing version 9.0.0…");

  await setUpdate(request, "9.0.0");
  await openPreferences(page, "General");
  await expect(page.getByTestId("update-status")).toContainText("Version 9.0.0 is ready to install.");
  await expect(page.getByRole("button", { name: "Install and Restart" })).toBeVisible();
});

// The colour's alpha (1 when it has none): rgb(…) / rgba(…, a) / color(srgb … / a).
const alpha = (color: string) => {
  const m = /[,/]\s*([\d.]+)\)$/.exec(color);
  return m && !color.startsWith("rgb(") ? Number(m[1]) : 1;
};

test("General's Install and Restart looks unavailable while installing", async ({ page, request }) => {
  await seed(request);
  await setUpdate(request, "9.0.0");
  await openPreferences(page, "General");
  const button = page.getByRole("button", { name: "Install and Restart" });
  await expect(button).toHaveCSS("opacity", "1");
  await button.click();
  await expect(page.getByTestId("update-status")).toContainText("Installing version 9.0.0…");
  // Busy, it says so (aria-disabled) rather than turning off; it looks it, as a disabled one does.
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveCSS("opacity", "0.4");
});

test("pressed from the keyboard, the busy button keeps focus and a clear focus ring", async ({ page, request }) => {
  await seed(request);
  await setUpdate(request, "9.0.0");
  await openPreferences(page, "General");
  const button = page.getByRole("button", { name: "Install and Restart" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("update-status")).toContainText("Installing version 9.0.0…");
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toBeFocused();
  expect(await button.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  // The ring isn't faded with the button: only the fill and the text are.
  await expect(button).toHaveCSS("opacity", "1");
  await expect(button).toHaveCSS("outline-style", "solid");
  const look = await button.evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, text: style.color };
  });
  expect(alpha(look.background)).toBeLessThan(1);
  expect(alpha(look.text)).toBeLessThan(1);
});
