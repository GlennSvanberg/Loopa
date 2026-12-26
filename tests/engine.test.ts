import { describe, expect, it } from "vitest";
import {
  arenaGridSize,
  createGame,
  tickGame,
  setPlayerAngle,
  forcePlayer,
  MAX_TURN_RATE,
  TICK_DT,
  playableRadius,
  snapshotGame,
  turnRateForSpeed,
} from "../shared/engine";
import { circleArenaShape } from "../shared/arena";
import { countOwned, encodeRle, idx, isFourConnected, paintDisk } from "../shared/grid";
import type { GameState } from "../shared/engine";
import type { LobbySettings } from "../shared/types";

const baseSettings: LobbySettings = {
  mode: "timed",
  durationSec: 120,
  arenaSize: "small",
  speed: "normal",
  botCount: 0,
  botDifficulty: "normal",
};

function makeGame(overrides: Partial<LobbySettings> = {}, size = 96) {
  return createGame(
    { ...baseSettings, ...overrides },
    [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: size, seed: 1, arenaShape: circleArenaShape(size / 2, size / 2, size / 2 - 1.6) },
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
  p.outside = false;
  p.angle = Math.atan2(game.arenaCy - y, game.arenaCx - x);
  p.targetAngle = p.angle;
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

function steerIdleHome(game: GameState, exceptId: number) {
  for (const p of game.players) {
    if (p.id === exceptId || !p.alive) continue;
    setPlayerAngle(game, p.id, Math.atan2(p.spawnY - p.y, p.spawnX - p.x));
  }
}

function driveTo(game: GameState, playerId: number, tx: number, ty: number, maxTicks = 800) {
  for (let i = 0; i < maxTicks; i++) {
    const p = game.players.find((pl) => pl.id === playerId)!;
    if (!p.alive) return;
    const dx = tx - p.x;
    const dy = ty - p.y;
    if (dx * dx + dy * dy < 0.85) return;
    setPlayerAngle(game, playerId, Math.atan2(dy, dx));
    steerIdleHome(game, playerId);
    tickGame(game);
  }
}

function drivePath(game: GameState, playerId: number, points: Array<[number, number]>) {
  for (const [x, y] of points) driveTo(game, playerId, x, y);
}

describe("smooth steering", () => {
  it("turns toward targetAngle gradually instead of snapping 90 degrees in one tick", () => {
    const game = makeGame();
    const p = game.players[0];
    p.angle = 0;
    p.targetAngle = 0;
    p.hasInput = true;
    setPlayerAngle(game, 1, Math.PI / 2);
    expect(p.targetAngle).toBeCloseTo(Math.PI / 2, 5);
    expect(p.angle).toBe(0);

    tickGame(game);
    const maxStep = turnRateForSpeed(game.speed) * TICK_DT;
    expect(Math.abs(p.angle)).toBeGreaterThan(0.05);
    expect(Math.abs(p.angle)).toBeLessThanOrEqual(maxStep + 1e-6);
    expect(Math.abs(p.angle)).toBeLessThan(Math.PI / 2 - 0.4);
    expect(Math.abs(p.angle)).toBeLessThan(MAX_TURN_RATE * TICK_DT + 0.05);
  });

  it("uses the default high-resolution arena grids", () => {
    expect(arenaGridSize("small")).toBe(144);
    expect(arenaGridSize("normal")).toBe(192);
    expect(arenaGridSize("large")).toBe(240);
    const game = createGame(
      { ...baseSettings, arenaSize: "normal" },
      [{ id: 1, name: "Ada", color: "#ff4d6d", isBot: false }],
      { seed: 4, arenaShape: circleArenaShape(96, 96, 94.4) },
    );
    expect(game.size).toBe(192);
    expect(game.homeRadius).toBeGreaterThanOrEqual(10);
  });
});

describe("territory capture", () => {
  it("starts each player with a circular home base", () => {
    const game = makeGame();
    const a = countOwned(game.territory, 1);
    const b = countOwned(game.territory, 2);
    expect(a).toBeGreaterThan(20);
    expect(b).toBeGreaterThan(20);
    expect(game.players[0].alive).toBe(true);
  });

  it("closes a loop and fills the enclosed area", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    const before = countOwned(game.territory, 1);

    drivePath(game, 1, [
      [52, 48],
      [52, 68],
      [32, 68],
      [32, 48],
    ]);

    const after = countOwned(game.territory, 1);
    expect(game.players[0].alive).toBe(true);
    expect(after).toBeGreaterThan(before + 30);
    expect(game.players[0].trail.length).toBe(0);
  });

  it("captures a loop on the production 192 grid", () => {
    const game = makeGame({ arenaSize: "normal" }, 192);
    placeWithHome(game, 1, 70, 96);
    placeWithHome(game, 2, 130, 96);
    const before = countOwned(game.territory, 1);
    drivePath(game, 1, [
      [96, 96],
      [96, 122],
      [70, 122],
      [70, 96],
    ]);
    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(before + 80);
    const rle = encodeRle(game.territory);
    expect(rle.length).toBeLessThan(game.territory.length);
  });

  it("steals enemy territory enclosed by a loop", () => {
    const game = makeGame({}, 112);
    placeWithHome(game, 1, 28, 56);
    placeWithHome(game, 2, 88, 56);
    paintDisk(game.territory, game.size, 2, 56, 56, 6, game.arenaCx, game.arenaCy, game.arenaRadius);

    const enemyBefore = countOwned(game.territory, 2);
    expect(game.territory[idx(game.size, 56, 56)]).toBe(2);

    drivePath(game, 1, [
      [40, 40],
      [72, 40],
      [72, 72],
      [40, 72],
      [28, 56],
    ]);

    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 2)).toBeLessThan(enemyBefore);
    expect(game.territory[idx(game.size, 56, 56)]).toBe(1);
  });

  it("does not fill area when the trail never returns home", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    const before = countOwned(game.territory, 1);
    drivePath(game, 1, [
      [50, 48],
      [50, 64],
    ]);
    expect(game.players[0].trail.length).toBeGreaterThan(0);
    expect(countOwned(game.territory, 1)).toBe(before);
  });
});

