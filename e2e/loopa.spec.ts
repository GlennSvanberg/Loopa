import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";

async function shot(page: Page, name: string) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, name), fullPage: true });
}

async function fillName(page: Page, name: string) {
  await page.getByTestId("name-input").fill(name);
}

test("home and solo modes render", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Loopa" })).toBeVisible();
  await shot(page, "loopa-home.png");
  await shot(page, "loopa-glossy-home.png");

  await fillName(page, "Glenn");
  await page.getByTestId("solo-button").click();
  await expect(page.getByTestId("lobby")).toBeVisible();
  await page.getByTestId("start-game").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "loopa-lobby.png");

  await page.getByRole("button", { name: "0", exact: true }).click();
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("game-canvas")).toBeVisible();
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as { players?: unknown[] } | undefined;
    return Boolean(snap?.players?.length);
  });
  await page.evaluate(() => window.__loopa?.setAngle(0));
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as
      | { players: Array<{ name: string; outside: boolean; trailPath: Array<{ x: number; y: number }> }> }
      | undefined;
    const me = snap?.players.find((p) => p.name === "Glenn") ?? snap?.players[0];
    return Boolean(me?.outside && (me.trailPath?.length ?? 0) > 3);
  });
  const home = await page.evaluate(() => {
    const snap = window.__loopa?.getSnapshot() as {
      players: Array<{ name: string; trailPath: Array<{ x: number; y: number }> }>;
    };
    const me = snap.players.find((p) => p.name === "Glenn") ?? snap.players[0];
    return me.trailPath[0];
  });
  for (const heading of [0.7, 1.5, 2.3, 3.1]) {
    await page.evaluate((angle) => window.__loopa?.setAngle(angle), heading);
    await page.waitForTimeout(420);
  }
  await expect(page.getByTestId("leaderboard")).toBeVisible();
  await expect(page.getByTestId("timer")).toBeVisible();
  await expect(page.getByTestId("minimap")).toBeVisible();
  await expect(page.getByTestId("mute-button")).toBeVisible();
  await expect(page.getByTestId("timer")).not.toContainText("Ljud på");
  await shot(page, "loopa-gameplay-desktop.png");
  await shot(page, "loopa-glossy-gameplay-desktop.png");
  await shot(page, "loopa-hud-minimap-desktop.png");
  await shot(page, "loopa-v3-curved-desktop.png");
  await shot(page, "loopa-v4-trail-desktop.png");
  const framesBefore = await page.evaluate(() => window.__loopa?.frames ?? 0);
  await page.waitForTimeout(1000);
  const framesAfter = await page.evaluate(() => window.__loopa?.frames ?? 0);
  expect(framesAfter - framesBefore).toBeGreaterThan(40);

  await page.evaluate((target) => {
    const snap = window.__loopa?.getSnapshot() as {
      players: Array<{ name: string; x: number; y: number }>;
    };
    const me = snap.players.find((p) => p.name === "Glenn") ?? snap.players[0];
    window.__loopa?.setAngle(Math.atan2(target.y - me.y, target.x - me.x));
  }, home);
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as
      | { players: Array<{ name: string; outside: boolean; pct: number; alive: boolean }> }
      | undefined;
    const me = snap?.players.find((p) => p.name === "Glenn") ?? snap?.players[0];
    return Boolean(me?.alive && !me.outside);
  }, undefined, { timeout: 8000 });
  await shot(page, "loopa-v3-curved-desktop-closed.png");
  await shot(page, "loopa-v4-capture-desktop.png");
  await shot(page, "loopa-glossy-capture-desktop.png");

  await page.setViewportSize({ width: 412, height: 915 });
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    const vh =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--loopa-vh")) ||
      window.innerHeight;
    return Math.abs(rect.height - vh) < 2 && Math.abs(rect.bottom - vh) < 2;
  });
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as { players: Array<{ name: string; alive: boolean; pct: number }> } | undefined;
    const me = snap?.players.find((p) => p.name === "Glenn");
    return Boolean(me?.alive && me.pct > 0);
  });
  await expect(page.getByTestId("minimap")).toBeVisible();
  await shot(page, "loopa-gameplay-mobile.png");
  await shot(page, "loopa-glossy-gameplay-mobile.png");
  await shot(page, "loopa-hud-minimap-mobile.png");
  await shot(page, "loopa-v3-curved-mobile.png");
  await shot(page, "loopa-v4-trail-mobile.png");
  expect(errors).toEqual([]);
});

