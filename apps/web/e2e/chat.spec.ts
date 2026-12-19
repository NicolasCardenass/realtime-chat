import { expect, test, type Browser, type Page } from "@playwright/test";

const password = "correct horse battery";

async function signUp(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/register");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}.${Date.now()}@e2e.test`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Pick a room on the left")).toBeVisible();
  return page;
}

async function openRoom(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Rooms" })
    .getByRole("link", { name: `# ${name}` })
    .click();
  await expect(page.getByRole("heading", { name: `# ${name}` })).toBeVisible();
}

test("two users chat in real time with presence, typing and read receipts", async ({ browser }) => {
  const room = `e2e-${Date.now() % 100000}`;
  const ana = await signUp(browser, "Ana");
  const bruno = await signUp(browser, "Bruno");

  await ana.getByLabel("New room name").fill(room);
  await ana.getByRole("button", { name: "Add" }).click();
  await expect(ana.getByRole("heading", { name: `# ${room}` })).toBeVisible();

  await bruno.reload();
  await openRoom(bruno, room);
  await expect(ana.getByText("2 members · 2 online")).toBeVisible();

  // Typing indicator
  await bruno.getByLabel(`Message #${room}`).pressSequentially("Hi An", { delay: 30 });
  await expect(ana.getByText("Bruno is typing…")).toBeVisible();

  // Message delivery; sending clears the indicator
  await bruno.keyboard.type("a!");
  await bruno.keyboard.press("Enter");
  await expect(ana.getByText("Hi Ana!")).toBeVisible();
  await expect(ana.getByText("Bruno is typing…")).toBeHidden();

  // Read receipt
  await ana.getByLabel(`Message #${room}`).fill("Hello Bruno, welcome!");
  await ana.keyboard.press("Enter");
  await expect(bruno.getByText("Hello Bruno, welcome!")).toBeVisible();
  await expect(ana.getByText("Seen by Bruno")).toBeVisible();

  // Presence when leaving
  await bruno.context().close();
  await expect(ana.getByText("2 members · 1 online")).toBeVisible();
});

test("unread badges count messages in other rooms", async ({ browser }) => {
  const first = `e2e-a-${Date.now() % 100000}`;
  const second = `e2e-b-${Date.now() % 100000}`;
  const ana = await signUp(browser, "Carla");
  const bruno = await signUp(browser, "Davi");

  for (const name of [second, first]) {
    await ana.getByLabel("New room name").fill(name);
    await ana.getByRole("button", { name: "Add" }).click();
    await expect(ana.getByRole("heading", { name: `# ${name}` })).toBeVisible();
  }
  await bruno.reload();
  await openRoom(bruno, second);
  await openRoom(bruno, first);

  await openRoom(ana, second);
  await ana.getByLabel(`Message #${second}`).fill("Over here!");
  await ana.keyboard.press("Enter");

  const badge = bruno.getByRole("link", { name: new RegExp(`# ${second}.*1 unread`) });
  await expect(badge).toBeVisible();
  await openRoom(bruno, second);
  await expect(bruno.getByText("Over here!")).toBeVisible();
  await expect(bruno.getByRole("link", { name: new RegExp(`# ${second}.*unread`) })).toBeHidden();
});

test("history loads older messages while scrolling up", async ({ browser }) => {
  const room = `e2e-h-${Date.now() % 100000}`;
  const page = await signUp(browser, "Eva");
  await page.getByLabel("New room name").fill(room);
  await page.getByRole("button", { name: "Add" }).click();
  const composer = page.getByLabel(`Message #${room}`);
  for (let n = 1; n <= 60; n++) {
    await composer.fill(`Message number ${n}`);
    await composer.press("Enter");
  }
  await expect(page.getByText("Message number 60")).toBeVisible();
  await expect(page.getByText("Sending…")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("Message number 60")).toBeVisible();
  await expect(page.getByText("Message number 1", { exact: true })).toHaveCount(0);

  await page.getByTestId("message-list").evaluate((el) => (el.scrollTop = 0));
  await expect(page.getByText("Message number 1", { exact: true })).toBeVisible();
  await expect(page.getByText("This is the beginning of the room.")).toBeVisible();
});
