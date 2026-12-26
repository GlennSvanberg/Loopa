import { describe, expect, it } from "vitest";
import {
  createGame,
  findNeutralSpawn,
  forcePlayer,
  snapshotGame,
  tickGame,
  RESPAWN_MS,
  TICK_DT,
} from "../shared/engine";
import { idx, insideArena, paintDisk } from "../shared/grid";
import { circleArenaShape, isInsidePlayable } from "../shared/arena";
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

function makeGame(size = 96, roster?: Array<{ id: number; name: string; color: string; isBot: boolean }>): GameState {
  return createGame(
    settings,
    roster ?? [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: size, seed: 3, arenaShape: circleArenaShape(size / 2, size / 2, size / 2 - 1.6) },
  );
}

function fillPlayable(game: GameState, owner: number): void {
  for (let y = 0; y < game.size; y++) {
    for (let x = 0; x < game.size; x++) {
      if (insideArena(game.size, x, y, game.arenaShape)) {
        game.territory[idx(game.size, x, y)] = owner;
      }
    }
  }
}

function clearDisk(game: GameState, cx: number, cy: number, radius: number): void {
  paintDisk(game.territory, game.size, 0, cx, cy, radius, game.arenaShape);
}

function footprintCells(game: GameState, cx: number, cy: number, radius: number): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  const r2 = radius * radius;
  for (let y = 0; y < game.size; y++) {
    for (let x = 0; x < game.size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) cells.push([x, y]);
    }
  }
  return cells;
}

function killAndWaitRespawn(game: GameState, playerId: number): void {
  const p = game.players.find((pl) => pl.id === playerId)!;
  p.alive = false;
  p.deathReason = "self";
  p.respawnAtTick = game.tick + Math.round(RESPAWN_MS / (TICK_DT * 1000));
  const wait = Math.round(RESPAWN_MS / (TICK_DT * 1000)) + 2;
  for (let i = 0; i < wait; i++) tickGame(game);
}

describe("neutral-only spawning", () => {
  it("places every starting player on a fully neutral playable footprint", () => {
    const game = makeGame(96, [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: true },
      { id: 3, name: "Cy", color: "#7bd389", isBot: true },
    ]);
    const owners = new Map<number, number>();
    for (const p of game.players) {
      expect(isInsidePlayable(p.x, p.y, game.arenaShape)).toBe(true);
      for (const [x, y] of footprintCells(game, p.x, p.y, game.homeRadius)) {
        if (!insideArena(game.size, x, y, game.arenaShape)) continue;
        const cell = idx(game.size, x, y);
        expect(game.territory[cell]).toBe(p.id);
        expect(owners.has(cell)).toBe(false);
        owners.set(cell, p.id);
      }
    }
    const a = game.players[0];
    const b = game.players[1];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(game.homeRadius * 2);
  });

  it("respawns only onto a large enough neutral pocket and never carves owned land", () => {
    const game = makeGame();
    fillPlayable(game, 2);
    const pocketR = game.homeRadius + 4;
    clearDisk(game, 28.5, 28.5, pocketR);
    forcePlayer(game, 2, 70.5, 70.5);
    game.players[1].alive = true;
    game.players[1].outside = false;

    const before = game.territory.slice();
    const spawn = findNeutralSpawn(game);
    expect(spawn).not.toBeNull();
    expect(Math.hypot(spawn!.x - 28.5, spawn!.y - 28.5)).toBeLessThan(pocketR);

    killAndWaitRespawn(game, 1);
    const ada = game.players[0];
    expect(ada.alive).toBe(true);
    expect(ada.eliminated).toBe(false);
    expect(Math.hypot(ada.x - 28.5, ada.y - 28.5)).toBeLessThan(pocketR + 1);

    for (let i = 0; i < game.territory.length; i++) {
      if (before[i] === 2) {
        expect(game.territory[i]).toBe(2);
      }
    }
    for (const [x, y] of footprintCells(game, ada.x, ada.y, game.homeRadius)) {
      if (!insideArena(game.size, x, y, game.arenaShape)) continue;
      expect(before[idx(game.size, x, y)]).toBe(0);
      expect(game.territory[idx(game.size, x, y)]).toBe(1);
    }
  });

  it("prefers the neutral spawn farthest from active players and trails", () => {
    const game = makeGame();
    fillPlayable(game, 2);
    const pocketR = game.homeRadius + 3.5;
    clearDisk(game, 24.5, 48.5, pocketR);
    clearDisk(game, 72.5, 48.5, pocketR);
    forcePlayer(game, 2, 24.5, 48.5);
    game.players[1].alive = true;
    game.players[1].outside = true;
    const trailX = 30;
    const trailY = 48;
    game.trailOwner[idx(game.size, trailX, trailY)] = 2;
    game.players[1].trail = [idx(game.size, trailX, trailY)];

    const spawn = findNeutralSpawn(game);
    expect(spawn).not.toBeNull();
    expect(spawn!.x).toBeGreaterThan(game.arenaCx);
    expect(Math.hypot(spawn!.x - 72.5, spawn!.y - 48.5)).toBeLessThan(pocketR);
  });

  it("returns null and permanently eliminates a player when no large enough neutral area remains", () => {
    const game = makeGame();
    fillPlayable(game, 2);
    forcePlayer(game, 2, 48.5, 48.5);
    game.players[1].alive = true;

    expect(findNeutralSpawn(game)).toBeNull();

    killAndWaitRespawn(game, 1);
    const ada = game.players[0];
    expect(ada.alive).toBe(false);
    expect(ada.eliminated).toBe(true);
    expect(ada.respawnAtTick).toBeNull();

    const snap = snapshotGame(game);
    const pub = snap.players.find((p) => p.id === 1)!;
    expect(pub.eliminated).toBe(true);
    expect(pub.alive).toBe(false);
    expect(pub.respawnInMs).toBe(0);

    for (let i = 0; i < 40; i++) tickGame(game);
    expect(game.players[0].alive).toBe(false);
    expect(game.players[0].eliminated).toBe(true);
  });

  it("ends a timed round when only one survivor remains and everyone else is eliminated", () => {
    const game = makeGame();
    fillPlayable(game, 2);
    forcePlayer(game, 2, 48.5, 48.5);
    game.players[1].alive = true;
    game.players[1].hasInput = false;

    killAndWaitRespawn(game, 1);

    expect(game.players[0].eliminated).toBe(true);
    expect(game.players[1].alive).toBe(true);
    expect(game.phase).toBe("ended");
    expect(game.winnerIds).toEqual([2]);
  });
});