describe("collisions", () => {
  it("kills a player whose exposed trail is cut", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 32);
    placeWithHome(game, 2, 32, 64);
    const killerCellsBefore = countOwned(game.territory, 1);
    const victimCellsBefore = countOwned(game.territory, 2);
    driveTo(game, 2, 58, 64);
    expect(game.players[1].trail.length).toBeGreaterThan(2);

    const trailCell = game.players[1].trail[Math.floor(game.players[1].trail.length / 2)];
    const tx = (trailCell % game.size) + 0.5;
    const ty = Math.floor(trailCell / game.size) + 0.5;

    const hunt: Array<[number, number]> = [
      [32, 50],
      [tx, ty],
    ];
    for (const [hx, hy] of hunt) {
      for (let i = 0; i < 800; i++) {
        const hunter = game.players[0];
        const victim = game.players[1];
        if (!hunter.alive || !victim.alive) break;
        victim.hasInput = false;
        const dx = hx - hunter.x;
        const dy = hy - hunter.y;
        if (dx * dx + dy * dy < 0.2) break;
        setPlayerAngle(game, 1, Math.atan2(dy, dx));
        tickGame(game);
      }
    }
    for (let i = 0; i < 12 && game.players[1].alive && game.players[0].alive; i++) {
      game.players[1].hasInput = false;
      tickGame(game);
    }

    expect(game.players[1].alive).toBe(false);
    expect(countOwned(game.territory, 2)).toBe(0);
    expect(countOwned(game.territory, 1)).toBeGreaterThanOrEqual(
      killerCellsBefore + victimCellsBefore,
    );
    expect(game.killFeed.some((k) => k.victimId === 2 && k.reason === "cut")).toBe(true);
  });

  it("stays alive when crossing its own exposed trail", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    drivePath(game, 1, [
      [58, 48],
      [58, 78],
      [32, 78],
      [32, 62],
      [64, 62],
    ]);
    expect(game.players[0].alive).toBe(true);
    expect(game.killFeed.some((k) => k.victimId === 1 && k.reason === "self")).toBe(false);
    expect(game.players[0].deathReason).toBeNull();
  });

  it("keeps a player alive when driving straight into the arena wall", () => {
    const game = makeGame();
    placeWithHome(game, 1, 48, 48);
    placeWithHome(game, 2, 68, 48);
    setPlayerAngle(game, 1, Math.PI);
    const maxDist = playableRadius(game.arenaRadius);
    for (let i = 0; i < 800; i++) {
      steerIdleHome(game, 1);
      tickGame(game);
      const p = game.players[0];
      const dist = Math.hypot(p.x - game.arenaCx, p.y - game.arenaCy);
      expect(p.alive).toBe(true);
      expect(dist).toBeLessThanOrEqual(maxDist + 1e-6);
    }
    const p = game.players[0];
    expect(p.alive).toBe(true);
    expect(Math.hypot(p.x - game.arenaCx, p.y - game.arenaCy)).toBeGreaterThan(maxDist - 0.2);
    expect(p.trail.length).toBeGreaterThan(4);
    const trailCells = p.trail.map((cell) => [cell % game.size, Math.floor(cell / game.size)] as [number, number]);
    expect(isFourConnected(trailCells)).toBe(true);
    for (const [x, y] of trailCells) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(game.size);
      expect(y).toBeLessThan(game.size);
    }
    expect(game.killFeed.some((k) => k.victimId === 1)).toBe(false);
  });

  it("turns back from the wall and captures a wall-anchored loop", () => {
    const game = makeGame();
    placeWithHome(game, 1, 28, 48);
    placeWithHome(game, 2, 68, 48);
    const before = countOwned(game.territory, 1);
    const maxDist = playableRadius(game.arenaRadius);
    const wallX = game.arenaCx - maxDist + 0.15;

    driveTo(game, 1, wallX, 48, 900);
    expect(game.players[0].alive).toBe(true);
    drivePath(game, 1, [
      [wallX, 62],
      [28, 62],
      [28, 48],
    ]);

    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].trail.length).toBe(0);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(before + 20);
    expect(game.territory[idx(game.size, Math.floor(wallX + 5), 55)]).toBe(1);
  });
});

