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
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Loopa" })).toBeVisible();
  await shot(page, "loopa-home.png");

  await fillName(page, "Glenn");
  await page.getByTestId("solo-button").click();
  await expect(page.getByTestId("lobby")).toBeVisible();
  await page.getByTestId("start-game").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "loopa-lobby.png");

  await page.getByRole("button", { name: "0", exact: true }).click();
  await page.getByRole("button", { name: "3", exact: true }).click();
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("game-canvas")).toBeVisible();
  await page.keyboard.down("d");
  await page.waitForTimeout(380);
  await page.keyboard.up("d");
  await page.evaluate(() => {
    const snap = window.__loopa?.getSnapshot() as { arenaCx: number; arenaCy: number; players: Array<{ name: string; x: number; y: number }> };
    const me = snap.players.find((p) => p.name === "Glenn") ?? snap.players[0];
    window.__loopa?.setAngle(Math.atan2(snap.arenaCy - me.y, snap.arenaCx - me.x));
  });
  await page.waitForTimeout(280);
  await shot(page, "loopa-gameplay-desktop.png");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const snap = window.__loopa?.getSnapshot() as { players: Array<{ name: string; alive: boolean; pct: number }> } | undefined;
    const me = snap?.players.find((p) => p.name === "Glenn");
    return Boolean(me?.alive && me.pct > 0);
  });
  await shot(page, "loopa-gameplay-mobile.png");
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

  await expect(phone.getByTestId("joystick-mode")).toBeVisible();
  await shot(phone, "loopa-phone-joystick.png");

  const box = await phone.getByTestId("joystick").boundingBox();
  expect(box).toBeTruthy();
  await phone.touchscreen.tap(box!.x + box!.width * 0.8, box!.y + box!.height * 0.5);
  await phone.waitForTimeout(400);

  const tvSnap = await tv.evaluate(() => window.__loopa?.getSnapshot() as { players: unknown[] });
  expect(tvSnap.players.length).toBeGreaterThan(0);

  await tvCtx.close();
  await phoneCtx.close();
});
