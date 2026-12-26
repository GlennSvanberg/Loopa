import { describe, expect, it } from "vitest";
import {
  createGame,
  forcePlayer,
  setPlayerAngle,
  tickGame,
} from "../shared/engine";
import { countOwned, idx, paintDisk, rasterLine } from "../shared/grid";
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

function makeGame(size = 96, rosterSize = 2): GameState {
  const roster = [
    { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
    { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    { id: 3, name: "Cy", color: "#7bd389", isBot: false },
    { id: 4, name: "Dee", color: "#ffe14a", isBot: false },
  ].slice(0, rosterSize);
  return createGame(settings, roster, {
    gridSize: size,
    seed: 9,
    arenaShape: circleArenaShape(size / 2, size / 2, size / 2 - 1.6),
  });
}

function countComponents(game: GameState, owner: number): number[] {
  const seen = new Uint8Array(game.territory.length);
  const sizes: number[] = [];
  for (let i = 0; i < game.territory.length; i++) {
    if (game.territory[i] !== owner || seen[i]) continue;
    let size = 0;
    const queue = [i];
    seen[i] = 1;
    while (queue.length) {
      const cell = queue.pop()!;
      size++;
      const x = cell % game.size;
      const y = Math.floor(cell / game.size);
      const neighbors: Array<[number, number]> = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ];
      for (const [nx, ny] of neighbors) {
        if (nx < 0 || ny < 0 || nx >= game.size || ny >= game.size) continue;
        const ni = idx(game.size, nx, ny);
        if (!seen[ni] && game.territory[ni] === owner) {
          seen[ni] = 1;
          queue.push(ni);
        }
      }
    }
    sizes.push(size);
  }
  return sizes;
}

function expectSingleIsland(game: GameState, owner: number) {
  const owned = countOwned(game.territory, owner);
  const sizes = countComponents(game, owner);
  if (owned === 0) {
    expect(sizes).toEqual([]);
    return;
  }
  expect(sizes.length).toBe(1);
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

function paintRect(
  game: GameState,
  owner: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      game.territory[idx(game.size, x, y)] = owner;
    }
  }
}

function layTrail(game: GameState, playerId: number, cells: Array<[number, number]>): number[] {
  const trail: number[] = [];
  for (const [x, y] of cells) {
    const cell = idx(game.size, x, y);
    if (game.territory[cell] === playerId) continue;
    game.trailOwner[cell] = playerId;
    trail.push(cell);
  }
  return trail;
}

function closePaintedLoop(game: GameState, playerId: number, homeX: number, homeY: number) {
  const p = game.players.find((pl) => pl.id === playerId)!;
  const trail = [...p.trail];
  const trailPath = p.trailPath.map((pt) => ({ ...pt }));
  forcePlayer(game, playerId, homeX, homeY);
  p.trail = trail;
  p.trailPath = trailPath;
  for (const cell of trail) game.trailOwner[cell] = playerId;
  p.hasInput = true;
  p.outside = true;
  p.angle = Math.PI;
  p.targetAngle = Math.PI;
  for (let i = 0; i < 50; i++) {
    setPlayerAngle(game, playerId, Math.atan2(p.spawnY - p.y, p.spawnX - p.x));
    tickGame(game);
    if (!p.alive || !p.outside) break;
  }
}

