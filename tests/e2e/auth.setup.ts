import { expect, test as setup } from "@playwright/test";
import { ALEX_STATE } from "./constants";

/** Signs in once as Alex (an owner in the demo household) and saves the session for the other tests. */
setup("sign in as Alex", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("alex@example.com");
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.context().storageState({ path: ALEX_STATE });
});
