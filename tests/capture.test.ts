import { describe, expect, it } from "vitest";
import { createGame, forcePlayer, playableRadius, setPlayerAngle, tickGame } from "../shared/engine";
import { captureLoop, countOwned, idx, isFourConnected, paintDisk, rasterLine } from "../shared/grid";
import { circleArenaShape } from "../shared/arena";
import type { GameState } from "../shared/engine";
import type { LobbySettings } from "../shared/types";

const settings: LobbySettings = {
  mode: "timed",
  durationSec: 120,
  arenaSize: "small",
  speed: "normal",
  botCount: 0,
  botDifficulty: "normal",
};

function makeGame(size = 96): GameState {
  return createGame(
    settings,
    [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: size, seed: 9, arenaShape: circleArenaShape(size / 2, size / 2, size / 2 - 1.6) },
  );
}

function placeWithHome(game: GameState, playerId: number, x: number, y: number) {
  const p = game.players.find((pl) => pl.id === playerId)!;
  for (let i = 0; i < game.territory.length; i++) {
    if (game.territory[i] === playerId) game.territory[i] = 0;
  }
  forcePlayer(game, playerId, x, y);
  p.spawnX = x;
  p.spawnY = y;
  p.hasInput = true;
  p.angle = 0;
  p.targetAngle = 0;
  p.outside = false;
  paintDisk(
    game.territory,
    game.size,
    playerId,
    x,
    y,
    game.homeRadius,
    game.arenaCx,
    game.arenaCy,
    game.arenaRadius,
  );
}

function driveTo(game: GameState, playerId: number, tx: number, ty: number, maxTicks = 900) {
  for (let i = 0; i < maxTicks; i++) {
    const p = game.players.find((pl) => pl.id === playerId)!;
    if (!p.alive) return;
    const dx = tx - p.x;
    const dy = ty - p.y;
    if (dx * dx + dy * dy < 0.85) return;
    setPlayerAngle(game, playerId, Math.atan2(dy, dx));
    const other = game.players.find((pl) => pl.id !== playerId);
    if (other?.alive) {
      setPlayerAngle(game, other.id, Math.atan2(other.spawnY - other.y, other.spawnX - other.x));
    }
    tickGame(game);
  }
}

function drivePath(game: GameState, playerId: number, points: Array<[number, number]>) {
  for (const [x, y] of points) driveTo(game, playerId, x, y);
}

function paintTrail(game: GameState, playerId: number, cells: Array<[number, number]>): number[] {
  const trail: number[] = [];
  for (const [x, y] of cells) {
    const cell = idx(game.size, x, y);
    game.trailOwner[cell] = playerId;
    trail.push(cell);
  }
  return trail;
}

function connectedPath(points: Array<[number, number]>): Array<[number, number]> {
  const connected: Array<[number, number]> = [];
  for (let i = 0; i < points.length - 1; i++) {
    for (const cell of rasterLine(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1])) {
      const last = connected[connected.length - 1];
      if (!last || last[0] !== cell[0] || last[1] !== cell[1]) connected.push(cell);
    }
  }
  return connected;
}

/** Mirrors engine `closeLoop` without the removed opponent-trail strip. */
function applyPlayerCloseLoop(game: GameState, playerId: number) {
  const p = game.players.find((pl) => pl.id === playerId)!;
  captureLoop(
    game.territory,
    game.trailOwner,
    game.size,
    p.id,
    p.trail,
    game.arenaCx,
    game.arenaCy,
    game.arenaRadius,
  );
  p.trail = [];
  p.trailPath = [];
  p.outside = false;
  game.territoryVersion++;
}

function appendTrail(game: GameState, p: GameState["players"][number], cells: Array<[number, number]>) {
  for (const [x, y] of cells) {
    const cell = idx(game.size, x, y);
    if (p.trail.includes(cell)) continue;
    game.trailOwner[cell] = p.id;
    p.trail.push(cell);
  }
}