describe("edge boost", () => {
  function rideRim(game: GameState, ticks: number) {
    const maxDist = playableRadius(game.arenaRadius);
    for (let i = 0; i < ticks; i++) {
      const p = game.players[0];
      const rx = p.x - game.arenaCx;
      const ry = p.y - game.arenaCy;
      setPlayerAngle(game, 1, Math.atan2(rx, -ry));
      steerIdleHome(game, 1);
      tickGame(game);
      const dist = Math.hypot(p.x - game.arenaCx, p.y - game.arenaCy);
      expect(dist).toBeGreaterThan(maxDist - 1.6);
    }
  }

  it("ramps speed up to the cap while riding the circular rim", () => {
    const game = makeGame();
    placeWithHome(game, 1, 48, 48);
    placeWithHome(game, 2, 68, 48);
    const maxDist = playableRadius(game.arenaRadius);
    forcePlayer(game, 1, game.arenaCx + maxDist - 0.05, game.arenaCy);
    game.players[0].hasInput = true;
    game.players[0].angle = Math.PI / 2;
    game.players[0].targetAngle = Math.PI / 2;

    const early: number[] = [];
    const late: number[] = [];
    for (let i = 0; i < 72; i++) {
      const p = game.players[0];
      const rx = p.x - game.arenaCx;
      const ry = p.y - game.arenaCy;
      setPlayerAngle(game, 1, Math.atan2(rx, -ry));
      steerIdleHome(game, 1);
      const x0 = p.x;
      const y0 = p.y;
      tickGame(game);
      const stepped = Math.hypot(p.x - x0, p.y - y0);
      if (i < 8) early.push(stepped);
      if (i >= 60) late.push(stepped);
    }

    const earlyAvg = early.reduce((a, b) => a + b, 0) / early.length;
    const lateAvg = late.reduce((a, b) => a + b, 0) / late.length;
    expect(lateAvg).toBeGreaterThan(earlyAvg * 1.45);
    expect(lateAvg).toBeLessThan(earlyAvg * 1.9);
    const snap = snapshotGame(game);
    const me = snap.players.find((p) => p.id === 1)!;
    expect(me.edgeBoost).toBeGreaterThan(0.9);
    expect(me.edgeBoost).toBeLessThanOrEqual(1);
  });

  it("decays boost smoothly after steering inward off the rim", () => {
    const game = makeGame();
    placeWithHome(game, 1, 48, 48);
    placeWithHome(game, 2, 68, 48);
    const maxDist = playableRadius(game.arenaRadius);
    forcePlayer(game, 1, game.arenaCx + maxDist - 0.05, game.arenaCy);
    game.players[0].hasInput = true;
    game.players[0].angle = Math.PI / 2;
    game.players[0].targetAngle = Math.PI / 2;
    rideRim(game, 70);

    const boosted = snapshotGame(game).players.find((p) => p.id === 1)!;
    expect(boosted.edgeBoost).toBeGreaterThan(0.85);

    const inward: number[] = [];
    for (let i = 0; i < 18; i++) {
      const p = game.players[0];
      setPlayerAngle(game, 1, Math.atan2(game.arenaCy - p.y, game.arenaCx - p.x));
      steerIdleHome(game, 1);
      tickGame(game);
      inward.push(snapshotGame(game).players.find((pl) => pl.id === 1)!.edgeBoost);
    }
    expect(inward[0]).toBeGreaterThan(0.4);
    expect(inward[inward.length - 1]).toBeLessThan(inward[0] - 0.25);
    for (let i = 1; i < inward.length; i++) {
      expect(inward[i]).toBeLessThanOrEqual(inward[i - 1] + 1e-6);
    }

    for (let i = 0; i < 30; i++) {
      const p = game.players[0];
      setPlayerAngle(game, 1, Math.atan2(game.arenaCy - p.y, game.arenaCx - p.x));
      steerIdleHome(game, 1);
      tickGame(game);
    }
    expect(snapshotGame(game).players.find((p) => p.id === 1)!.edgeBoost).toBeLessThan(0.05);
  });

  it("keeps wall-boost trails 4-connected and captures a boosted loop", () => {
    const game = makeGame();
    placeWithHome(game, 1, 28, 48);
    placeWithHome(game, 2, 68, 48);
    const before = countOwned(game.territory, 1);
    const maxDist = playableRadius(game.arenaRadius);
    forcePlayer(game, 1, game.arenaCx - maxDist + 0.08, game.arenaCy);
    game.players[0].hasInput = true;
    game.players[0].angle = -Math.PI / 2;
    game.players[0].targetAngle = -Math.PI / 2;

    rideRim(game, 50);
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].trail.length).toBeGreaterThan(4);
    const boostedTrail = game.players[0].trail.map(
      (cell) => [cell % game.size, Math.floor(cell / game.size)] as [number, number],
    );
    expect(isFourConnected(boostedTrail)).toBe(true);
    expect(snapshotGame(game).players.find((p) => p.id === 1)!.edgeBoost).toBeGreaterThan(0.5);

    const p = game.players[0];
    drivePath(game, 1, [
      [p.x, p.y],
      [28, p.y],
      [28, 48],
    ]);
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].trail.length).toBe(0);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(before + 12);
  });
});

