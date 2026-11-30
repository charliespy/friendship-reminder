/** Which app the page is: the iPhone app's entry (src/entries/phone.tsx) marks the page. */
export function onPhone(): boolean {
  return document.documentElement.classList.contains("phone-app");
}