describe("single-island territory", () => {
  it("turns a cut trail into one 4-connected bridge between killer and victim land", () => {
    const game = makeGame();
    game.territory.fill(0);
    paintDisk(game.territory, game.size, 1, 24.5, 48.5, 6, game.arenaCx, game.arenaCy, game.arenaRadius);
    paintDisk(game.territory, game.size, 2, 72.5, 48.5, 6, game.arenaCx, game.arenaCy, game.arenaRadius);
    forcePlayer(game, 1, 24.5, 48.5);
    forcePlayer(game, 2, 72.5, 48.5);
    game.players[0].hasInput = true;
    game.players[1].hasInput = true;
    game.players[0].spawnX = 24.5;
    game.players[0].spawnY = 48.5;
    game.players[1].spawnX = 72.5;
    game.players[1].spawnY = 48.5;

    for (let i = 0; i < 55; i++) {
      setPlayerAngle(game, 2, -Math.PI / 2);
      setPlayerAngle(game, 1, Math.atan2(game.players[0].spawnY - game.players[0].y, game.players[0].spawnX - game.players[0].x));
      tickGame(game);
    }
    expect(game.players[1].outside).toBe(true);
    expect(game.players[1].trail.length).toBeGreaterThan(4);

    const victimTrail = [...game.players[1].trail];
    const cutCell = victimTrail[Math.floor(victimTrail.length / 2)];
    const tx = (cutCell % game.size) + 0.5;
    const ty = Math.floor(cutCell / game.size) + 0.5;

    for (let i = 0; i < 500; i++) {
      if (!game.players[1].alive) break;
      game.players[1].hasInput = false;
      const hunter = game.players[0];
      setPlayerAngle(game, 1, Math.atan2(ty - hunter.y, tx - hunter.x));
      tickGame(game);
    }

    expect(game.players[1].alive).toBe(false);
    expect(game.killFeed[0]?.reason).toBe("cut");
    expect(countOwned(game.territory, 2)).toBe(0);
    for (const cell of victimTrail) {
      expect(game.territory[cell]).toBe(1);
      expect(game.trailOwner[cell]).toBe(0);
    }
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].trail).toEqual([]);
    expect(game.players[0].trailPath).toEqual([]);
    expect(game.players[0].outside).toBe(false);
    expectSingleIsland(game, 1);
    expect(game.territory[idx(game.size, 24, 48)]).toBe(1);
    expect(game.territory[idx(game.size, 72, 48)]).toBe(1);
  });

  it("transfers a sliced-off island to the cutter and leaves the victim on the island they occupy", () => {
    const game = makeGame();
    game.territory.fill(0);
    const slicer = game.players[0];
    const victim = game.players[1];

    paintDisk(game.territory, game.size, 1, 20.5, 48.5, 6, game.arenaCx, game.arenaCy, game.arenaRadius);
    paintRect(game, 2, 40, 32, 70, 64);
    forcePlayer(game, 2, 55.5, 38.5);
    victim.hasInput = false;
    victim.outside = false;
    victim.spawnX = 55.5;
    victim.spawnY = 38.5;

    const path = connectedPath([
      [26, 48],
      [72, 48],
      [72, 50],
      [26, 50],
      [24, 50],
    ]);
    const trail = layTrail(game, 1, path);
    forcePlayer(game, 1, 24.5, 50.5);
    slicer.trail = trail;
    slicer.trailPath = trail.map((cell) => ({
      x: (cell % game.size) + 0.5,
      y: Math.floor(cell / game.size) + 0.5,
    }));
    slicer.outside = true;
    slicer.hasInput = true;
    slicer.spawnX = 20.5;
    slicer.spawnY = 48.5;

    closePaintedLoop(game, 1, 24.5, 50.5);

    expect(slicer.alive).toBe(true);
    expect(victim.alive).toBe(true);
    expect(game.territory[idx(game.size, 55, 48)]).toBe(1);
    expect(game.territory[idx(game.size, 55, 38)]).toBe(2);
    expect(game.territory[idx(game.size, 55, 60)]).toBe(1);
    expectSingleIsland(game, 1);
    expectSingleIsland(game, 2);
    expect(countComponents(game, 2)[0]).toBeGreaterThan(100);
  });

  it("transfers both cut-off islands when a slice splits the victim into three", () => {
    const game = makeGame();
    game.territory.fill(0);
    const slicer = game.players[0];
    const victim = game.players[1];

    paintDisk(game.territory, game.size, 1, 16.5, 48.5, 5, game.arenaCx, game.arenaCy, game.arenaRadius);
    paintRect(game, 2, 28, 32, 38, 46);
    paintRect(game, 2, 42, 32, 52, 46);
    paintRect(game, 2, 56, 32, 66, 46);
    game.territory[idx(game.size, 39, 46)] = 2;
    game.territory[idx(game.size, 39, 47)] = 2;
    game.territory[idx(game.size, 39, 48)] = 2;
    game.territory[idx(game.size, 40, 48)] = 2;
    game.territory[idx(game.size, 41, 48)] = 2;
    game.territory[idx(game.size, 41, 47)] = 2;
    game.territory[idx(game.size, 41, 46)] = 2;
    game.territory[idx(game.size, 53, 46)] = 2;
    game.territory[idx(game.size, 53, 47)] = 2;
    game.territory[idx(game.size, 53, 48)] = 2;
    game.territory[idx(game.size, 54, 48)] = 2;
    game.territory[idx(game.size, 55, 48)] = 2;
    game.territory[idx(game.size, 55, 47)] = 2;
    game.territory[idx(game.size, 55, 46)] = 2;

    forcePlayer(game, 2, 33.5, 38.5);
    victim.hasInput = false;
    victim.outside = false;

    expect(countComponents(game, 2).length).toBe(1);

    const path = connectedPath([
      [21, 48],
      [70, 48],
      [70, 50],
      [21, 50],
      [19, 50],
    ]);
    const trail = layTrail(game, 1, path);
    forcePlayer(game, 1, 19.5, 50.5);
    slicer.trail = trail;
    slicer.trailPath = trail.map((cell) => ({
      x: (cell % game.size) + 0.5,
      y: Math.floor(cell / game.size) + 0.5,
    }));
    slicer.outside = true;
    slicer.hasInput = true;
    slicer.spawnX = 16.5;
    slicer.spawnY = 48.5;

    closePaintedLoop(game, 1, 19.5, 50.5);

    expect(slicer.alive).toBe(true);
    expect(victim.alive).toBe(true);
    expect(game.territory[idx(game.size, 33, 38)]).toBe(2);
    expect(game.territory[idx(game.size, 47, 38)]).toBe(1);
    expect(game.territory[idx(game.size, 61, 38)]).toBe(1);
    expectSingleIsland(game, 1);
    expectSingleIsland(game, 2);
  });

  it("keeps a victim trail anchored to the island next to the trail start", () => {
    const game = makeGame();
    game.territory.fill(0);
    paintDisk(game.territory, game.size, 1, 16.5, 48.5, 5, game.arenaCx, game.arenaCy, game.arenaRadius);
    paintRect(game, 2, 36, 30, 50, 42);
    paintRect(game, 2, 36, 54, 50, 66);
    for (let y = 43; y <= 53; y++) game.territory[idx(game.size, 43, y)] = 2;

    const victim = game.players[1];
    forcePlayer(game, 2, 43.5, 28.5);
    victim.hasInput = false;
    const exit = idx(game.size, 43, 30);
    const outward = [idx(game.size, 43, 29), idx(game.size, 43, 28)];
    victim.trail = outward;
    victim.trailPath = [
      { x: 43.5, y: 29.5 },
      { x: 43.5, y: 28.5 },
    ];
    victim.outside = true;
    for (const cell of outward) game.trailOwner[cell] = 2;
    expect(game.territory[exit]).toBe(2);

    const slicer = game.players[0];
    const path = connectedPath([
      [21, 48],
      [54, 48],
      [54, 50],
      [21, 50],
      [19, 50],
    ]);
    const trail = layTrail(game, 1, path);
    forcePlayer(game, 1, 19.5, 50.5);
    slicer.trail = trail;
    slicer.trailPath = trail.map((cell) => ({
      x: (cell % game.size) + 0.5,
      y: Math.floor(cell / game.size) + 0.5,
    }));
    slicer.outside = true;
    slicer.hasInput = true;
    slicer.spawnX = 16.5;
    slicer.spawnY = 48.5;

    closePaintedLoop(game, 1, 19.5, 50.5);

    expect(victim.alive).toBe(true);
    expect(game.territory[idx(game.size, 43, 36)]).toBe(2);
    expect(game.territory[idx(game.size, 43, 60)]).toBe(1);
    expect(victim.trail.length).toBeGreaterThan(0);
    expectSingleIsland(game, 2);
    expectSingleIsland(game, 1);
  });

  it("enforces a single island after respawn paint splits another player", () => {
    const game = makeGame();
    game.territory.fill(0);
    paintDisk(game.territory, game.size, 2, 16.5, 48.5, 6, game.arenaCx, game.arenaCy, game.arenaRadius);
    paintRect(game, 2, 16, 46, 80, 50);
    paintDisk(game.territory, game.size, 2, 80.5, 48.5, 6, game.arenaCx, game.arenaCy, game.arenaRadius);
    forcePlayer(game, 2, 16.5, 48.5);
    game.players[1].hasInput = false;
    game.players[1].outside = false;

    const dead = game.players[0];
    dead.alive = false;
    dead.respawnAtTick = game.tick + 1;
    dead.deathReason = "self";
    game.rng = () => 0;

    tickGame(game);

    expect(dead.alive).toBe(true);
    expect(game.players[1].alive).toBe(true);
    expect(game.territory[idx(game.size, 16, 48)]).toBe(2);
    expectSingleIsland(game, 1);
    expectSingleIsland(game, 2);
    const rightOwner = game.territory[idx(game.size, 80, 48)];
    expect(rightOwner === 0 || rightOwner === 1).toBe(true);
  });

  it("never leaves a living player with two islands during a multi-bot match", () => {
    const game = createGame(
      { ...settings, speed: "fast", botDifficulty: "mean", durationSec: 40 },
      [
        { id: 1, name: "A", color: "#ff4d6d", isBot: true },
        { id: 2, name: "B", color: "#3a86ff", isBot: true },
        { id: 3, name: "C", color: "#7bd389", isBot: true },
        { id: 4, name: "D", color: "#ffe14a", isBot: true },
      ],
      { gridSize: 96, seed: 21, arenaShape: circleArenaShape(48, 48, 46.4) },
    );

    for (let t = 0; t < 900; t++) {
      tickGame(game);
      for (const p of game.players) {
        if (!p.alive) continue;
        const owned = countOwned(game.territory, p.id);
        if (owned === 0) continue;
        expect(countComponents(game, p.id).length).toBe(1);
      }
    }
  });
});