describe("round modes", () => {
  it("ends a timed round when the clock hits zero and picks the largest territory", () => {
    const game = makeGame({ mode: "timed", durationSec: 1 });
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    paintDisk(game.territory, game.size, 1, 32, 48, 12, game.arenaCx, game.arenaCy, game.arenaRadius);
    for (let i = 0; i < 40; i++) {
      steerIdleHome(game, -1);
      tickGame(game);
    }
    expect(game.phase).toBe("ended");
    expect(game.winnerIds).toEqual([1]);
  });

  it("respawns after death in timed mode", () => {
    const game = makeGame({ mode: "timed", durationSec: 30 });
    placeWithHome(game, 1, 32, 32);
    placeWithHome(game, 2, 68, 48);
    driveTo(game, 1, 58, 64);
    expect(game.players[0].trail.length).toBeGreaterThan(2);
    const trailCell = game.players[0].trail[Math.floor(game.players[0].trail.length / 2)];
    const tx = (trailCell % game.size) + 0.5;
    const ty = Math.floor(trailCell / game.size) + 0.5;
    driveTo(game, 2, tx, ty);
    for (let i = 0; i < 12 && game.players[0].alive; i++) {
      game.players[0].hasInput = false;
      tickGame(game);
    }
    expect(game.players[0].alive).toBe(false);
    for (let i = 0; i < 90; i++) {
      steerIdleHome(game, 1);
      tickGame(game);
    }
    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 1)).toBeGreaterThan(10);
  });

  it("ends elimination when one player remains and does not respawn", () => {
    const game = makeGame({ mode: "elimination", durationSec: 120 });
    placeWithHome(game, 1, 32, 32);
    placeWithHome(game, 2, 32, 64);
    driveTo(game, 2, 58, 64);
    expect(game.players[1].trail.length).toBeGreaterThan(2);
    const trailCell = game.players[1].trail[Math.floor(game.players[1].trail.length / 2)];
    const tx = (trailCell % game.size) + 0.5;
    const ty = Math.floor(trailCell / game.size) + 0.5;
    for (const [hx, hy] of [
      [32, 50],
      [tx, ty],
    ] as Array<[number, number]>) {
      for (let i = 0; i < 800; i++) {
        const hunter = game.players[0];
        const victim = game.players[1];
        if (!hunter.alive || !victim.alive) break;
        victim.hasInput = false;
        const dx = hx - hunter.x;
        const dy = hy - hunter.y;
        if (dx * dx + dy * dy < 0.2) break;
        setPlayerAngle(game, 1, Math.atan2(dy, dx));
        tickGame(game);
      }
    }
    for (let i = 0; i < 12 && game.players[1].alive; i++) {
      game.players[1].hasInput = false;
      tickGame(game);
    }
    expect(game.players[1].alive).toBe(false);
    expect(game.phase).toBe("ended");
    expect(game.winnerIds).toEqual([1]);
    for (let i = 0; i < 90; i++) {
      if (game.players[0].alive) steerIdleHome(game, -1);
      tickGame(game);
    }
    expect(game.players[1].alive).toBe(false);
  });
});
