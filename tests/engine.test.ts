import { describe, expect, it } from "vitest";
import { createGame, tickGame, setPlayerAngle, forcePlayer } from "../shared/engine";
import { countOwned, idx, paintDisk } from "../shared/grid";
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

function makeGame(overrides: Partial<LobbySettings> = {}, size = 48) {
  return createGame(
    { ...baseSettings, ...overrides },
    [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: size, seed: 1 },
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

function driveTo(game: GameState, playerId: number, tx: number, ty: number, maxTicks = 500) {
  for (let i = 0; i < maxTicks; i++) {
    const p = game.players.find((pl) => pl.id === playerId)!;
    if (!p.alive) return;
    const dx = tx - p.x;
    const dy = ty - p.y;
    if (dx * dx + dy * dy < 0.4) return;
    setPlayerAngle(game, playerId, Math.atan2(dy, dx));
    steerIdleHome(game, playerId);
    tickGame(game);
  }
}

function drivePath(game: GameState, playerId: number, points: Array<[number, number]>) {
  for (const [x, y] of points) driveTo(game, playerId, x, y);
}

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
    placeWithHome(game, 1, 16, 24);
    placeWithHome(game, 2, 34, 24);
    const before = countOwned(game.territory, 1);

    drivePath(game, 1, [
      [26, 24],
      [26, 34],
      [16, 34],
      [16, 24],
    ]);

    const after = countOwned(game.territory, 1);
    expect(game.players[0].alive).toBe(true);
    expect(after).toBeGreaterThan(before + 30);
    expect(game.players[0].trail.length).toBe(0);
  });

  it("steals enemy territory enclosed by a loop", () => {
    const game = makeGame({}, 56);
    placeWithHome(game, 1, 14, 28);
    placeWithHome(game, 2, 44, 28);
    paintDisk(game.territory, game.size, 2, 28, 28, 3, game.arenaCx, game.arenaCy, game.arenaRadius);

    const enemyBefore = countOwned(game.territory, 2);
    expect(game.territory[idx(game.size, 28, 28)]).toBe(2);

    drivePath(game, 1, [
      [20, 20],
      [36, 20],
      [36, 36],
      [20, 36],
      [14, 28],
    ]);

    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 2)).toBeLessThan(enemyBefore);
    expect(game.territory[idx(game.size, 28, 28)]).toBe(1);
  });

  it("does not fill area when the trail never returns home", () => {
    const game = makeGame();
    placeWithHome(game, 1, 16, 24);
    placeWithHome(game, 2, 34, 24);
    const before = countOwned(game.territory, 1);
    drivePath(game, 1, [
      [24, 24],
      [24, 32],
    ]);
    expect(game.players[0].trail.length).toBeGreaterThan(0);
    expect(countOwned(game.territory, 1)).toBe(before);
  });
});

describe("collisions", () => {
  it("kills a player whose exposed trail is cut", () => {
    const game = makeGame();
    placeWithHome(game, 1, 16, 16);
    placeWithHome(game, 2, 16, 32);
    driveTo(game, 2, 28, 32);
    expect(game.players[1].trail.length).toBeGreaterThan(2);

    const trailCell = game.players[1].trail[Math.floor(game.players[1].trail.length / 2)];
    const tx = (trailCell % game.size) + 0.5;
    const ty = Math.floor(trailCell / game.size) + 0.5;

    const hunt: Array<[number, number]> = [
      [16, 24],
      [tx, ty],
    ];
    for (const [hx, hy] of hunt) {
      for (let i = 0; i < 500; i++) {
        const hunter = game.players[0];
        if (!hunter.alive || !game.players[1].alive) break;
        const victim = game.players[1];
        setPlayerAngle(game, 2, victim.x > 27 ? Math.PI : 0);
        const dx = hx - hunter.x;
        const dy = hy - hunter.y;
        if (dx * dx + dy * dy < 0.4) break;
        setPlayerAngle(game, 1, Math.atan2(dy, dx));
        tickGame(game);
      }
    }

    expect(game.players[1].alive).toBe(false);
    expect(countOwned(game.territory, 2)).toBe(0);
    expect(game.killFeed.some((k) => k.victimId === 2 && k.reason === "trail")).toBe(true);
  });

  it("kills a player who hits their own trail", () => {
    const game = makeGame();
    placeWithHome(game, 1, 16, 24);
    placeWithHome(game, 2, 34, 24);
    drivePath(game, 1, [
      [26, 24],
      [26, 34],
      [16, 34],
      [26, 34],
    ]);
    expect(game.players[0].alive).toBe(false);
    expect(game.killFeed.some((k) => k.victimId === 1 && k.reason === "self")).toBe(true);
  });

  it("kills a player who hits the arena boundary", () => {
    const game = makeGame();
    placeWithHome(game, 1, 24, 24);
    placeWithHome(game, 2, 34, 24);
    setPlayerAngle(game, 1, Math.PI);
    for (let i = 0; i < 500; i++) {
      steerIdleHome(game, 1);
      tickGame(game);
      if (!game.players[0].alive) break;
    }
    expect(game.players[0].alive).toBe(false);
    expect(game.killFeed.some((k) => k.victimId === 1 && k.reason === "wall")).toBe(true);
  });
});

describe("round modes", () => {
  it("ends a timed round when the clock hits zero and picks the largest territory", () => {
    const game = makeGame({ mode: "timed", durationSec: 1 });
    placeWithHome(game, 1, 16, 24);
    placeWithHome(game, 2, 34, 24);
    paintDisk(game.territory, game.size, 1, 16, 24, 8, game.arenaCx, game.arenaCy, game.arenaRadius);
    for (let i = 0; i < 40; i++) {
      steerIdleHome(game, -1);
      tickGame(game);
    }
    expect(game.phase).toBe("ended");
    expect(game.winnerIds).toEqual([1]);
  });

  it("respawns after death in timed mode", () => {
    const game = makeGame({ mode: "timed", durationSec: 30 });
    placeWithHome(game, 1, 24, 24);
    placeWithHome(game, 2, 34, 30);
    setPlayerAngle(game, 1, Math.PI);
    for (let i = 0; i < 500; i++) {
      steerIdleHome(game, 1);
      tickGame(game);
      if (!game.players[0].alive) break;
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
    placeWithHome(game, 1, 24, 18);
    placeWithHome(game, 2, 24, 30);
    setPlayerAngle(game, 2, 0);
    for (let i = 0; i < 500; i++) {
      steerIdleHome(game, 2);
      tickGame(game);
      if (game.phase === "ended") break;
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
