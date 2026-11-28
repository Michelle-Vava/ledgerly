import { test as base, expect } from "@playwright/test";

/**
 * Every test fails if the browser logs an error or an uncaught exception,
 * including React hydration mismatches. Missing-resource noise from the dev
 * server is the only thing ignored.
 */
export const test = base.extend<{ browserErrors: string[] }>({
  browserErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (message) => {
        if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(`console: ${message.text()}`);
      });
      await use(errors);
      expect(errors, "the browser reported errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Accept the next confirm() dialog, e.g. "Delete this transaction?". */
export function acceptNextDialog(page: import("@playwright/test").Page): void {
  page.once("dialog", (dialog) => void dialog.accept());
}