describe("watertight capture", () => {
  it("rasterizes diagonal steps as a 4-connected path", () => {
    const cells = rasterLine(2, 2, 9, 8);
    expect(cells[0]).toEqual([2, 2]);
    expect(cells[cells.length - 1]).toEqual([9, 8]);
    expect(isFourConnected(cells)).toBe(true);
  });

  it("captures 100% of a diagonal loop", () => {
    const game = makeGame();
    placeWithHome(game, 1, 36, 48);
    placeWithHome(game, 2, 72, 48);
    const before = countOwned(game.territory, 1);
    drivePath(game, 1, [
      [50, 36],
      [62, 48],
      [50, 60],
      [36, 48],
    ]);
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].trail.length).toBe(0);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(before + 40);
    expect(game.territory[idx(game.size, 50, 48)]).toBe(1);
  });

  it("captures a large loop enclosing neutral and enemy territory", () => {
    const game = makeGame(112);
    placeWithHome(game, 1, 28, 56);
    placeWithHome(game, 2, 90, 56);
    paintDisk(game.territory, game.size, 2, 56, 56, 7, game.arenaCx, game.arenaCy, game.arenaRadius);
    const enemyBefore = countOwned(game.territory, 2);
    drivePath(game, 1, [
      [40, 38],
      [74, 38],
      [74, 74],
      [40, 74],
      [28, 56],
    ]);
    expect(game.players[0].alive).toBe(true);
    expect(game.territory[idx(game.size, 56, 56)]).toBe(1);
    expect(game.territory[idx(game.size, 50, 50)]).toBe(1);
    expect(countOwned(game.territory, 2)).toBeLessThan(enemyBefore);
  });

  it("captures a loop anchored against the arena wall", () => {
    const game = makeGame();
    const homeX = game.arenaCx - game.arenaRadius + game.homeRadius + 3;
    placeWithHome(game, 1, homeX, game.arenaCy);
    placeWithHome(game, 2, game.arenaCx + 16, game.arenaCy);
    const before = countOwned(game.territory, 1);
    const wallX = game.arenaCx - playableRadius(game.arenaRadius) + 0.2;
    drivePath(game, 1, [
      [wallX, game.arenaCy],
      [wallX, game.arenaCy + 14],
      [homeX, game.arenaCy + 14],
      [homeX, game.arenaCy],
    ]);
    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(before + 20);
    expect(game.territory[idx(game.size, Math.floor(wallX + 4), Math.floor(game.arenaCy + 7))]).toBe(1);
  });

  it("fills every enclosed cell after converting a painted diagonal trail", () => {
    const game = makeGame(64);
    game.territory.fill(0);
    const home = idx(game.size, 20, 32);
    game.territory[home] = 1;
    const raw: Array<[number, number]> = [];
    for (let i = 0; i <= 8; i++) raw.push([20 + i, 32 - i]);
    for (let i = 1; i <= 8; i++) raw.push([28 + i, 24 + i]);
    for (let i = 1; i <= 8; i++) raw.push([36 - i, 32 + i]);
    for (let i = 1; i <= 8; i++) raw.push([28 - i, 40 - i]);
    const connected: Array<[number, number]> = [];
    for (let i = 0; i < raw.length - 1; i++) {
      const segment = rasterLine(raw[i][0], raw[i][1], raw[i + 1][0], raw[i + 1][1]);
      for (const cell of segment) {
        const last = connected[connected.length - 1];
        if (!last || last[0] !== cell[0] || last[1] !== cell[1]) connected.push(cell);
      }
    }
    expect(isFourConnected(connected)).toBe(true);
    const trail = paintTrail(game, 1, connected);
    captureLoop(
      game.territory,
      game.trailOwner,
      game.size,
      1,
      trail,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );
    expect(game.territory[idx(game.size, 28, 32)]).toBe(1);
    expect(game.territory[idx(game.size, 28, 28)]).toBe(1);
    expect(game.territory[idx(game.size, 28, 36)]).toBe(1);
  });

  it("keeps an opponent trail when only part of their floor trail is captured", () => {
    const game = makeGame(64);
    game.territory.fill(0);
    const pA = game.players.find((pl) => pl.id === 1)!;
    const pB = game.players.find((pl) => pl.id === 2)!;

    paintDisk(
      game.territory,
      game.size,
      1,
      8.5,
      36.5,
      game.homeRadius,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );
    paintDisk(
      game.territory,
      game.size,
      2,
      36.5,
      36.5,
      game.homeRadius,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );
    const enemyBefore = countOwned(game.territory, 2);

    const aTrail = paintTrail(
      game,
      1,
      connectedPath([
        [12, 36],
        [40, 36],
      ]),
    );
    pA.outside = true;
    pA.trail = [...aTrail];
    const covered = [idx(game.size, 24, 36), idx(game.size, 25, 36), idx(game.size, 26, 36)];

    const bLoop = connectedPath([
      [22, 34],
      [28, 34],
      [28, 38],
      [22, 38],
      [22, 34],
    ]);
    pB.trail = paintTrail(game, 2, bLoop);
    applyPlayerCloseLoop(game, 2);

    expect(pA.trail).toEqual(aTrail);
    for (const cell of covered) {
      expect(game.territory[cell]).toBe(2);
      expect(game.trailOwner[cell]).toBe(1);
    }

    appendTrail(
      game,
      pA,
      connectedPath([
        [40, 36],
        [40, 44],
        [10, 44],
        [10, 36],
        [8, 36],
      ]),
    );
    applyPlayerCloseLoop(game, 1);

    expect(countOwned(game.territory, 2)).toBeLessThan(enemyBefore);
    expect(game.territory[idx(game.size, 36, 36)]).toBe(1);
  });

  it("keeps an opponent trail when all of their exposed floor trail is captured", () => {
    const game = makeGame(64);
    game.territory.fill(0);
    const pA = game.players.find((pl) => pl.id === 1)!;
    const pB = game.players.find((pl) => pl.id === 2)!;

    paintDisk(
      game.territory,
      game.size,
      1,
      8.5,
      32.5,
      game.homeRadius,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );
    paintDisk(
      game.territory,
      game.size,
      2,
      26.5,
      32.5,
      game.homeRadius,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );

    const aTrail = paintTrail(
      game,
      1,
      connectedPath([
        [14, 32],
        [34, 32],
      ]),
    );
    pA.outside = true;
    pA.trail = [...aTrail];

    const bLoop = connectedPath([
      [12, 30],
      [36, 30],
      [36, 34],
      [12, 34],
      [12, 30],
    ]);
    pB.trail = paintTrail(game, 2, bLoop);
    applyPlayerCloseLoop(game, 2);
    const enemyAfterBFloorCapture = countOwned(game.territory, 2);

    expect(pA.trail).toEqual(aTrail);
    for (const cell of aTrail) {
      expect(game.territory[cell]).toBe(2);
      expect(game.trailOwner[cell]).toBe(1);
    }
    expect(countOwned(game.territory, 1)).toBeGreaterThan(0);

    appendTrail(
      game,
      pA,
      connectedPath([
        [34, 32],
        [34, 42],
        [10, 42],
        [10, 32],
        [8, 32],
      ]),
    );
    const areaBeforeAClose = countOwned(game.territory, 1);
    applyPlayerCloseLoop(game, 1);

    expect(pA.outside).toBe(false);
    expect(pA.trail.length).toBe(0);
    expect(countOwned(game.territory, 2)).toBeLessThan(enemyAfterBFloorCapture);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(areaBeforeAClose);
  });
});