test("solo mid-loop shows continuous trail", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto("/solo");
  await page.getByRole("button", { name: "0", exact: true }).click();
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("game-canvas")).toBeVisible();
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as { players?: unknown[] } | undefined;
    return Boolean(snap?.players?.length);
  });
  await page.evaluate(() => window.__loopa?.setAngle(0));
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as
      | { players: Array<{ isBot: boolean; outside: boolean; trailPath: Array<{ x: number; y: number }> }> }
      | undefined;
    const me = snap?.players.find((p) => !p.isBot) ?? snap?.players[0];
    return Boolean(me?.outside && (me.trailPath?.length ?? 0) > 4);
  });
  for (const heading of [0.7, 1.5, 2.3, 3.1]) {
    await page.evaluate((angle) => window.__loopa?.setAngle(angle), heading);
    await page.waitForTimeout(420);
  }
  await shot(page, "loopa-v2-gameplay-desktop.png");
  await shot(page, "loopa-v3-curved-desktop.png");
  await shot(page, "loopa-v4-trail-desktop.png");
  const versionBefore = await page.evaluate(() => {
    const snap = window.__loopa?.getSnapshot() as { territoryVersion: number; players: Array<{ outside: boolean }> };
    return { version: snap.territoryVersion, outside: snap.players[0]?.outside };
  });
  await page.waitForTimeout(400);
  const versionAfter = await page.evaluate(() => {
    const snap = window.__loopa?.getSnapshot() as { territoryVersion: number };
    return snap.territoryVersion;
  });
  if (versionBefore.outside) expect(versionAfter).toBe(versionBefore.version);
  const framesBefore = await page.evaluate(() => window.__loopa?.frames ?? 0);
  await page.waitForTimeout(1000);
  const framesAfter = await page.evaluate(() => window.__loopa?.frames ?? 0);
  expect(framesAfter - framesBefore).toBeGreaterThan(40);
  expect(errors).toEqual([]);
});

test("solo elimination can start", async ({ page }) => {
  await page.goto("/solo");
  await page.getByRole("button", { name: "Eliminering" }).click();
  await page.getByRole("button", { name: "2", exact: true }).click();
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("game-canvas")).toBeVisible();
  await expect(page.getByTestId("timer")).toContainText("kvar");
});

test("two browsers share a room over websockets", async ({ browser }) => {
  const host = await browser.newContext();
  const guest = await browser.newContext();
  const a = await host.newPage();
  const b = await guest.newPage();

  await a.goto("/");
  await fillName(a, "Värd");
  await a.getByTestId("create-room").click();
  await expect(a.getByTestId("lobby")).toBeVisible();
  const code = (await a.getByRole("heading", { level: 2 }).innerText()).trim();
  expect(code).toMatch(/^[A-Z]{4}$/);

  await b.goto("/");
  await fillName(b, "Gäst");
  await b.getByTestId("join-code").fill(code);
  await b.getByTestId("join-room").click();
  await expect(b.getByTestId("lobby")).toBeVisible();
  await expect(a.getByTestId("player-list")).toContainText("Gäst");

  await a.getByRole("button", { name: "0", exact: true }).click();
  await a.getByTestId("start-game").click();
  await expect(a.getByTestId("game-canvas")).toBeVisible();
  await expect(b.getByTestId("game-canvas")).toBeVisible();

  await a.evaluate(() => {
    window.__loopa?.setAngle(0);
  });
  await b.evaluate(() => {
    window.__loopa?.setAngle(Math.PI);
  });
  await a.keyboard.down("d");
  await b.keyboard.down("a");
  await a.waitForTimeout(1200);
  await a.keyboard.up("d");
  await b.keyboard.up("a");

  const snapA = await a.evaluate(() => window.__loopa?.getSnapshot() as { players: Array<{ name: string; x: number }>; territoryVersion: number });
  const snapB = await b.evaluate(() => window.__loopa?.getSnapshot() as { players: Array<{ name: string; x: number }>; territoryVersion: number });
  expect(snapA.players.length).toBeGreaterThanOrEqual(2);
  expect(snapB.players.length).toBeGreaterThanOrEqual(2);
  expect(Math.abs(snapA.territoryVersion - snapB.territoryVersion)).toBeLessThan(8);

  await host.close();
  await guest.close();
});

