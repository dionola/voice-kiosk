import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * Live smoke tests: run against a deployed kiosk (BASE_URL). They place a few real orders on the
 * demo stack and cancel the unpaid ones afterwards.
 *
 * Staff credentials come from the environment (the demo accounts documented in docs/reference.md):
 *   SMOKE_CASHIER_EMAIL / SMOKE_CASHIER_PASSWORD   POS login check
 *   SMOKE_MANAGER_EMAIL / SMOKE_MANAGER_PASSWORD   used to cancel the test orders (optional)
 */
const created: { id: string; version: number }[] = [];
const cashier = { email: process.env.SMOKE_CASHIER_EMAIL, password: process.env.SMOKE_CASHIER_PASSWORD };
const manager = { email: process.env.SMOKE_MANAGER_EMAIL, password: process.env.SMOKE_MANAGER_PASSWORD };

async function placeOrder(request: APIRequestContext, itemId = "yumburger") {
  const session = await (await request.post("/v1/sessions")).json();
  const added = await request.post(`/v1/sessions/${session.sessionId}/cart/lines`, {
    data: { itemId, quantity: 1 },
  });
  expect(added.ok()).toBeTruthy();
  const response = await request.post("/v1/orders", {
    data: { sessionId: session.sessionId, orderType: "dine-in" },
    headers: { "Idempotency-Key": `smoke-${Date.now()}-${Math.random()}` },
  });
  expect(response.status()).toBe(201);
  const body = await response.json();
  created.push({ id: body.order.orderId, version: body.order.version });
  return body as { order: { orderId: string; orderNumberDisplay: string; version: number; pricing: { total: number } }; token: string };
}

test.afterAll(async ({ playwright }) => {
  if (!manager.email || !manager.password || created.length === 0) return;
  const api = await playwright.request.newContext({ baseURL: process.env.BASE_URL ?? "https://d17ylz2z7wbp2f.cloudfront.net" });
  const login = await api.post("/v1/auth/login", { data: { email: manager.email, password: manager.password } });
  if (!login.ok()) return;
  for (const order of created) {
    const current = await api.get(`/v1/orders/${order.id}/payments/verify`);
    if (!current.ok()) continue;
    const view = await current.json();
    if (view.paymentStatus !== "unpaid") continue; // paid orders need a refund flow; leave them
    await api.post(`/v1/orders/${order.id}/transitions`, {
      data: { event: "cancel", expectedVersion: view.version, reason: "live smoke test cleanup" },
    });
  }
  await api.dispose();
});

test("kiosk loads and menu images render", async ({ page }) => {
  await page.goto("/kiosk");
  await expect(page.getByPlaceholder("Search menu")).toBeVisible();
  const firstImage = page.locator("main img, [role=main] img, img").first();
  await expect(firstImage).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        Array.from(document.images).filter((image) => image.complete && image.naturalWidth > 0).length,
      ),
    )
    .toBeGreaterThan(3);
});

test("menu API is healthy and priced server side", async ({ request }) => {
  const menu = await (await request.get("/v1/menu")).json();
  expect(menu.currency).toBe("PHP");
  expect(menu.items.length).toBeGreaterThan(50);
});

test("add an item through the UI and place an order", async ({ page }) => {
  await page.goto("/kiosk");
  await page.getByPlaceholder("Search menu").fill("yumburger");
  await page.getByRole("button", { name: /^Yumburger/ }).first().click();
  const add = page.getByRole("button", { name: /^Add ₱/ });
  await expect(add).toBeVisible();
  await add.click();
  await page.getByLabel("Open cart").click();
  await expect(page.getByText("Yumburger").first()).toBeVisible();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText("Salamat! Your order is in.")).toBeVisible();
  const link = page.locator('a[href^="/status?order="]');
  const href = await link.first().getAttribute("href");
  const orderId = new URL(href ?? "", "http://x").searchParams.get("order");
  expect(orderId).toBeTruthy();
  created.push({ id: orderId as string, version: 1 });
});

test("text order through the agent adds the item to the cart", async ({ page }) => {
  await page.goto("/chat");
  await page.getByLabel("Message the assistant").fill("isang yumburger");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/1 × Yumburger/)).toBeVisible({ timeout: 40_000 });
});

test("QR pay page marks the order paid and the board shows it", async ({ page, request }) => {
  const { order, token } = await placeOrder(request);
  const qr = await (await request.post(`/v1/orders/${order.orderId}/payments/qr`)).json();
  expect(qr.qrImageUrl).toContain("data:image/svg+xml");
  const params = new URLSearchParams({
    order: order.orderId,
    intent: qr.intentId,
    amount: String(order.pricing.total),
    n: order.orderNumberDisplay,
  });
  await page.goto(`/pay/?${params}`);
  await page.getByRole("button", { name: /^Pay ₱/ }).click();
  await expect(page.getByText(/^Paid ₱/)).toBeVisible();
  const view = await (await request.get(`/v1/orders/${order.orderId}`, { params: { token } })).json();
  expect(view.paymentStatus).toBe("paid");
  // The board lists orders being prepared or ready, so the kitchen has to pick this one up first.
  test.skip(!cashier.email || !cashier.password, "SMOKE_CASHIER_* not set: board check needs staff");
  const login = await request.post("/v1/auth/login", { data: { email: cashier.email, password: cashier.password } });
  expect(login.ok()).toBeTruthy();
  let version = view.version as number;
  const step = async (event: string) => {
    const response = await request.post(`/v1/orders/${order.orderId}/transitions`, {
      data: { event, expectedVersion: version },
    });
    expect(response.ok(), `${event} -> ${response.status()}`).toBeTruthy();
    version = (await response.json()).order.version;
  };
  await step("start_preparing");
  await page.goto("/board");
  await expect(page.getByText(order.orderNumberDisplay).first()).toBeVisible({ timeout: 30_000 });
  // finish the order (kitchen/manager role) so the demo board does not keep a stale test number
  if (!manager.email || !manager.password) return;
  await request.post("/v1/auth/login", { data: { email: manager.email, password: manager.password } });
  await step("mark_ready");
  await step("mark_served");
  await step("complete");
});

test("cashier can sign in and the POS lists orders", async ({ page }) => {
  test.skip(!cashier.email || !cashier.password, "SMOKE_CASHIER_* not set");
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(cashier.email as string);
  await page.locator('input[type="password"]').fill(cashier.password as string);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByText(cashier.email as string)).toBeVisible();
  await page.goto("/pos");
  await expect(page.getByText(/New orders|Orders|Counter/i).first()).toBeVisible();
});

test("voice route is reachable and rejects unsupported languages", async ({ request }) => {
  const empty = await request.post("/v1/voice/transcribe?lang=tl-PH", {
    data: Buffer.alloc(100),
    headers: { "Content-Type": "application/octet-stream" },
  });
  expect(empty.status()).toBe(200);
  expect((await empty.json()).text).toBe("");
  const bad = await request.post("/v1/voice/transcribe?lang=xx-XX", {
    data: Buffer.alloc(100),
    headers: { "Content-Type": "application/octet-stream" },
  });
  expect(bad.status()).toBe(422);
});
