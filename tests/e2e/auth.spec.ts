import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// These tests manage their own sign-ins.
test.use({ storageState: { cookies: [], origins: [] } });

const PASSWORD = () => process.env.E2E_PASSWORD!;

async function submitSignIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/**
 * Signs in and waits until the app has actually let us in. Navigating away
 * before that would cancel the request that sets the session cookie.
 */
async function signIn(page: Page, email: string, password = PASSWORD()) {
  await submitSignIn(page, email, password);
  await expect(page).not.toHaveURL(/\/login/);
}

/** The sign-in error, not Next.js's (empty) route announcer, which is also an alert. */
const signInError = (page: Page) => page.getByRole("alert").filter({ hasText: /\S/ });

test("signed-out visitors are sent to sign in, then back where they were going", async ({ page }) => {
  await page.goto("/budgets");
  await expect(page).toHaveURL(/\/login\?next=%2Fbudgets/);
  await page.getByLabel("Email").fill("alex@example.com");
  await page.getByLabel("Password").fill(PASSWORD());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/budgets$/);
});

test("a wrong password is refused without saying which part was wrong", async ({ page }) => {
  await submitSignIn(page, "alex@example.com", "definitely-not-it");
  await expect(signInError(page)).toHaveText("That email and password don't match.");
  await submitSignIn(page, "nobody@example.com", "definitely-not-it");
  await expect(signInError(page)).toHaveText("That email and password don't match.");
});

test("exports refuse signed-out requests", async ({ request }) => {
  const response = await request.get("/api/export?format=json", { maxRedirects: 0 });
  expect([302, 307, 401]).toContain(response.status());
});

test("a viewer can look but not change anything", async ({ page }) => {
  await signIn(page, "jordan@example.com");
  await expect(page.getByText("View only: you can look, not change.")).toBeVisible();
  await page.goto("/transactions/new");
  await page.getByLabel("Paid to").fill("Viewer Attempt");
  await page.getByLabel("Amount (USD)").fill("5");
  await page.getByRole("button", { name: "Add transaction" }).click();
  await expect(page.getByRole("heading", { name: "You can’t make that change" })).toBeVisible();
  await page.goto("/transactions?q=Viewer%20Attempt");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
});

test("a new person gets their own empty household, invisible to others", async ({ page }) => {
  const email = `newcomer-${Date.now()}@example.com`;
  await page.goto("/signup");
  // exact: the password hint ("…not your name or email") also contains "your name".
  await page.getByLabel("Your name", { exact: true }).fill("Riley Newcomer");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("a-long-unique-passphrase");
  await page.getByLabel(/Name your household/).fill("Riley's flat");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Riley's flat/ })).toBeVisible();
  await page.goto("/accounts");
  await expect(page.getByRole("link", { name: "Everyday Checking" })).toHaveCount(0);
});

test("an owner invites someone, who joins with the role given", async ({ page, browser }) => {
  await signIn(page, "alex@example.com");
  await page.goto("/household");
  // The invite form's role picker, not the members' role pickers above it.
  const invite = page.getByRole("region", { name: "Invite" });
  await invite.getByLabel("Role").selectOption("viewer");
  await invite.getByRole("button", { name: "Create invite link" }).click();
  const link = await page.getByLabel("Invite link").inputValue();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{30,}$/);

  // Someone new opens the link in their own browser.
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await expect(guestPage.getByText(/Join Rivera–Lee household as viewer/)).toBeVisible();
  await guestPage.getByRole("link", { name: "Create an account to join" }).click();
  await guestPage.getByLabel("Your name", { exact: true }).fill("Casey Guest");
  await guestPage.getByLabel("Email", { exact: true }).fill(`guest-${Date.now()}@example.com`);
  await guestPage.getByLabel("Password", { exact: true }).fill("another-long-passphrase");
  await guestPage.getByRole("button", { name: "Create account" }).click();

  // They land in the shared household, with the demo data, as a viewer.
  await expect(guestPage.getByText("View only: you can look, not change.")).toBeVisible();
  await guestPage.goto("/accounts");
  await expect(guestPage.getByRole("link", { name: "Everyday Checking" })).toBeVisible();

  // The link works only once.
  await guestPage.goto(link);
  await expect(guestPage.getByText(/expired or was already used/)).toBeVisible();
  await guest.close();
});

test("switching households shows completely separate data", async ({ page }) => {
  await signIn(page, "alex@example.com");
  await page.goto("/household");
  await page.getByRole("listitem").filter({ hasText: "Alex's side business" }).getByRole("button", { name: "Switch" }).click();
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  await page.goto("/household");
  await page.getByRole("listitem").filter({ hasText: "Rivera–Lee household" }).getByRole("button", { name: "Switch" }).click();
  await expect(page.getByRole("region", { name: "Net worth" })).toBeVisible();
});

test("signing out ends the session", async ({ page }) => {
  await signIn(page, "sam@example.com");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/accounts");
  await expect(page).toHaveURL(/\/login/);
});