test("shared TV mode with phone joystick", async ({ browser }) => {
  const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const host = await tvCtx.newPage();
  const tv = await tvCtx.newPage();
  const phone = await phoneCtx.newPage();

  await host.goto("/");
  await fillName(host, "Värd");
  await host.getByTestId("create-room").click();
  await expect(host.getByTestId("lobby")).toBeVisible();
  const code = (await host.getByRole("heading", { level: 2 }).innerText()).trim();

  await tv.goto(`/room/${code}/tv`);
  await expect(tv.getByTestId("tv-view")).toBeVisible();
  await expect(tv.getByTestId("qr-code")).toBeVisible();

  await host.getByRole("button", { name: "Delat TV-läge" }).click();
  await expect(host.getByTestId("open-tv")).toBeVisible();
  await host.getByTestId("open-tv").click();
  await host.getByRole("button", { name: "0", exact: true }).click();
  await host.getByRole("button", { name: "2", exact: true }).click();

  await phone.goto(`/room/${code}`);
  await expect(phone.getByTestId("lobby")).toBeVisible();

  await host.getByTestId("start-game").click();
  await expect(tv.getByTestId("game-canvas")).toBeVisible();
  await expect(tv.getByTestId("leaderboard")).toBeVisible();
  await expect(tv.getByTestId("tv-qr")).toBeVisible();
  await shot(tv, "loopa-tv-mode.png");
  await shot(tv, "loopa-v2-tv-mode.png");

  await expect(phone.getByTestId("joystick-mode")).toBeVisible();
  await shot(phone, "loopa-phone-joystick.png");
  await shot(phone, "loopa-v2-phone-joystick.png");

  const box = await phone.getByTestId("joystick").boundingBox();
  expect(box).toBeTruthy();
  await phone.touchscreen.tap(box!.x + box!.width * 0.8, box!.y + box!.height * 0.5);
  await phone.waitForTimeout(400);

  const tvSnap = await tv.evaluate(() => window.__loopa?.getSnapshot() as { players: unknown[] });
  expect(tvSnap.players.length).toBeGreaterThan(0);

  await phone.getByTestId("show-map").click();
  await expect(phone.getByTestId("game-canvas")).toBeVisible();
  await expect(phone.getByTestId("joystick-mode")).toHaveCount(0);

  await tvCtx.close();
  await phoneCtx.close();
});

test("normal multiplayer room keeps phone on live arena", async ({ browser }) => {
  const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const host = await hostCtx.newPage();
  const phone = await phoneCtx.newPage();

  await host.goto("/");
  await fillName(host, "Värd");
  await host.getByTestId("create-room").click();
  await expect(host.getByTestId("lobby")).toBeVisible();
  const code = (await host.getByRole("heading", { level: 2 }).innerText()).trim();

  await phone.goto(`/room/${code}`);
  await expect(phone.getByTestId("lobby")).toBeVisible();
  await phone.getByTestId("lobby-name").fill("Gäst");
  await expect(phone.getByRole("button", { name: "Delat TV-läge" })).toBeVisible();

  await host.getByRole("button", { name: "0", exact: true }).click();
  await host.getByTestId("start-game").click();

  await expect(phone.getByTestId("game-canvas")).toBeVisible();
  await expect(phone.getByTestId("joystick-mode")).toHaveCount(0);
  await expect(phone.getByTestId("leaderboard")).toBeVisible();
  await expect(phone.getByTestId("minimap")).toBeVisible();
  await phone.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as { players?: unknown[] } | undefined;
    return Boolean(snap?.players?.length);
  });

  const before = await phone.evaluate(() => {
    const snap = window.__loopa?.getSnapshot() as { players: Array<{ name: string; x: number; y: number }> };
    return snap.players.find((p) => p.name === "Gäst") ?? snap.players[0];
  });

  const canvas = phone.getByTestId("game-canvas");
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const startX = box!.x + box!.width * 0.5;
  const startY = box!.y + box!.height * 0.62;
  await phone.mouse.move(startX, startY);
  await phone.mouse.down();
  await phone.mouse.move(startX + 54, startY, { steps: 6 });
  await phone.waitForTimeout(280);
  const after = await phone.evaluate(() => {
    const snap = window.__loopa?.getSnapshot() as { players: Array<{ name: string; x: number; y: number; alive: boolean }> };
    return snap.players.find((p) => p.name === "Gäst") ?? snap.players[0];
  });
  await phone.mouse.move(startX + 70, startY - 36, { steps: 8 });
  await phone.waitForTimeout(220);
  await phone.mouse.move(startX + 48, startY - 78, { steps: 8 });
  await phone.waitForTimeout(280);
  await phone.mouse.up();
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(0.25);

  await shot(phone, "loopa-v2-gameplay-mobile-normal-room.png");
  await shot(phone, "loopa-v3-curved-mobile.png");
  await shot(phone, "loopa-v4-trail-mobile.png");

  await hostCtx.close();
  await phoneCtx.close();
});
