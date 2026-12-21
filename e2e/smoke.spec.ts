import { expect, test, type APIRequestContext } from "@playwright/test";

interface SeededOrder {
  orderId: string;
  display: string;
  token: string;
}

async function seedPaidOrder(request: APIRequestContext): Promise<SeededOrder> {
  const session = await (await request.post("/api/sessions")).json();
  await request.post(`/api/sessions/${session.sessionId}/cart/lines`, {
    data: { itemId: "yumburger", quantity: 7 },
  });
  const created = await (
    await request.post("/api/orders", {
      data: { sessionId: session.sessionId, orderType: "dine-in" },
      headers: { "Idempotency-Key": `e2e-${Date.now()}-${Math.random()}` },
    })
  ).json();
  const order = created.order;
  const paid = await request.post(`/api/orders/${order.orderId}/payments`, {
    data: {
      tenders: [{ method: "cash", amount: order.pricing.total }],
      expectedVersion: order.version,
    },
    headers: { "X-Actor-Role": "cashier", "X-Actor-Id": "e2e" },
  });
  expect(paid.ok()).toBeTruthy();
  return { orderId: order.orderId, display: order.orderNumberDisplay, token: created.token };
}

async function seedUnpaidOrder(request: APIRequestContext, quantity = 1): Promise<SeededOrder> {
  const session = await (await request.post("/api/sessions")).json();
  await request.post(`/api/sessions/${session.sessionId}/cart/lines`, {
    data: { itemId: "yumburger", quantity },
  });
  const created = await (
    await request.post("/api/orders", {
      data: { sessionId: session.sessionId, orderType: "dine-in" },
      headers: { "Idempotency-Key": `e2e-unpaid-${Date.now()}-${Math.random()}` },
    })
  ).json();
  return {
    orderId: created.order.orderId,
    display: created.order.orderNumberDisplay,
    token: created.token,
  };
}

test("kiosk places an order and shows the queue number", async ({ page }) => {
  await page.goto("/kiosk");
  await page.getByRole("button", { name: /1-pc\. Chickenjoy/ }).first().click();
  await page.getByRole("button", { name: /^Add / }).click();
  await page.getByRole("button", { name: "Open cart" }).click();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText("Queue number")).toBeVisible();
  await expect(page.getByText("Salamat! Your order is in.")).toBeVisible();
});

test("POS prepares, kitchen bumps, board shows ready", async ({ page, request }) => {
  const seeded = await seedPaidOrder(request);

  await page.goto("/pos");
  const card = page
    .locator("article")
    .filter({ hasText: `#${seeded.display}` })
    .filter({ hasText: "7× Yumburger" })
    .first();
  await expect(card).toBeVisible();
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/transitions") && response.ok()),
    card.getByRole("button", { name: "Start preparing" }).click(),
  ]);

  await page.goto("/kitchen");
  const kitchen = page
    .locator("article")
    .filter({ hasText: `#${seeded.display}` })
    .filter({ hasText: "7× Yumburger" })
    .first();
  await expect(kitchen).toBeVisible();
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/transitions") && response.ok()),
    kitchen.getByRole("button", { name: "Bump to ready" }).click(),
  ]);

  await page.goto("/board");
  await expect(page.getByText(`#${seeded.display}`).first()).toBeVisible();
});

test("staff sign-in shows the session", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Staff sign in" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("SIGNED IN")).toBeVisible();
  await expect(page.getByText("manager@jollibee.test", { exact: true })).toBeVisible();
});

test("manager report and shift pages render", async ({ page }) => {
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: "Daily sales report" })).toBeVisible();
  await expect(page.getByText("Payments")).toBeVisible();

  await page.goto("/admin/shifts");
  await expect(page.getByRole("heading", { name: "Shifts and cash" })).toBeVisible();

  await page.goto("/admin/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
});


test("phone order tracks on the status page", async ({ page }) => {
  await page.goto("/order?table=12");
  await page.getByRole("button", { name: /1-pc\. Chickenjoy/ }).first().click();
  await page.getByRole("button", { name: /^Add / }).click();
  await page.getByRole("button", { name: "Open cart" }).click();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText("Salamat! Your order is in.")).toBeVisible();
  await page.getByRole("link", { name: "Track this order" }).click();
  await expect(page.getByRole("heading", { name: /Order #/ })).toBeVisible();
  await expect(page.getByText("Dine in · Table 12", { exact: true })).toBeVisible();
  await expect(page.getByText("Please pay at the counter.", { exact: false })).toBeVisible();
});

test("chat orders, confirms and links to status", async ({ page }) => {
  await page.goto("/chat");
  const input = page.getByLabel("Message the assistant");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await input.fill("2 Yumburger");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("added 2 x Yumburger")).toBeVisible();
  await input.fill("checkout");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Confirm and place order" }).click();
  await expect(page.getByText(/Order #\d+ placed/)).toBeVisible();
  await page.getByRole("link", { name: "Track it" }).click();
  await expect(page.getByRole("heading", { name: /Order #/ })).toBeVisible();
});

test("POS takes a cash payment and shows the receipt", async ({ page, request }) => {
  const seeded = await seedUnpaidOrder(request, 4);
  await page.goto("/pos");
  const card = page
    .locator("article")
    .filter({ hasText: `#${seeded.display}` })
    .filter({ hasText: "4× Yumburger" })
    .first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Take payment" }).click();
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/payments") && response.ok()),
    page.getByRole("button", { name: "Confirm payment" }).click(),
  ]);
  await expect(page.getByRole("heading", { name: "Receipt" })).toBeVisible();
});

test("admin creates and archives a menu item", async ({ page }) => {
  const name = `E2E Item ${Date.now()}`;
  await page.goto("/admin");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Price (PHP)").fill("12.34");
  const create = page.getByRole("button", { name: "Create item" });
  await create.scrollIntoViewIfNeeded();
  await create.click();
  await page.getByLabel("Search menu").fill(name);
  await expect(page.getByRole("cell", { name })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Archive" }).first().click();
  await expect(page.getByRole("cell", { name })).toHaveCount(0);
});


test("manager creates staff, changes role and resets password", async ({ page }) => {
  const email = `e2e-${Date.now()}@jollibee.test`;
  await page.goto("/admin/staff");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Temporary password").fill("firstpass123");
  await page.getByLabel("Role", { exact: true }).selectOption("kitchen");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("cell", { name: email })).toBeVisible();

  await page.getByLabel(`Role for ${email}`).selectOption("cashier");
  await expect(page.getByText("Password reset", { exact: false })).toHaveCount(0);

  page.once("dialog", (dialog) => void dialog.accept("secondpass123"));
  const row = page.locator("tr").filter({ hasText: email });
  await row.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText(`Password reset for ${email}`)).toBeVisible();

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("secondpass123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("SIGNED IN")).toBeVisible();
});


test("kiosk voice AI previews and adds to the same cart", async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = true;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "1 Yumburger" } }],
          });
        }, 50);
      }
      stop() {}
      abort() {}
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FakeRecognition;
  });

  await page.goto("/kiosk");
  await page.getByRole("button", { name: "Open Jollibee AI" }).click();
  await page.getByRole("button", { name: "Start speaking" }).click();
  await expect(page.getByText("1 × Yumburger")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Jollibee AI", exact: true })).toHaveCount(0, {
    timeout: 8000,
  });
  await expect(page.getByRole("button", { name: "Open cart" })).toBeEnabled();
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.locator("aside").getByText("Yumburger", { exact: true })).toBeVisible();
});
